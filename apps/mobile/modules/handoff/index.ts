import { requireOptionalNativeModule } from "expo";

export type PhoneApp = { id: string; name: string; /** A picture as a data link. */ icon: string | null };

type Handoff = {
  whatsapps(): Promise<PhoneApp[]>;
  payers(): Promise<PhoneApp[]>;
  /** The picture is a file in the app's cache. With a phone number WhatsApp opens that chat if it can. */
  send(app: string, text: string | null, picture: string | null, phone: string | null): Promise<void>;
  /** Puts a picture into the gallery, in place of the last one from here. False on phones older than Android 10. */
  saveToGallery(picture: string, name: string): Promise<boolean>;
  /** Takes the picture from here out of the gallery again. */
  clearGallery(): Promise<void>;
  /** At a place inside the app if there is a link to it and the app knows it. */
  open(app: string, link: string | null): Promise<void>;
};

/** Only on Android. An iPhone does not tell which apps it has, and has a share sheet of its own. */
export const handoff = requireOptionalNativeModule<Handoff>("Handoff");
