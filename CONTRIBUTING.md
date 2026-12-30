# Contributing to SlashIt

Thanks for helping. The [README](README.md#run-it-on-your-computer) shows how to run everything on your computer.

## Report a bug

Open an issue with what you did, what you expected and what happened, along with your phone's model, its Android version and the version of SlashIt.

**Never attach a real payment screenshot.** It has names, phone numbers, UPI IDs and parts of account numbers in it, and issues are public. For a receipt that is read wrongly, name the UPI app, and write out the lines that matter with made-up names and numbers.

## Change something

1. For anything bigger than a small fix, open an issue first, so that nobody works for nothing.
2. Make a branch from `main`.
3. Run `bun run test` and `bun run typecheck`. GitHub runs both again on your pull request.
4. Open a pull request that says what changes for the person who uses the app. Add a picture if it can be seen.

## Rules of this project

- **Only Bun.** No npm, npx, yarn or pnpm in commands, scripts or documents. Packages with a native part are added with `bunx expo install` in `apps/mobile`.
- **Money is whole paise.** Never decimals. The shares always add up to the exact total.
- **Never guess an amount.** If a receipt can't be read with certainty, the field stays empty, and the person is asked. A wrong amount is worse than none.
- **Everything is private by default.** Each route returns only what the signed-in person may see, and a test proves that a stranger gets nothing.
- **No real data in the repository.** Names, numbers, UPI IDs and receipts in tests are made up.
- **Few words, few taps.** Before adding a button or a sentence, see what could happen by itself.
- **Our own look.** Use the parts in `apps/mobile/src/components` and the drawn icons, not system emojis or stock controls. For now, there is no dark mode.

## Where to look

- **A receipt is read wrongly:** `packages/core/src/parser.ts`, with tests in `parser.test.ts` and `layouts.test.ts`.
- **A route or a rule on the server:** `apps/server/src`, with tests in `apps/server/test`.
- **A table:** change `apps/server/src/schema.ts`, then run `bun run migration --name <name>` in `apps/server`. Never edit a migration that is already in the repository.
- **A screen:** `apps/mobile/src/app`.
- **Why something is the way it is:** [docs/design.md](docs/design.md). If you change a decision, change that document too.

What you contribute is under the [MIT license](LICENSE).
