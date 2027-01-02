# Releasing SlashIt

For the maintainers. SlashIt has four parts that go online separately. The reasons behind this are in the [design](design.md#where-the-server-runs).

| What changed | How it goes online | Who gets it |
|---|---|---|
| The server or its tables | `bun run deploy` | Everyone, at once |
| Screens and logic of the app | `bun run update "What changed"` | Everyone, from the second start of the app |
| The native part, the settings or the version of the app | `bun run release`, then a GitHub release | Everyone who downloads it again |
| The website and the pages behind the links | A push to `main`, once Vercel is connected | Everyone |

**Order:** the server first, then the app. The server has to keep working with the app that people still have.

## Before the first time

These files are never in the repository. Each has an example or a note that says what goes in.

| File | What for |
|---|---|
| `apps/server/.env.local` | The server on this computer, and the test side of Clerk |
| `apps/server/.env.production.local` | `CLERK_SECRET_KEY` of the production side and `FIREBASE_KEY_FILE`. Only `bun run deploy` reads it |
| `apps/mobile/.env.local` | What the real app gets: Clerk's production key, the real server and `EXPO_PUBLIC_LINK_URL` |
| `apps/mobile/.env.development.local` | What SlashIt (Dev) gets: the test key, and `EXPO_PUBLIC_API_URL=` and `EXPO_PUBLIC_LINK_URL=` with nothing behind them, for the server on this computer. Keep both lines: without them it takes the real addresses from `.env.local` |
| `apps/mobile/google-services.json` | Notifications, from Firebase |
| `~/.slashit/release.keystore` and `release.password` | The key that signs the app |

**Keep a copy of `~/.slashit` somewhere safe.** Without that key, nobody can install a new version over the old one.

You also need to be signed in to Neon (`bunx neon@latest auth`), Expo (`bunx eas-cli@latest login`) and GitHub (`gh auth login`).

## The server

1. Try it on Neon's test server first: `bun run deploy:dev`. Development uses the server on this computer, but Neon runs another Postgres (18, not 17) and Node.js instead of Bun
2. `bun run deploy` first keeps a copy of the real database, then applies new steps to the tables and puts the server online. Without a copy it stops.
3. If something goes wrong: `bunx neon@latest logs query --source function --since 1h`

### Copies of the real database

By itself, Neon's free plan can go back only 6 hours. So every `bun run deploy` keeps a full copy, with the pictures, as a branch named `backup-` and the time (UTC). `bun run backup` makes one without a release.

- **A copy deletes itself at the latest 90 days after it was made.** Whoever deletes their account is still in the copies from before, so we promise that. Neon takes a date at most 30 days ahead, so each new copy moves the dates of the others on, up to the 90 days (`apps/server/scripts/copies.ts`).
- **So run `bun run backup` at least once in 30 days,** also when nothing is released. Otherwise no copy is left.
- A copy has no compute, so it uses no hours, and nobody can connect to it.
- The free plan has 10 branches in all. When they are used up, look at the oldest copy and delete it by its name: `bunx neon@latest branches delete backup-…`
- To look into a copy: `bunx neon@latest branches add-compute backup-…`, then `bunx neon@latest connection-string --branch backup-…`. Delete the compute afterwards.
- To go back to a copy: `bunx neon@latest branches restore production backup-… --preserve-under-name production-before`. Everything since that copy is then only in `production-before`. That branch has everyone's data too and does not delete itself, so delete it once you don't need it, at the latest after 90 days.
- The copies are in the same Neon account, so they are gone if that account is.

## An update over the internet

1. `bun run update "What changed"`. The words are only for the list at Expo. What the app tells people comes from the notes that the pull requests brought (`apps/mobile/src/whats-new`).
2. Phones look for it when the app starts, and when someone comes back after an hour. They use it from the next start.

The command stops if the change needs a new app. It compares with `apps/mobile/release/slashit.apk`, so that has to be the file that people have.

To take an update back: `bunx eas-cli@latest update:roll-back-to-embedded --channel production` in `apps/mobile`.

## A new version of the app

1. Raise `version` in `apps/mobile/app.json` and `apps/mobile/package.json`. Set `WINTER` in `apps/mobile/app.config.ts` to the season: phones show that icon until the app has been opened once. Change it only here, because it is native.
2. `bun run release` builds and signs it, and stops if a test setting got into it.
3. Install it on a phone and try it.
4. Publish it. The file has to be named `slashit.apk`, because the website's button leads to the newest release:

   ```sh
   gh release create v0.1.1 apps/mobile/release/slashit.apk --title "SlashIt 0.1.1" --generate-notes
   ```

## The website

On Vercel, import the repository and set **Root Directory** to `apps/web`. The rest is in `apps/web/vercel.json`, and there is nothing to build. Then add the domain `slashit.saidev.codes`, and the DNS record that Vercel shows.

Two things depend on this address:

- **Links open the app** only if `/.well-known/assetlinks.json` is there and names the print of the signing key. Android checks this when the app is installed, so the website has to be online first.
- **Sign-in** needs Clerk's own DNS records under the same domain. They are in Clerk's dashboard, under Domains.

**What search engines and chats show** is in the `<head>` of each page in `apps/web/public`. The pictures for links are drawn in `apps/web/share-images.html`, which says how to save them. Only the home page is meant to be found: the pages behind links that people send to each other have `noindex`.

When the logo changes with the season, change `icon.png`, `icon-96.png`, `apple-touch-icon.png` and `favicon.ico` there too, and save the pictures again. The app changes its own icon by itself.
