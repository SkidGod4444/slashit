import type { ReactNode } from "react";
import { Share } from "react-native";
import { handoff } from "../../modules/handoff";
import { pickApp } from "../components/app-sheet";
import { useDrawing } from "../components/drawn";
import { OwedPicture, type Owed } from "../components/owed-picture";
import { api, LINKS } from "./api";
import { tell } from "./dialogs";

export const inviteUrl = process.env.EXPO_PUBLIC_INVITE_URL || null;

/** Lets someone pick a WhatsApp if the phone has more than one, and hands it the text. The app cannot know if it was sent. */
export async function openWhatsApp(text: string, { phone = null, picture }: { phone?: string | null; picture?: () => Promise<string> } = {}): Promise<boolean> {
  if (!handoff) {
    const { action } = await Share.share({ message: text, url: await picture?.() });
    return action === Share.sharedAction;
  }
  const apps = await handoff.whatsapps();
  // Without WhatsApp, the phone's own share menu has whatever else they use. It takes only the text, and Android does not
  // tell whether anything was picked.
  if (!apps.length) {
    await Share.share({ message: text });
    return false;
  }
  const app = apps.length === 1 ? apps[0]! : await pickApp("Send with", apps);
  if (!app) return false;
  const file = await picture?.();
  try {
    await handoff.send(app.id, text, file ?? null, phone);
    return true;
  } catch {
    tell(`Could not open ${app.name}`, "Try again.");
    return false;
  }
}

type Request = {
  /** What the link shows. */
  shareIds: string[];
  owed: Owed;
  text: (link: string) => string;
  phone?: string | null;
};

/** Asks someone to pay back on WhatsApp, with a picture of what it is for and one link. `picture` has to be on the screen. */
export function useAskToPay(): { askToPay: (request: Request) => Promise<boolean>; picture: ReactNode } {
  const { draw, picture } = useDrawing();
  const askToPay = async ({ shareIds, owed, text, phone }: Request) => {
    const { code } = await api.payLink(shareIds);
    return openWhatsApp(text(`${LINKS}/p/${code}`), { phone, picture: () => draw((onDrawn) => <OwedPicture owed={owed} onDrawn={onDrawn} />) });
  };
  return { askToPay, picture };
}
