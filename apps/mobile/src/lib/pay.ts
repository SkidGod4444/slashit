import { QR_MOST_PAISE } from "@slashit/core";
import { handoff } from "../../modules/handoff";
import { loadSecret, saveSecret } from "./storage";

/** Google Pay reads a UPI QR code from a picture that is shared with it. PhonePe sends such a picture to a contact instead, and others take none. */
const TAKES_PICTURE = ["com.google.android.apps.nbu.paisa.user"];

/**
 * How a payment gets into a UPI app: as a picture of a QR code that is shared with it, or that it finds in the gallery, or by
 * typing it in. Links are not among them, because UPI apps refuse those when they pay a person.
 */
export type Way = "shared" | "gallery" | "typed";
export const wayInto = (app: string, paise: number): Way => (paise > QR_MOST_PAISE ? "typed" : TAKES_PICTURE.includes(app) ? "shared" : "gallery");

/** Where the scanner of an app is, and what its button for the gallery says. These are the links behind the "Scan" shortcuts on the apps' own icons. */
export const SCANNERS: Record<string, { link: string; button: string }> = {
  "com.phonepe.app": { link: "phonepe://native?id=scanQR", button: "Upload QR" },
  "net.one97.paytm": { link: "paytmmp://pay-scanqr", button: "Gallery" },
};

/** The app that the last payment went through with, which is taken again without asking. */
const LAST = "pay-app";
export const lastApp = () => loadSecret(LAST).catch(() => null);
export const keepApp = (id: string | null) => void saveSecret(LAST, id).catch(() => {});

/** Takes the last QR code out of the gallery, so that nobody is paid twice with it. */
export const clearCode = () => void handoff?.clearGallery().catch(() => {});

/** The apps on this phone that can make a UPI payment. An iPhone does not tell. */
export const payers = () => handoff?.payers() ?? null;
