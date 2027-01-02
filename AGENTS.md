# Rules for coding agents

For every AI tool that works on this repository, and for whoever sends its work. SlashIt moves the real money of real people, so these rules are strict. A pull request that breaks one is not merged. `bun run check` finds some of it, and GitHub runs that on every pull request.

[CLAUDE.md](CLAUDE.md) is the map of the code, [docs/design.md](docs/design.md) says why things are the way they are, and [CONTRIBUTING.md](CONTRIBUTING.md) has each kind of change step by step. Read the parts that your task touches before you write anything.

## Set up, once

1. Have [Bun](https://bun.sh) 1.4 and [Docker](https://docs.docker.com/get-started/get-docker/), and start Docker.
2. `bun run setup`. It installs everything, makes your settings files and starts the database in Docker. It changes nothing that is there already.
3. `bun run test`, `bun run typecheck` and `bun run check`. All three have to pass **before** you change anything.
4. For the app, put your own test keys of Clerk where the [README](README.md#run-it-on-your-computer) says. Then `bun run server`, and `bun run android` in `apps/mobile`.

There is no other way to run the server. Never point it, a script or a test at a database that is not in Docker on your own computer.

## Before you write anything

1. **Start from the newest `main`:** `git fetch origin && git switch -c <name> origin/main` (with a fork, it is `upstream` instead of `origin`, here and below). Then look at the open pull requests. If one changes the same files, say so in the issue first.
2. **One change for each pull request.** Leave everything else as it is: no reformatting, no renaming, no "while I am here".
3. **Search before you build.** If the app has a part, a function or a rule for it, use that one.
4. **Ask when it is not decided.** Write the question on the issue. Do not guess about money, privacy or who has to agree.

## Never

**Money and people**

- Never let one person's silence stop others. What waits for an answer may hold only the shares that it is about. It needs a time limit, and something safe that happens at the end of it.
- Never count money as paid because the one who owes it says so. Only the one who gets it can confirm.
- Never guess an amount or a name. If it is not certain, ask the person.
- Never let borrowing become a lending service: no interest, no fee of any kind, nobody who is not a friend on both sides, no money that SlashIt holds, and no words that offer loans. Only the owner can change one of these, [after legal advice](docs/design.md#borrowing).
- Never put a real name, number, UPI ID, receipt or screenshot into code, tests, pictures, commits or comments. Make them up.
- Never drop a screenshot or its reading. SlashIt learns from them, and the app says so where it asks for one.

**The app**

- Never write Kotlin or Swift for what Expo can do. Use TypeScript and an Expo package, so that it works on Android and iPhone. Look into the installed version of the package, not into your memory.
- Never change the native part without saying so: `modules/`, `app.json`, `app.config.ts`, fonts, icons or a package with a native part. An update can't carry it, and everyone has to install the app again.
- Never use ready-made parts, system dialogs, system emojis or a dark mode. Everything on screen comes from `src/components`.
- Never take something off a screen, or replace it, to make room for yours.

**The server and its database**

- Never edit, rename or delete a step in `apps/server/drizzle` that is on `main`. Never write one by hand. Change `src/schema.ts` and run `bun run migration --name <name>`.
- Never break an app that people still have. New fields are optional, old ones stay.
- Never change a share outside of `logged()`, and never lock shares in another order than that of their ID.

**The repository**

- Never use npm, npx, yarn or pnpm, not even in a document.
- Never push to `main`, and never force a push to a branch that is not yours.
- Never run `bun run deploy`, `deploy:dev`, `update`, `release` or `backup`. They reach real people. Only a maintainer may ask for one, in their own words and each time again.
- Never open, print or commit a `.env` file or a key.
- Never skip, weaken or delete a test to make it pass.

## Before you open the pull request

1. **Get the newest `main` again:** `git fetch origin && git merge origin/main`. In a conflict, keep what **both** sides added, and read the file afterwards. Taking one side whole deletes someone's work.
2. **If you have a step for the database and `main` has got a new one,** [make yours again](CONTRIBUTING.md#a-table-in-the-database) with the number after it. Two steps never have the same number.
3. **Write tests** for what should happen, for what a stranger must not see, and for what happens when nobody answers.
4. **Write what is new, for the people who use the app.** One small file in `apps/mobile/src/whats-new`, as [CONTRIBUTING.md](CONTRIBUTING.md#say-what-is-new) says. The app shows it after the update, so write it in plain words, and only what is true. GitHub refuses a change to the app or the server without it. Only if nobody can notice the change, tick that in the pull request and say why.
5. Run `bun run test`, `bun run typecheck` and `bun run check`.
6. **Try it in SlashIt (Dev)** with made-up people, if it can be seen. SlashIt without "(Dev)" is the real app. Never test there.
7. Change `docs/design.md` when a decision changes, and `apps/web/public/privacy.html` (with its date) when something new is kept, someone else sees it, or another company gets something.
8. **Fill in the template truthfully.** Say what you did not test. "Not tried on a phone" is fine. Saying that you did when you did not is not.

If a check fails, fix the cause. Do not change the check.
