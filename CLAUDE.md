# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

SlashIt splits a UPI payment from its screenshot. It is a Bun monorepo: an Expo app, an API, a static website, and shared logic. People use it with real money. **The rules in @AGENTS.md are strict, and come before anything else here.** `CONTRIBUTING.md` has the steps for each kind of change, and `docs/design.md` says why things are the way they are. When you change a decision, change that document too.

## Commands

Only Bun: no npm, npx, yarn or pnpm, not even in documents. One-off tools run with `bunx`, and packages with a native part are added with `bunx expo install` in `apps/mobile`.

| Command | What it does |
|---|---|
| `bun run setup` | Gets a new computer ready, with the database in Docker. It changes nothing that is there already |
| `bun run check` | What a computer can check of the rules in `AGENTS.md`, against `main` |
| `bun run test` | All tests. They need no accounts, no Docker and no internet |
| `bun test apps/server/test/cut.test.ts` | One file. Add `-t "part of the name"` for one test |
| `bun run typecheck` | Types in every package. GitHub runs this, the check and the tests. There is no linter |
| `bun run server` | API on port 3000, with its database in Docker (port 5433). It restarts on changes |
| `bun run mobile` | Expo's development server, for an installed SlashIt (Dev) |
| `cd apps/mobile && bun run android` | Builds and installs SlashIt (Dev). Needed again only when the native part changes. After a change to `app.json` or `app.config.ts`, first run `APP_VARIANT=development bunx expo prebuild --platform android --clean` |
| `cd apps/server && bun run migration --name <name>` | Writes the next step in `drizzle/` after a change to `src/schema.ts` |

Run these only when asked to, because they are for real users: `bun run deploy` (changes the server and its tables), `bun run update "…"` (changes the app on every phone) and `bun run release` (makes the APK to publish). `docs/releasing.md` has the steps. A push to `main` puts only the website online.

## How it fits together

**`packages/core`** is plain TypeScript, imported as source. `api.ts` is the contract between app and server: the zod schemas of what is sent, and the types of what comes back. The parser (lines of text with positions in, payment out), the split maths and the message texts are here too, so that they can be tested without a phone.

**`apps/server`** is one `createApp(deps)` in `src/http.ts`, with every route in one table and its own small router. The database, Clerk, storage, notifications and the clock are all passed in.
- It has two entry points: `src/index.ts` runs on this computer with Bun, and `src/neon.ts` on Neon Functions with **Node.js**. So nothing under `createApp` may use Bun's own APIs, or keep in memory what has to last.
- `src/index.ts` refuses a database that is not on this computer. Do not work around that.
- Nothing runs on a schedule. Requests of anyone trigger what is due, at most every 10 minutes (`look` in `http.ts`, `silence.ts`).
- Tests call `createApp` through `setup()` in `test/helpers.ts`, with Postgres inside the process (PGlite) and stand-ins for Clerk, storage and phones. `TEST_DATABASE_URL` runs them on a real local Postgres, which they empty.

**`apps/mobile`** has its screens in `src/app` (Expo Router), its parts in `src/components`, and state and phone features in `src/lib`.
- `_layout.tsx` nests the providers and decides with `Stack.Protected` which screens someone may open, from signed out to set up.
- A payment being added or edited is a `Draft` (`lib/draft.tsx`), shared by the screens for sharing, review and split. A shared screenshot can also be split in one tap. `lib/quick-split.tsx` then reads, saves and retries it in the background.
- Screens load with `useLoad`. It loads again when the screen comes into view, when a notice arrives and when the connection is back.
- `modules/` has our own native modules: the text reader, glass, notification buttons, the icon for the season, and handing over to UPI apps and WhatsApp. `android/` and `ios/` are generated and ignored by git, so native settings belong in `app.json`, `app.config.ts` or a module.

**`apps/web`** is plain HTML on Vercel, without a build. `privacy.html` says what is kept, who sees it and which companies help, so it changes together with the code. It also serves the pages behind links to pay (`/p/…`) and to join a group (`/j/…`), and the `assetlinks.json` that lets Android open those links in the app.

## Money and people

These rules cut across many files:

- `users` are accounts. `people` are friends as one user knows them, and may have no account. A friend's key is `p_<people id>`, or `u_<user id>` for someone who is not on your list.
- Someone who deletes their account keeps an emptied row in `users`, with `deletedAt` (`deletion.ts`). Never delete the row: friends' bills would go with it. `joined` says whether a friend's account is still there.
- A **share** is what one person owes the payer of a payment. Marking it as paid only makes a claim, and the other side confirms it (`shares.ts`). An unanswered claim counts as yes only when the one who gets the money made it.
- What two people owe each other is **cut** on both sides, across groups (`core/src/cut.ts`). Cuts are worked out on each read and never stored.
- A payment with `given` is money handed to a friend, not a bill, and nobody's spending.
- Every change to a share goes through `logged()` in `history.ts`, in the same transaction. That fills the history that people see.
- Lock several shares in the order of their ID, as `hold` in `shares.ts` does.
- Notices are written in the transaction of the change (`leaveNotice`) and sent after it. A new one about the same shares takes the place of the old one.

## Before you change something

- **Old apps stay in use.** The server goes online first and has to keep working with them, so new fields in requests and answers are optional. Apps that know about confirming payments send the header `x-slashit-confirms`.
- **Never edit a migration that is in the repository.** Add the next one.
- **Two apps, set by `APP_VARIANT`:** SlashIt (Dev) uses the server on this computer, and SlashIt the **real** one. Try things out only in SlashIt (Dev).
- **App settings:** `.env.development.local` wins over `.env.local`, which has the real server. `EXPO_PUBLIC_API_URL=` and `EXPO_PUBLIC_LINK_URL=` have to be there and empty, or SlashIt (Dev) takes the real addresses. Open it through the computer's Wi-Fi address. With `localhost`, also run `adb reverse tcp:3000 tcp:3000`.
- **An update cannot carry native changes.** Those need a new version of the app that everyone downloads. Changes to fonts, the icon, `app.json` or `modules/` are native.
- **Everything on screen is our own**, from `src/components`: no `@expo/ui`, no system dialogs, no system emojis, no dark mode. What opens above a screen goes through `present` in `overlay.tsx`. A pane of glass goes beside its `GlassBackdrop`, never inside it.
- **Long lists leave out what is off screen**, because each pane of glass draws the whole page again.
