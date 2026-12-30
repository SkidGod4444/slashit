import { isClerkAPIResponseError, isClerkRuntimeError, useAuth, useClerk, useSignIn, useSignUp } from "@clerk/expo";
import { useCallback } from "react";
import { offline, RequestError } from "./api";

// Clerk sends the codes and keeps people signed in. The screens are our own.

/** Clerk waits as long as it takes, also without internet. */
function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(offline()), 15_000);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const codeOf = (error: unknown) => (isClerkAPIResponseError(error) ? error.errors[0]?.code : undefined);

const TEXTS: Record<string, string> = {
  form_param_format_invalid: "Enter an email address like name@example.com",
  form_code_incorrect: "That code is not right. Check it and try again",
  verification_expired: "This code no longer works. Send a new one",
  verification_not_sent: "This code no longer works. Send a new one",
  verification_failed: "Too many wrong codes. Send a new one",
  user_locked: "Too many wrong codes. Try again in an hour",
  too_many_requests: "Too many tries. Wait a minute and try again",
};

function explain(error: unknown): RequestError {
  if (error instanceof RequestError) return error;
  if (isClerkAPIResponseError(error)) {
    const [first] = error.errors;
    return new RequestError("sign_in", TEXTS[error.status === 429 ? "too_many_requests" : (first?.code ?? "")] ?? first?.longMessage ?? "Could not sign you in. Try again");
  }
  if (!isClerkRuntimeError(error) || error.code !== "network_error") console.warn("Clerk:", error instanceof Error ? error.message : error);
  return offline();
}

/** Clerk hands its errors back instead of throwing them. */
async function step(work: Promise<{ error: unknown }>) {
  const { error } = await inTime(work);
  if (error) throw explain(error);
}

/** Shows our server who is signed in. Null means that nobody is. */
export function useToken() {
  const { getToken } = useAuth();
  const clerk = useClerk();
  return useCallback(
    async (refused: boolean): Promise<string | null> => {
      try {
        // Given options, Clerk throws when there is no internet, and does not hand out an old token.
        const token = await inTime(getToken({ skipCache: refused }));
        // Until Clerk has been reached for the first time it says that nobody is signed in, which may not be true.
        if (!token && (!clerk.client || clerk.client.id === "client_DUMMY_ID")) throw offline();
        return token;
      } catch (error) {
        if (isClerkAPIResponseError(error) && (error.status === 401 || error.status === 404)) return null; // The session was ended.
        throw offline(); // Whatever else it is, trying again later may help, and signing in again would not.
      }
    },
    [getToken, clerk],
  );
}

/** Signs people in with a code sent by email. A new address gets a new account. */
export function useEmailCode() {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { getToken } = useAuth();
  const clerk = useClerk();

  async function send(email: string) {
    await inTime(getToken({})).catch(() => {}); // Waits until Clerk has started.
    if (!clerk.loaded) throw offline();
    // Someone who signed out without internet is still signed in at Clerk, and only one can be.
    if (clerk.client?.signedInSessions.length) await inTime(clerk.signOut()).catch((error) => Promise.reject(explain(error)));
    await step(signUp.reset());
    // This way there is one path for everyone, and Clerk does not say whether there is an account until the code was right.
    await step(signIn.create({ identifier: email, signUpIfMissing: true }));
    await step(signIn.emailCode.sendCode());
  }

  /** Every step is taken once, so trying again after a lost connection goes on where it stopped. */
  async function check(code: string) {
    if (clerk.session) return;
    let isNew = signIn.firstFactorVerification.status === "transferable";
    if (signIn.status !== "complete" && !isNew) {
      const { error } = await inTime(signIn.emailCode.verifyCode({ code }));
      isNew = codeOf(error) === "sign_up_if_missing_transfer";
      if (error && !isNew) throw explain(error);
    }
    if (isNew) {
      if (signUp.status !== "complete") await step(signUp.create({ transfer: true }));
      if (signUp.status === "complete") return step(signUp.finalize());
    } else if (signIn.status === "complete") return step(signIn.finalize());
    throw new RequestError("sign_in", "This account needs a step that SlashIt does not have. Try another email address");
  }

  return { send, check };
}
