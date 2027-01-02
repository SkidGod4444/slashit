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
    <img src="docs/images/home.png" width="200" alt="Home: what you spent each month as a bar chart, and what you gave and took in all">
    <img src="docs/images/split.png" width="200" alt="A shared screenshot: SlashIt has read the amount and the shop, and two friends are picked">
    <img src="docs/images/group.png" width="200" alt="A group that settles up with a few payments">
    <img src="docs/images/repay.png" width="200" alt="What you owe a friend, what it is for, and the button to repay it">
  </p>
</div>

## What it does

1. **Share** the screenshot of a UPI payment to SlashIt. Your phone reads the amount, who got it, the date and the UPI reference.
2. **Split** it with friends or a group, equally or by amount.
3. **Send** a picture of what they owe on WhatsApp, with one short link.
4. **Get paid back.** The link opens SlashIt, which makes a QR code with the amount for your friend's own UPI app. Above ₹2,000 they type the amount there.

SlashIt never moves money. Each payment happens in the UPI app that you pick.

It also takes care of this:

- **Both sides agree.** Friends are asked whether a split is right. Nobody gets rid of a debt by saying that they paid it, because whoever gets the money has to confirm.
- **Debts cancel out.** When two people owe each other, the smaller amount is taken off both sides. "How it adds up" shows the sum.
- **Fewer payments in a group.** In a group of three or more, "Simplify group debts" finds a short way to settle everything. It starts once everyone in the group has turned it on.
- **Paying back counts by itself.** Share the screenshot of it, and SlashIt offers to mark the debt as paid.
- **Reminders** come on the phone of whoever owes, after 3 days and then once a week. You don't have to ask a friend for your money.
- **Nothing is saved twice.** SlashIt notices when a payment is there already, and asks when it isn't sure.
- **All totals on one page:** what you spent, what you owe, what friends owe you and what is adjusted, by day, week, month or year.
- **What a group spent together:** who paid, what each person's part is and where it went.
- **A group ends clean:** people leave, and a group is deleted, once they are settled up. Someone who never pays can be taken out if the others agree.
- **Money given up front** is used up by that friend's bills, and is nobody's spending.
- **Borrow from a friend** until a day you both agree on. SlashIt asks them, and reminds you when it is time to give it back. It is only for friends who added each other, without interest or a fee, and the money never goes through SlashIt.
- **A history** like a bank passbook shows how each balance came about.

## Get the app

- **Android 7 or newer:** download the APK from [Releases](https://github.com/SkidGod4444/slashit/releases/latest). Your phone asks whether it may install it. After that the app updates itself. Only when its native part changes do you need to download it again.
- **iPhone:** the code is written for iOS too, but nobody has tested it on an iPhone yet, and there is no download.

SlashIt is not in the Play Store or the App Store.

## What it stores, and who sees it

You should know this before you use the app:

- **Payment screenshots** that you save are kept in a private bucket, and only you see them in the app. The maintainers use them, together with the text that was read from them, to train a better reader. There is no switch for this.
  - A screenshot leaves the app 30 days after everything in its payment is paid, but the file is kept for training. Deleting the payment or its picture yourself deletes both the picture and the text for good.
  - The screenshot of paying a friend back is kept too when you mark it as paid with it, and that one can't be deleted in the app.
- **Deleting your account,** in Settings, removes your name, photo, number, UPI ID, email and everything else that only you have. Friends keep the bills that they are in, under the name that they have for you. The payment screenshots and the text in them stay for training, so delete those first if you don't want that. With money still open, you and your friends get 7 days to settle up. What you still owe after that stays on their lists, with the email that they typed for you themselves, and the number if they typed it after this was added, until it is paid. It comes back to you if you sign up again with the same email. To know it again, the server keeps a mark of it that can't be turned back into the address, until nothing is owed. Our own copies of the database, for when something goes wrong, still have the account for at most 90 days.
- **Your friends** see the payments that they have a share in, and your UPI ID when you paid. In a group, everyone sees every payment made for it, and each other's name and number.
- **Anyone who is signed in** can find you by your name, your username or your full UPI ID, and sees those three. If your UPI ID is a phone number, most of its digits are hidden.
- **Details of your phone**, such as model, battery, network type and app version, are saved when you open the app, and deleted after 90 days. Crashes, start-up times and each start of the app go to Expo.
- **Never read:** your location, your other apps, and your contacts, apart from the one you pick.

[The privacy page](https://slashit.saidev.codes/privacy) says all of it for the people who use the app, with the companies that help to run it. The full list of phone details is in the [design](docs/design.md#telemetry-and-crashes).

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

Ideas, bug reports and pull requests are welcome.

- **Start here:** [CONTRIBUTING.md](CONTRIBUTING.md) goes through your [first change](CONTRIBUTING.md#make-your-first-change) step by step, and says [how to change each part](CONTRIBUTING.md#how-to-change-each-part). The [open issues](https://github.com/SkidGod4444/slashit/issues) have ideas to pick from.
- **The rules** are in [AGENTS.md](AGENTS.md), and they are strict because SlashIt deals with real money. They count for people and for AI tools. `main` takes only pull requests that pass every check and have the newest `main` in them.
- **A receipt that SlashIt reads wrongly** is one of the most useful things to report. **Never attach a real screenshot**: it has names, numbers and UPI IDs in it.

Found a security problem? See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The fonts, [Figtree](apps/mobile/assets/fonts/Figtree-LICENSE.txt) and [Bricolage Grotesque](apps/mobile/assets/fonts/BricolageGrotesque-LICENSE.txt), are under the SIL Open Font License.
