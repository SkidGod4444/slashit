import { expect, test } from "bun:test";
import { isSetUp, type Me } from "./api";
import { hideNumber, usernameIdeas, usernameProblem, usernameSchema } from "./username";

test("a username is read however it is typed", () => {
  for (const typed of ["rahul_k", " @Rahul_K ", "RAHUL_K"]) expect(usernameSchema.parse(typed)).toBe("rahul_k");
});

test("what is wrong with a username is explained", () => {
  expect(["ra", "1rahul", "rahul k", "राहुल", "a".repeat(21), "support", "slashit_help", "rahul"].map(usernameProblem)).toEqual([
    "Use at least 3 characters",
    "Start with a letter",
    "Use only letters, numbers and _",
    "Use only letters, numbers and _",
    "Use at most 20 characters",
    "This username cannot be used",
    "This username cannot be used",
    null,
  ]);
  expect(usernameSchema.safeParse("no spaces").error?.issues[0]?.message).toBe("Use only letters, numbers and _");
});

test("ideas come from the name, and can all be used", () => {
  expect(usernameIdeas("Rahul Kumar Sharma").slice(0, 4)).toEqual(["rahulsharma", "rahul_sharma", "rahul", "rahuls"]);
  expect(usernameIdeas("José").slice(0, 2)).toEqual(["jose", "jose1"]);
  expect(usernameIdeas("राहुल")).toEqual([]);
  for (const name of ["Om", "Support", "Venkatanarasimharajuvaripeta Rao", "7 Up"]) for (const idea of usernameIdeas(name)) expect(usernameProblem(idea)).toBeNull();
});

test("someone is set up once they have a username, or while the server has not said that it is missing", () => {
  const me: Me = { id: "1", email: "a@example.com", name: "Asha", phone: "+919876543210", upiId: "asha@bank", photo: null, username: "asha" };
  const { username, ...kept } = me;
  expect([me, { ...me, username: null }, kept as Me, { ...me, upiId: null }].map(isSetUp)).toEqual([true, false, true, false]);
});

test("a phone number in a UPI ID is hidden, and nothing else is", () => {
  expect(["9876543210@ybl", "919876543210-2@paytm", "rahul@okbank", "rahul1998@upi"].map(hideNumber)).toEqual(["98••••••10@ybl", "91••••••••10-2@paytm", "rahul@okbank", "rahul1998@upi"]);
});
