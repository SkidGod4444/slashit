# Contributing to SlashIt

Thanks for helping. You do not have to write code: a good bug report, or an idea on an open issue, helps too.

- [Report a bug](#report-a-bug)
- [Make your first change](#make-your-first-change)
- [How to change each part](#how-to-change-each-part)
- [When something does not work](#when-something-does-not-work)
- [Rules of this project](#rules-of-this-project)

**Working with an AI tool?** It has to follow [AGENTS.md](AGENTS.md), and you answer for what it writes. Read every line before you open the pull request.

## Report a bug

[Open an issue](https://github.com/SkidGod4444/slashit/issues/new) with what you did, what you expected and what happened, along with your phone's model, its Android version and the version of SlashIt.

**Never attach a real payment screenshot.** It has names, phone numbers, UPI IDs and parts of account numbers in it, and issues are public. For a receipt that is read wrongly, name the UPI app, and write out the lines that matter with made-up names and numbers.

For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Make your first change

1. **Pick something.** Look through the [open issues](https://github.com/SkidGod4444/slashit/issues) and write on the one you want that you are taking it. If it has a "To decide" part, say there what you would do, and wait for an answer. For your own idea, open an issue first, so that nobody works for nothing. A small fix needs no issue.
2. **Get the code.** Fork the repository on GitHub, then:

   ```sh
   git clone https://github.com/<your name>/slashit.git
   cd slashit
   git remote add upstream https://github.com/SkidGod4444/slashit.git
   git fetch upstream && git switch -c my-change upstream/main
   bun run setup
   ```

   `bun run setup` needs [Bun](https://bun.sh) 1.4 and [Docker](https://docs.docker.com/get-started/get-docker/), which has to be running. It installs everything, makes your settings files and starts the database.
3. **Check that it works before you change anything:** `bun run test`, `bun run typecheck` and `bun run check`. They need no accounts, no keys and no phone. That is enough to work on reading receipts, splitting and the server.
4. **To see it on a phone,** follow [Run it on your computer](README.md#run-it-on-your-computer).
5. **Make the change, with a test.** The next part says where things are.
6. **Get the newest `main`:** `git fetch upstream && git merge upstream/main`. In a conflict, keep what both sides added. If you have a step for the database and `main` has a new one too, [make yours again](#a-table-in-the-database).
7. **Run all three again,** then push your branch and open a pull request. Fill in the template truthfully, also what you did not test. Add a picture if it can be seen, with made-up names and amounts in it.

GitHub runs the same three on your pull request. If one fails, fix the cause. For your first one, a maintainer may have to start them. After it is merged, a maintainer puts it online. Nobody else can, and nothing you do on your computer reaches the real app or anyone's money.

## How to change each part

[docs/design.md](docs/design.md) says why something is the way it is. If you change a decision, change that document too. [CLAUDE.md](CLAUDE.md) is a short map of the code. It is written for an AI assistant, but it helps people as well.

### A receipt is read wrongly

The reader is `packages/core/src/parser.ts`. It gets lines of text with their positions, and never sees the picture.

1. Get the lines that a phone read. Share the screenshot to your own SlashIt (Dev), save the split, and run this in the main folder. It needs the database in Docker, which `bun run server` starts:

   ```sh
   docker compose exec database psql -U slashit slashit_dev -Atc "SELECT jsonb_agg(jsonb_build_array(l->'text', l->'x', l->'y', l->'width', l->'height')) FROM jsonb_array_elements((SELECT lines FROM readings ORDER BY created_at DESC LIMIT 1)) l"
   ```

2. **Replace every name, number, UPI ID, reference and amount with a made-up one.** Keep the mistakes that the phone made, such as a `₹` that was read as a `7`.
3. Add the lines to `packages/core/src/layouts.test.ts`, with what should come out. Run `bun test packages/core/src/layouts.test.ts` and see it fail.
4. Fix the reader until all tests in `packages/core` pass. If it can't be sure of an amount, it has to leave it empty.

### The server

1. What the app may send, and what it gets back, is in `packages/core/src/api.ts`.
2. The route goes into the table in `apps/server/src/http.ts`, and what it does into its own file beside it.
3. The app calls it through `apps/mobile/src/lib/api.ts`.
4. The test goes into `apps/server/test`. `setup()` in `helpers.ts` gives you a server with an empty database, and `signUp` makes people. Also test that a stranger gets nothing.

People keep older versions of the app, and the server has to keep working with them. So a new field is optional, and an old one stays.

### A table in the database

1. Change `apps/server/src/schema.ts`.
2. Run `bun run migration --name <name>` in `apps/server`. It writes the next step into `drizzle/`.
3. Restart the server. It applies the step to your own database.

Never edit a step that is already on `main`. Add another one.

When `main` got a new step while you were working, yours has a number that is taken, or misses that step. Take the folder from `main` and make yours again:

```sh
git rm -rfq apps/server/drizzle && git clean -fdq apps/server/drizzle
git checkout upstream/main -- apps/server/drizzle
cd apps/server && bun run migration --name <name>
```

### A screen

Screens are in `apps/mobile/src/app`, and what they are made of in `apps/mobile/src/components`. Use those parts, not ready-made ones from a library. With `bun run mobile` running, a change shows on the phone as soon as you save the file.

### Say what is new

After each update, the app tells people once what is new and what is fixed. Every pull request that they may notice brings its own note: one file in `apps/mobile/src/whats-new`, named with the day and a few words, such as `2027-01-01-totals.json`.

```json
{
  "kind": "new",
  "icon": "coin",
  "title": "All your totals on one page",
  "text": ["See what you spent, what you owe and what friends owe you.", "To open it, tap “See more” on Home."]
}
```

- `kind` is `new` or `fixed`. `icon` is the name of a picture in `apps/mobile/assets/images/groups`.
- `title` has at most 36 letters. `text` has up to 4 short paragraphs, with at most 200 letters each: what it does for them, and where to find it.
- Write for someone who has never seen the code. No names of files, and nothing about one real person or group.
- Nothing else is needed. The app finds the file by itself, and nobody has to collect the notes for an update.

If nobody can notice the change, tick "Nobody notices this" in the pull request and say why. GitHub refuses a change to the app, the server or `packages/core` that has neither.

### The native part

**Do not write Kotlin or Swift for what Expo can do.** Look for an Expo package first. TypeScript works on Android and iPhone and goes out as an update. A native change means that everyone has to install the app again.

- **After a change in `apps/mobile/modules`,** run `bun run android` in `apps/mobile` again.
- **After a change in `app.json` or `app.config.ts`, or a new package with a native part,** make the Android project again first. It is not in the repository, and is otherwise made only once:

  ```sh
  cd apps/mobile
  APP_VARIANT=development bunx expo prebuild --platform android --clean
  bun run android
  ```

Say in the pull request that the native part changed. People then have to download the app again, so such changes are collected for a new version.

For iPhones, it is enough for now that the code still builds.

### The website

It is plain HTML in `apps/web/public`, with nothing to build. To look at it, run this in the main folder and open `http://localhost:8000`:

```sh
bun -e 'Bun.serve({ port: 8000, fetch: (r) => new Response(Bun.file("apps/web/public" + new URL(r.url).pathname.replace(/\/$/, "/index.html"))) })'
```

### Try a split between two people

You need two accounts, one on a phone and one on an emulator, for example. Clerk never sends an email to an address with `+clerk_test` in it, and its code is always `424242`. So sign up as `asha+clerk_test@example.com` on one, and `rahul+clerk_test@example.com` on the other. This works only with the test side of your own Clerk application.

## When something does not work

| What you see | What to do |
|---|---|
| "Could not reach SlashIt" | Is `bun run server` running, and are the phone and the computer in the same Wi-Fi? Over a cable or on an emulator, also run `adb reverse tcp:3000 tcp:3000` |
| "Set CLERK_SECRET_KEY" | The server has no key yet. Put it in `apps/server/.env.local` |
| No code arrives, or signing in stops halfway | Compare your Clerk application with the settings in the [README](README.md#run-it-on-your-computer) |
| "DATABASE_URL is not on this computer", or "Start the server with `bun run server`" | That is on purpose. Development uses only the database in Docker. Take the address from `apps/server/.env.example` |
| "Docker is not running" | Start Docker, then run `bun run setup` again |
| "The screenshot could not be saved" | The server has no storage for pictures. The split is saved, and nearly everything else works without it |
| No notification while the app is closed | That needs a Firebase project of your own. While the app is open, its banner works without one |

Still stuck? Ask on the issue you are working on, or open a new one.

## Rules of this project

- **Only Bun.** No npm, npx, yarn or pnpm in commands, scripts or documents. Packages with a native part are added with `bunx expo install` in `apps/mobile`.
- **Docker for the database.** The server on your computer takes no other one, and never the real one.
- **Pull requests only.** From the newest `main`, one change each. Nobody pushes to `main`.
- **Nobody waits for one person.** A question that somebody has to answer holds only what it is about, and has a time limit.
- **Expo before native code.** Kotlin and Swift only for what no Expo package can do.
- **Money is whole paise.** Never decimals. The shares always add up to the exact total.
- **Never guess an amount.** If a receipt can't be read with certainty, the field stays empty, and the person is asked. A wrong amount is worse than none.
- **Everything is private by default.** Each route returns only what the signed-in person may see, and a test proves that a stranger gets nothing.
- **No real data in the repository.** Names, numbers, UPI IDs and receipts in tests are made up.
- **Few words, few taps.** Before adding a button or a sentence, see what could happen by itself.
- **Our own look.** Use the parts in `apps/mobile/src/components` and the drawn icons, not system emojis or stock controls. For now, there is no dark mode.

What you contribute is under the [MIT license](LICENSE).
