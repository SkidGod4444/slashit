<div align="center">
  <img src="apps/web/public/icon.png" width="112" alt="SlashIt logo: a gold rupee coin, cut in two">
  <h1>SlashIt</h1>
  <p><b>You paid. Now slash it.</b><br>Share the UPI screenshot, and SlashIt splits it with your friends.</p>
  <p>
    <a href="https://slashit.saidev.codes">Website</a> ·
    <a href="https://github.com/SkidGod4444/slashit/releases">Download for Android</a> ·
    <a href="docs/design.md">How it works</a> ·
    <a href="CONTRIBUTING.md">Contribute</a>
  </p>
  <p>
    <img src="docs/images/home.png" width="250" alt="Home, with the month's spending, what friends owe, and the button to add a payment">
    <img src="docs/images/payment.png" width="250" alt="A payment of ₹7,960, split with one friend">
    <img src="docs/images/repay.png" width="250" alt="The page to repay ₹1 to a friend">
  </p>
</div>

## What it does

1. **Share** the screenshot of a UPI payment to SlashIt. It reads the amount, who was paid, the date and the UPI reference on your phone.
2. **Split** it with friends or a group, equally or by amount.
3. **Send** a picture of what they owe on WhatsApp, with a short link.
4. **Get paid back.** The link opens a page to repay in any UPI app, with the amount and the note filled in.

Friends see the same balance in their own app, and hear about it when something changes. A history like a bank passbook shows how each balance came about. When two people owe each other, in a group or outside it, the smaller amount is taken off both sides, and a page shows how it adds up. Money that a friend gives you up front is used up by their share of what you pay, and does not count as your spending.

SlashIt never moves money. A payment happens in the UPI app that you pick.

## Get the app

- **Android:** download the APK from [Releases](https://github.com/SkidGod4444/slashit/releases). The app updates itself after that, except when its native part changes.
- **iPhone:** the code is written for iOS too, but nobody has tested it on an iPhone yet, and there is no download.

SlashIt is not in the Play Store or the App Store.

## What it stores

You should know this before you use the app:

- **Payment screenshots** that you save are kept in a private bucket, and only you see them in the app. The maintainers use them, together with the text that was read from them, to train a better reader. There is no switch for this. A screenshot leaves the app 30 days after everything in its payment is paid, but the file is kept for training. Deleting the payment or its picture yourself deletes both the picture and the text for good. The screenshot of paying a friend back is kept too when you mark it as paid with it, and that one can't be deleted in the app.
- **Details of your phone**, such as model, battery, network type and app version, are saved when you open the app, and deleted after 90 days. Crashes and start-up times go to Expo.
- **Never read:** your location, your other apps, and your contacts, apart from the one you pick.

The full list is in the [design](docs/design.md#telemetry-and-crashes).

## What is in here

| Folder | What it is | Built with |
|---|---|---|
| [`apps/mobile`](apps/mobile) | The app for Android and iOS | Expo SDK 58, React Native, Expo Router |
| [`apps/server`](apps/server) | The API | TypeScript, Drizzle, Postgres, on Neon Functions |
| [`apps/web`](apps/web) | The website, and the pages behind the links | Plain HTML, on Vercel |
| [`packages/core`](packages/core) | Reading receipts, splitting and messages, with no dependencies on a phone or a server | TypeScript, zod |

Sign-in is by email code through Clerk. Notifications go through Firebase.

## Run it on your computer

You need [Bun](https://bun.sh) 1.4, [Docker](https://docs.docker.com/get-started/get-docker/), a free [Clerk](https://clerk.com) application, and Android Studio with JDK 17. For the tests alone, Bun is enough.

```sh
git clone https://github.com/SkidGod4444/slashit.git
cd slashit
bun run setup
```

The last line installs everything, makes your settings files and starts the database in Docker, which has to be running. It changes nothing that is there already.

1. In Clerk's dashboard, set up your application like this:
   - Sign-up and sign-in with an **email address**, and with an **email verification code** as the only way to sign in. Password, phone number and username are off
   - On the page **Native applications**, the **Native API** is on
2. Put your Clerk **secret** key in `apps/server/.env.local`, and the **publishable** key in `apps/mobile/.env.development.local`. The rest can stay as it is: the server then saves no pictures.
3. Start the server: `bun run server`. Leave `DATABASE_URL` as it is. The server takes only the database in Docker on your own computer
4. In a second terminal, build the app and open it on a phone or an emulator: `cd apps/mobile && bun run android`
5. Sign up with a made-up address such as `asha+clerk_test@example.com`. Clerk sends no email to it, and the code is `424242`

From then on, `bun run mobile` is enough, unless the native part changes. The phone and the computer have to be in the same Wi-Fi. If something does not work, [CONTRIBUTING.md](CONTRIBUTING.md#when-something-does-not-work) has the usual reasons.

## Commands

| Command | What it does |
|---|---|
| `bun run setup` | Gets your computer ready, with the database in Docker |
| `bun run check` | Checks the rules of the project against `main` |
| `bun run test` | All tests. They need no accounts and no internet |
| `bun run typecheck` | Checks the types everywhere |
| `bun run server` | The server on this computer, with its database in Docker |
| `bun run mobile` | The development server of the app |

The maintainers' commands, for putting a new version online, are in [docs/releasing.md](docs/releasing.md).

## Contribute

Ideas, bug reports and pull requests are welcome. If you work with an AI tool, it has to follow [AGENTS.md](AGENTS.md). [CONTRIBUTING.md](CONTRIBUTING.md) goes through your [first change](CONTRIBUTING.md#make-your-first-change) step by step, and says [how to change each part](CONTRIBUTING.md#how-to-change-each-part). The [open issues](https://github.com/SkidGod4444/slashit/issues) have ideas to pick from. A receipt that SlashIt reads wrongly is one of the most useful things to report, but **never attach a real screenshot**: it has names, numbers and UPI IDs in it.

Found a security problem? See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The fonts, [Figtree](apps/mobile/assets/fonts/Figtree-LICENSE.txt) and [Bricolage Grotesque](apps/mobile/assets/fonts/BricolageGrotesque-LICENSE.txt), are under the SIL Open Font License.
