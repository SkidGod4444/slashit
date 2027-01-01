import type { GroupIcon } from "@slashit/core";

export type Change = { kind: "new" | "fixed"; icon: GroupIcon; /** All that most people read. */ title: string; /** One string for each paragraph. */ text: string[] };
export type Release = { /** One more than the one before. */ id: number; /** The day it was sent. */ date: string; changes: Change[] };

/** What people notice of each update, newest first. Write it before you send one, in words that need no knowledge of the app's code. */
export const RELEASES: Release[] = [
  {
    id: 1,
    date: "2027-01-01",
    changes: [
      {
        kind: "new",
        icon: "coin",
        title: "All your totals on one page",
        text: ["See what you spent, what you owe, what friends owe you and what is adjusted. Look at everything, or at one day, week, month or year.", "Each friend is there with their part. Tap one to see every payment between you.", "To open it, tap “See more” on Home."],
      },
      {
        kind: "fixed",
        icon: "party",
        title: "2026 is back on Home",
        text: ["After New Year, Home showed only January. Payments from 2026 looked gone, also the unpaid ones. Nothing was lost.", "Now Home starts with all payments. Tap a bar to see only that month."],
      },
    ],
  },
];

/** What someone has not been told yet. An app that has never told anything says only what came last. */
export const untold = (told: string | null, releases = RELEASES): Release[] => (told === null ? releases.slice(0, 1) : releases.filter(({ id }) => id > Number(told)));
