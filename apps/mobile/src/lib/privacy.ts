import { openURL } from "expo-linking";
import { tell } from "./dialogs";

const PAGE = "slashit.saidev.codes/privacy";

/** Opens the page of our website that says what is kept, and who sees it. */
export const openPrivacy = () => openURL(`https://${PAGE}`).catch(() => tell("Can't open the page", `Open ${PAGE} in your browser.`));
