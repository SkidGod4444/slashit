# The design of SlashIt

What SlashIt does, how it is built, and why it is that way. If a change goes against something here, change this document in the same pull request. How to put a new version online is in [releasing.md](releasing.md).

"The owner" is the person who started SlashIt and decides about it.

## Intent

One person pays a shared bill by UPI. Today they work out who owes what and chase each friend by hand. SlashIt starts from the payment screenshot they already have, does the split, and shows everyone involved the same balance.

The app is for iOS and Android and should look the same and feel native on both. The owner asked for every part of it, from buttons to cards, to be our own.

## Scope

| | v1 (this design) | v2 (outline only) |
|---|---|---|
| Who installs it | Everyone in the group | Same |
| Friends see | Shared balances in the app, plus a WhatsApp message | Same |
| WhatsApp | Payer sends a picture and a link to repay | Automatic reminders from a business number |
| Login | Email address, checked with a one-time code by Clerk | Same |
| Server | API and Postgres (reached with Drizzle) | Same, plus a reminder job |

### v1 goals

1. Share a GPay, PhonePe or Paytm screenshot to SlashIt and get the amount, payee, date and UPI reference filled in.
2. Split it equally or by custom amounts.
3. Add friends by name, email or phone number. When a friend signs up with that email, everything they are part of is already in their account.
   Or make a group and send its link or code: whoever opens it joins, and payments can be split with everyone in it at once.
4. Send each friend, or a group chat, a picture of what they owe on WhatsApp, with a link to repay it.
5. See who owes whom, and mark shares as paid from either side.
6. Hear about it when a friend adds, changes or marks something you are part of.

### v1 non-goals

Automatic WhatsApp messages, working offline, moving money, currencies other than INR, reading itemised restaurant bills, and reading payment screens in languages other than English.

### What would make it a failure

- It saves a wrong amount without the user noticing.
- Fixing a badly read screenshot takes longer than typing the amount.
- Any other person in the app than the payer sees a payment screenshot. (Changed on 2026-12-30: SlashIt itself uses them to train its own reader.)
- Someone sees another person's balances by typing that person's number.

## Approaches considered

**App framework**

| Option | Trade-off |
|---|---|
| **Expo (React Native) with TypeScript: chosen** | One codebase, native code where it matters (glass, reading text, notifications), built-in support for receiving shared images |
| Flutter | One codebase and one look, but text reading and the share menu lean on community packages |
| Swift and Kotlin | Most native control, but every screen is built and maintained twice |

**First release**

| Option | Trade-off |
|---|---|
| Payer-only | No login or server, but friends cannot see balances |
| **Everyone installs: chosen by the owner** | Shared balances from the start. Needs accounts, a server and invitations |

**Matching friends to accounts**

| Option | Trade-off |
|---|---|
| **By username: chosen by the owner** | The easiest to ask for, and it can be searched. It may link an account, because only one account can have it and its owner picked it. Adding someone sends them a friend request, so picking the wrong person shows them nothing |
| **By proved email address, or by a shared group or payment: also chosen** | Email codes are free. The payer has to know the address, or send a group link |
| By verified phone number | The first choice, because the payer already has the number. Codes by SMS cost money and need a registered sender, and a number nobody has checked would let anyone see a friend's splits by typing it |
| By invite link only | Breaks if the friend installs the app without opening the link |

**Signing in**

| Option | Trade-off |
|---|---|
| **Clerk with our own screens: chosen by the owner** | Sends the codes, limits wrong tries and keeps sessions. Free for this size, but it is an outside service, and going live needs a domain |
| Our own codes and sessions | No outside service, but a mail or SMS sender to run and more that can go wrong |

## Constraints

- **Bun only.** No npm, npx, yarn or pnpm in commands, scripts, docs or CI.
  - Create the project from the Expo SDK 58 template archive followed by `bun install`, because `bun create expo-app` can run `npm pack` internally.
  - Node stays installed. Expo's iOS and Android build files call `node` directly.
- **Rules that a computer can check are checked.** `AGENTS.md` has them for AI tools, and `bun run check` runs on every pull request. It came after three pull requests in a row that were good ideas, but took a number of a database step twice, brought native code for something Expo can do, and left out a change that was already on `main`. Written rules alone would not have stopped that.
- **Expo SDK 58**, the current stable release.
- Sharing and text reading need native code, so development uses development builds, not Expo Go.
- Plain Bun workspaces: `packages/core`, `apps/server`, `apps/mobile`. No Turborepo.
- Builds run on the developer's Mac. GitHub runs the tests on each push and pull request.
- Real payment screenshots contain names, phone numbers and UPI IDs. They are never committed. Test fixtures are recognised text with personal details replaced.

## Accounts and friends

- **Sign up:** enter an email address, enter the 6-digit code, then name, the mobile number that your UPI is linked to, and UPI ID. All three are needed, and the server refuses a profile without them. Accounts from before that are asked once, before Home opens. A profile photo is optional. It is moved, zoomed and turned under a round window before it is saved. Signing in again needs only the address and code. There is one path for both, and it does not say whether an address has an account until the code was right.
- **Clerk** sends the codes, stops too many wrong tries and keeps people signed in. The app shows its own screens and sends Clerk's short-lived token with every request. The server checks that token itself. Password sign-in is off.
- **The proved email address is the account.** The server keeps Clerk's id next to it, and finds the account by the address again if that id changes, as it does between Clerk's test and real versions.
- **Without internet** the app opens with the last known profile. Only the server saying that a new token is no good signs someone out. If the server or Clerk cannot be reached, nobody is signed out, and splits that wait are kept.
- **Username:** picked on a screen of its own right after the profile, and once by accounts from before there were usernames. 3 to 20 small letters, numbers and _, starting with a letter. While you type, the screen says whether it is free. The server has the last word, so two people can never get the same one. Ideas come from your name, never from your email address. Names that sound like SlashIt itself are refused. It can be changed on your profile, which Settings opens, but only 30 days after it was picked or last changed, and only once every share is paid, both what you owe and what you are owed (the owner's rules). Until then the screen says what is missing. The first one can always be picked. Friends are linked to the account, so a change does not unlink anyone.
- **Search** (the owner's rule: by name, username and UPI ID) needs two letters and finds at most 10 people. It looks at the start of a username or of any part of a name. "@" in front looks at usernames only. It shows those three things and nothing else: no email address, number or picture.
- **UPI IDs in search:** many are a phone number, so 10 or more digits in a row are shown as `98••••••10`. For the same reason a UPI ID is found only when it is typed in full. Otherwise the hidden digits could be guessed one by one.
- **Open:** nothing yet limits how many searches one account can make, and nobody can block someone. Both should come before a store release.
- **Friend requests** (the owner's rule: sent through notifications, with accept and reject): adding someone found by search asks them first.
  - They are on your list at once, marked "request sent", so you can split with them right away. They see nothing of it before they accept.
  - **Accept** puts both on each other's list, shows them what you split so far, and tells you.
  - **Reject** tells you nothing. You keep them as a name on your list. Asking again does not reach them, but they can still ask you, which counts as a yes.
  - Nobody has to answer when the other one already asked, already has them on their list, or shares a group or a payment with them.
  - Removing the friend takes the request back. One account can ask 30 new people a day.
- **Unfriending** (the owner's rule: everything has to be settled first): as long as anything between the two is not marked as paid, whoever owes it, neither can unfriend the other.
  - It ends the friendship on both lists, and the other one is not told. Past payments stay for both, so earlier months do not change.
  - Nothing new can be split with them. An old payment keeps their share as it was.
  - Being friends again takes a new request, and the earlier payments come back with it. An email address or a shared group still connects at once.
  - If an old payment is marked as not paid after all, it is on Home again for both until it is settled.
  - A friend who is only a name is removed the same way.
- **Adding a friend:** by searching for them, from contacts, from friends used before, or typed in. "Add friend" is on Home and wherever a payment is split. As soon as a name is typed, it can be added as it is, also when nobody is found. Someone found by search gets a friend request, and the app says before sending it that they will see your name, number and UPI ID once they accept. The friend is on Home at once, with "no splits yet". Someone who has split a payment with you or is in a group with you is offered too. Numbers are stored with the country code, so 98765 43210 and +91 98765 43210 are the same.
- **Matching:** a friend entry is linked to an account when that account proves the email address in it, whichever comes first, the split or the sign-up. Adding someone from a shared group, or because they paid for you, links them at once. Someone found by search is linked when they accept. A friend you only had by name is connected with "Find them on SlashIt" on their page, and sees the earlier splits too once they accept.
- **A phone number opens nothing.** People type their own, and nobody checks it. It is there for WhatsApp. If a stranger types your friend's number into their profile, they see nothing.
- **Name-only friends:** allowed. They match once the payer adds their email address or finds their account.
- **Open:** when someone joins and gives the number of a friend on your list, ask you "Is this them?", and link them only after a yes.
- **What a friend can see:** payments they have a share in, with everyone's name and share, and the payer's UPI ID. Not other people's numbers, and not the UPI reference.

### Groups

- **Making one** takes only a name. The next screen has its code, like `K7RM-4QXT`, and sends the link on WhatsApp or any other way. Friends are never picked from the contact book for a group.
- **Joining:** the link opens the invite: the group's name, who made it and when, how many are in it, and those of them you know already. "Accept invite" joins, and nothing happens before that. Typing the code, or "Paste code" with the code or the whole message copied, leads to the same screen. What was copied is read only on that tap. The page also says where a code comes from, and leads to making a group. A link opened before signing in is kept until after it.
- **The code** has 8 characters without look-alikes such as 0 and O. Capitals, spaces and dashes do not matter. A wrong code, an old code and a code that never was get the same answer.
- **The link** is `/j/CODE`. It opens a small page that shows the code and opens the app. The page says nothing about the group.
- **How a group looks:** an icon of our own, chosen from its name (a trip, a flat, food and so on, and the coin when nothing fits), and an orange cover on its page with the invite button. System emojis are never used. The words are in `packages/core/src/group.ts`, the drawings in `apps/mobile/assets/logo/groups`.
- **What members see:** each other's name and number, and every payment made for the group, with names and amounts. The UPI ID of the payer shows only to those with a share, and marking as paid stays with the two people of a share. The join screen says this before joining.
- **The maker** can rename the group, change the code, take people out and delete it. Taking someone out changes the code too. Others can leave. Payments stay as they are in every case.
- **Settle up first** (the owner's rule): nobody leaves a group, or is taken out of it, while something is open between them and someone else in it. The group can be deleted once everyone in it is settled up. The server checks it, so it holds for older apps too (`unsettledIn` in `cut.ts`).
  - What is adjusted in full counts as settled, as everywhere on screen. What someone says is paid counts only once it is confirmed.
  - What is open with a friend without an account, or with someone who is out of the group, holds nobody. It stays between the two.
  - Whoever gets the money can always end it by marking it as paid, also without an answer (7 days). Whoever owes it cannot, so a friend who never confirms keeps them in the group. Nothing else of theirs waits for that.
  - The one who made the group sees who is not settled up, without an amount or with whom. Everyone sees it of themselves.
- **Taking someone out together** is the way on when someone never settles up (`leaving.ts`). The one who made the group asks, and everyone else answers on the group's page.
  - They are out as soon as all the others said yes. One no ends it, and nobody is told whose it was.
  - **Without an answer**, people are asked again after 3 days and after 6. After 7 days, whoever has not answered does not stop the others any more. That is safe because no money changes: every debt stays as it was, and can still be paid and confirmed.
  - The person hears about it at the start, so they have these 7 days to settle up. Once they do, the vote is over and they stay.
  - It cannot be about the one who made the group. While they wait for a group repayment, or someone waits for their answer to one, it ends after that.
  - An older app shows the question as a notification, but has no buttons for it. Then the 7 days decide.
- A group has at most 50 people. Its maker hears when someone joins.
- **Next to each member** is what is left between you in this group, after what you two owe each other elsewhere is adjusted (see below). It says so: "₹783 adjusted with what you owe them". Tapping it opens "How it adds up". The orange cover, the group on Home and each payment show what is left too. "Repay" shows only when you owe them something here.
- **"Spent together"** on the cover opens a page with what the whole group spent, in all or in one day, week, month or year: what each person paid and what their part is, where it went, and each payment. It counts whole bills, while Totals counts only your own part of them. Repayments are left out, and paying someone back changes nothing there. What is still open stays on the group's page.
  - Anyone in the group sees it, with no more than the payments already show them. Someone who left the group still has their row, but no picture. A friend without an account has one for each friend who added them, because two people with one name may not be the same.
  - The server sends the bills with everyone's part (`GET /groups/:id/spending`), and the phone adds them up, because a day or a month begins in the phone's own time zone. What was paid and all the parts come to the same total, to the paisa.
- **Someone joins later:** whoever paid for something before that sees "Split earlier payments with them?" on the group's page, with how much it comes to. "Split equally" asks once more and then adds them to all of those payments. "Leave out" makes the question go away on that phone. It never happens by itself, because anyone with the link can join, and it changes what others owe.
  - Only the payer can do it, for their own payments, as with any other change to a payment.
  - It is offered for payments that everyone who was in the group then shares equally. One with typed amounts, for only some of the group, or with someone who is only a name can still be changed by hand. The name can be the very person who has now joined.
  - A payment where someone has paid their share stays as it is, because a new amount would undo that.
  - All of the payments change, or none. If someone pays in the meantime, the app says so and shows what is left.
  - The server works this out each time from when people joined and when payments were saved, so nothing about it is stored (`apps/server/src/earlier.ts`).

### Deleting your account

"Delete account" in Settings opens a page that says what goes and what stays, before anything happens. The owner decided these rules on 2027-01-02. They are in `apps/server/src/deletion.ts`.

- **With nothing open it goes at once.** What is adjusted in full is not open, as everywhere. What whoever gets the money says is paid counts as paid here. A friend without an account holds nobody.
- **Otherwise everyone gets 7 days to settle up.** The friends with whom something is open hear about it at the start. It goes as soon as everything is settled, and after 7 days in any case. Until then "Keep my account" stops it.
- **After 7 days, what friends owe them ends,** because only the one who gets money can let go of it, and nobody is left who could confirm it. **What they owe stays** on the friend's list, under the name that the friend has for them. The friend can let go of it alone by marking it as paid.
  - What the friend owed them is already taken off. The friend cannot mark that as paid as long as something of the other side is left, because nobody is there to confirm it, and it would make the debt larger by the friend's word alone.
  - When the two owe each other, only what is left after adjusting counts. If the friend would get money, every share stays as it was, so that exactly the same is left. If not, all of them end together.
  - A loan that bills don't change is looked at by itself, as everywhere.
  - A group repayment that waits for an answer counts for nothing, as after 7 days without one.
- **A friend who still gets money keeps the number and email that they typed for them,** until it is paid (the owner's decision, 2027-01-02). Without them, there would be no way to ask for it. They go within minutes after that.
  - The app fills in the number by itself when someone is added from a group or a payment. That is the number of the account, not one that the friend had, so it goes at once. `phone_typed` tells the two apart. For numbers from before this, nobody knows, so they go too. The same holds when a friend had no number on their list and then saves the one of the account, because the app can have filled it in. An email was always typed.
  - Someone who still gets money and adds the same email or number again finds the entry they have. A new account is always a new friend, even with the same number.
- **What goes:** name, photo, number, UPI ID, email, username, phones, telemetry, notifications, links to pay, requests, and their own list of friends. Bills that nobody else has a part in go too, unless there is a payment picture or a reading.
- **What stays:** the bills that friends are in, with their history, because they are the friend's too. Others in a group who had them on no list read "Deleted account". **Payment pictures and what was read in them stay** to learn from (the owner's decision). The page says so before anyone deletes, and that a picture deleted in its split before is gone for good.
- **Groups they made** go to whoever has been in them the longest, who hears about it. One without anyone else goes.
- **The row in `users` stays, emptied,** with `deleted_at`. Bills, history and what is adjusted hang on it, so a cascade would take the friend's money away. `joined` is false for a friend whose account is gone, and nothing is asked of them or sent to them.
- **Leaving is no way out of a debt.** Whoever still owes something and signs up again with the same email gets their account back, with every bill and what is adjusted as it was, because it is the same row. Their friends hear that they are back. What friends owed them has ended and stays ended, and they fill in their name, number and the rest again.
  - To know the address again, the row keeps a mark of it (`return_mark`): an HMAC with the server's Clerk key, from which the address cannot be read. It is there only as long as something is owed, and goes within minutes once the friend lets go of the debt. With a new Clerk key, old marks fit nobody any more, and the person starts empty.
  - If a friend added them again in the meantime, the two entries become one.
- **Coming back in any other way** makes a new, empty account: when nothing is owed, or with another email. Old bills never move to it. A friend adds it as a new friend.
- **Clerk** is told after everything is saved. If it does not answer, it is asked again later. The number that Clerk gave them stays in the row until then, and for 10 minutes at least, so that a token from before cannot make a new account.
- **Our own copies of the database** still have the account. Each one deletes itself at the latest 90 days after it was made (the owner's decision, 2027-01-02), also when nobody releases anything ([docs/releasing.md](releasing.md)).

### Fewer payments

- Groups of three or more can opt in. Everyone must agree, including anyone who joins later. Members then see the same list of transfers and can open “How it adds up” to see the shares and each person's total. Only the person sending a transfer gets its recipient's UPI ID in the plan.
- Only open shares between current members in this group count. Private bills, disputes and individual payments awaiting confirmation stay separate. For example, if Asha owes Rahul ₹300 and Rahul owes Priya ₹300, Asha pays Priya ₹300. Rahul pays nothing.
- The server works in whole paise. After pairing equal and opposite balances, it finds the most zero-sum sets of people for up to 16 remaining balances. This gives the fewest transfers. For larger sets it matches the largest balances first and labels the result “Suggested payments”.
- The sender marks a transfer as paid. Only its recipient can confirm it. The sender can take it back, and the recipient can say that it did not arrive.
- **What a waiting transfer holds:** only the shares on the way from the sender to the recipient, and only as much of each as it covers (`coverOf`, the shortest way first). That is worked out when it is sent and kept with it, in `group_transfers` and as `held_paise` on the shares. So confirming it does not depend on anything that happened since: new bills, votes, or people who joined or left.
- **Nobody waits for someone else's answer.** Everyone else can pay, edit, join and vote, and several transfers can wait at once. The plan counts those that wait as if they had arrived, so nobody is asked for the same money twice. Only those whose shares it is about cannot leave, and the group cannot be deleted. Without an answer that ends after 7 days. (The first version locked the whole group until one person answered.)
- **Without an answer**, the recipient is asked again after 3 days and after 6. After 7 days the transfer is let go, and the sender hears about it. Nothing counts as paid then, because only the one who got the money can know. The question in the notifications goes away with the transfer.
- Money that was really sent has to count. So when someone adds a bill while it is on its way, it is still accepted, as long as the sender still owes that much and the recipient still gets it (`fits`).
- Confirmation records the amount covered on each share in its history. What found nothing to settle on the way is kept as money given, and a later transfer uses it up. It adds nothing to spending. Debts that go round in a circle are settled at the same time. If everyone's balance is zero from the start, a member can clear the shares without sending money.
- A test sends, confirms and declines transfers at random in hundreds of made-up groups, and checks that nobody's total ever differs from what was billed and paid (`settlement.test.ts` in `packages/core`).
- A covered bill keeps its original amount and only the remainder is payable. Add corrections separately so changing one bill cannot undo a confirmed transfer across several bills.

## v1 user flow

```
GPay / PhonePe / Paytm
        |  Share > SlashIt      (or "Add payment" inside the app: take a photo or pick a screenshot)
        v
 Review payment  ->  Split  ->  Send  ->  Home

"Add payment", type the amount
        v
 New payment  ->  Send  ->  Home
```

Three kinds of image come in, and all are supported:

- a screenshot the user took of the payment app
- the receipt image the payment app creates when the user taps its own Share button
- a photo of a paper bill, taken in the app. Its final total is offered with one tap. It is filled in only if it has a clear ₹ or Rs and nothing else disagrees, because a bill has many amounts and the ₹ can be misread

### What it was for

A bank's name for who got the money, such as "MR RAVI KUMAR", tells friends nothing. So a payment says **who paid what, for what, and to whom** (the owner's rule, 2026-12-31).

- **"What was it for?"** is asked wherever a payment is added: when a screenshot is shared or picked, when it is typed in, and in Edit. One tap on Food, Cab, Groceries, Movie or Rent answers it, or a few words. It can stay empty and never holds anyone up.
- **Left empty,** the payment is called "Payment to Ravi Kumar", without the bank's title and capitals (`packages/core/src/title.ts`). What the bank wrote is stored as it is.
- **It can be said later:** the payment's page keeps asking the payer, and one tap saves it. No amount changes with that, so nobody is told or asked again (`POST /payments/:id/note`).
- The payment's page then reads "₹620 for Cab. You paid Ravi Kumar on 31 Dec 2026".

### What kind it was

Each payment counts as Food, Shopping, Rides, Trips, Home and bills, Fun, Health and care, Studies or Other (`packages/core/src/kind.ts`). Nobody picks one.

- **What someone typed goes first,** then the name of the shop. "Hospital bill" is health and "Birthday cake" is food, because a word that says more goes before one that says little, and "Petrol for the trip" is petrol. A small slip such as "Resturant" is understood in longer words.
- **The name of a shop** helps when there is no note, or one such as "With Meera". Companies that the bank knows by another name are in the list too. Words that are also names of people count only in a note, because most payments go to someone's own name.
- **A shopkeeper's own name** says nothing. But once "Chai" was typed for one payment to them, the others to the same full name count as food as well, as long as it was always the same. It is never learned from money that went to a friend, and only from payments that the person can see anyway.
- **The server works it out on each read** and sends it along (`spentOn`), because the lists do not show the shop's name beside a note. Nothing of it is stored, so a better list of words also sorts old payments. An older app goes by the title alone.
- **Not from the UPI QR code:** the number for the kind of shop in it reaches only the payment app. It is in no screenshot.
- **Other is an honest answer.** Without a known word nothing is guessed, and the payment's page keeps asking the payer what it was for.

### Never saved twice

The same payment reaches SlashIt in several ways: the same screenshot again, the one that a UPI app shares from its payment history, the bank's page, a friend's screenshot of it, or an amount typed in (the owner's rule, 2026-12-31: nobody saves the same payment again).

- **What is compared** (`packages/core/src/same.ts`, with `apps/server/src/same.ts` looking for it): the UPI reference, the picture, the amount, the date and time, and who got it.
- **Certain:** the same UPI reference, because a bank gives it only once. It cannot be saved a second time, and the app offers the one that is there.
- **Likely:** the very same picture, or the same amount at nearly the same time: one minute apart, or five when the name fits too. What was typed in counts for twelve hours, because its time is only when someone typed it. Two different references are always two payments, except in the same minute with one or two digits that differ, which is a misread one.
- **A likely one is a question, never a refusal,** because two teas for ₹20 are two payments. The screenshot's page and Review show "This looks like one you already added" with a link to it. Saving anyway asks "Is it the same payment?", and "No, a new one" saves it.
- **Friends' payments** count only with the same reference or picture, as two people can pay the same amount in the same minute. They are named only to someone who can see that payment. It is a question there too.
- **Old apps** cannot ask, so for them only the certain ones are refused. An app that can ask sends `sure: false`, gets `409 maybe_same`, and sends `sure: true` after a "no". `POST /payments/same` tells about it earlier, without saving anything.
- **Not found:** a picture without a date, a time and a reference that is shared more than twelve hours after the payment, unless it is the same picture. Asking about every equal amount would teach people to tap the question away.

### Questions wait for an answer

The owner's rule (2026-12-31): a question with two answers stays until one of them is pressed. The back button and a tap beside it do nothing.

- **After the app was closed** or crashed, the same question opens again on Home: whether a repayment went through, whether a payment was a bill or money given, and whether it is the same as another one. The payment is kept on the phone meanwhile, with who pays what (`hold` in `lib/quick-split.tsx`, `lib/repayment.ts`).
- **Questions of friends** ("Is this right?") wait on Home under its bar, and the page moves down to make room. On other pages they can be pushed away.
- **Not brought back:** a question before something is deleted, changed or signed out. Closing the app there means no.
- "Did it go through?" marks only what the repayment was for, not what was added in the meantime.

### Home

```
 (  Day  |  Week  |  Month  |  Year  )
 You spent in December          See more
 ₹3,552
 Jul  Aug  Sep  Oct  Nov  [Dec]      a bar for each month
 ----------------------------------
 Food ₹724   Fun ₹601   Shopping ₹240
 ----------------------------------
 Given in all     / Taken in all
 ₹5,518           / ₹785
 ₹1,692 unpaid    / ₹217 not used
 ----------------------------------
 Friends         (R) owes ₹1,232   (S) you owe ₹400
 ----------------------------------
 Payments
 (  All  |  Given  |  Taken  )
 [Any time v] [All friends v] [Paid and unpaid v]
 29 Dec  Dinner     You paid for Rahul      ₹460
                           ( Add payment )
```

- "You spent" is the user's own part of each split bill, whoever paid it. "Given" is what friends' parts came to when the user paid. "Taken" is the user's part when a friend paid.
- **Spending by day, week, month or year.** The chart starts with the time that it is now. Given, taken and the list start with everything, because what is unpaid does not end with a month: on 1 January, all of the old year was gone from Home. Tapping a bar, or sliding a finger along the bars, picks that time for the figures and the list. Tapping it again shows everything. Below are the three things that most went to, by what each payment was for (see "What kind it was").
- **"See more"** opens the Totals page, for everything or for one day, week, month or year: what you spent, what you owe, what friends owe and what is adjusted, each friend with their part of it, the average, where it went, who paid, and each payment. What is open is of the payments from that time, as it stands now: a bill of December that was paid in January is not open in December any more. What waits for a yes is not counted as owed, and neither is money given. **"How it adds up"** there leads from the bills you paid to what you spent, and the payments below add up to the same figure, to the paisa. Nothing is estimated.
- **Behind the bars** are short zigzags and our own icons in pale orange. They fade out behind text, and no line there is long enough to look like a chart of its own.
- **The year is there where it is not clear:** below the first bar on the screen and the first one of a new year, above the payments of another year, and below their dates in a group.
- The list can be narrowed by time, given or taken, friend, and paid or unpaid, all at once.
- "Friends" is the balance now, whatever month is picked. Debts in both directions are combined into one figure for each person. Tapping a person lists every payment between you.
- **Money given is no debt.** What is left of it says "not used" under Given and Taken, and "you have ₹217" or "has your ₹217" at the friend. It is not in "You owe".
- Home rounds to whole rupees. The friend and payment screens show the exact amount.
- "Add payment" offers a photo, a screenshot or typing the amount, each with an icon. It shrinks to a plus sign while the list scrolls down.
- Swiping an unpaid payment to the left says that everything still open between the user and their friends in it is paid. Pulling the list down reloads it.
- **After an update,** a small window on Home says once what is new and what is fixed. Each pull request brings its own note in `apps/mobile/src/whats-new`, and GitHub refuses one without. It is a file and not the text of the pull request, because that can still be edited after the merge, and nobody would look at it again before it is on every phone. The phone remembers which notes it has shown. Tapping a line brings up a page from the bottom with the details, which can be pulled down again. It waits until nothing else is going on: no screenshot, question or payment being filled in. Whoever skipped an update hears of both, and someone who has just signed up of none. "What's new" in Settings has all of it.
- **Last month, to share.** In the first 7 days of a month, a card at the top has the month before: what you spent, how many splits you had, and the biggest one by your own part (`recapOf` in `packages/core`, `components/last-month.tsx`). The sums are those of Home. Money given and loans are not in them.
  - It opens from the bottom, looks as the picture will, and one tap hands that to the phone's own share menu. There is no other way to Instagram without native code.
  - **Amounts are shown, and a switch takes all of them off** (the owner's choice). The number of splits is the headline then.
  - **Nothing on it was typed by anyone,** because pictures get forwarded, and a title such as "Payment to Rahul" is a name. So the biggest one says only what kind it was, and nothing if that is not known.
  - With fewer than 3 splits there is no card (also the owner's choice). It goes away once it is opened or closed, which the phone remembers for each account.
- **For someone new,** without a payment yet, Home has no empty figures or filters. It says what to do first: pick a screenshot, type an amount, or add a friend or a group.

### Look

- Paper white with orange, and light only in this version, whatever the phone is set to.
- **One set of parts, all our own,** in `apps/mobile/src/components`: buttons, cards, rows, switches, menus, the date and time picker, questions, the title bar, the loading coin and pull to refresh. No system-made controls and no `@expo/ui`. Only what an app cannot replace stays the phone's: the keyboard, the camera, the photo and contact pickers, the share sheet and permission questions.
- **Fonts:** Bricolage Grotesque for headings and figures from 20 points up, Figtree for everything smaller. Both have the ₹ sign and figures of equal width. They are built into the app, so a change needs a new build.
- **Glass on Android** is our own module, `apps/mobile/modules/glass`. From Android 13 a pane draws the page behind it again, blurred, and bends it at the rim. The colour is even in the middle, for text, and thins out at the rim. `GlassBackdrop` marks the page, and a pane has to be beside it, never inside it. Older phones get a see-through sheet.
- **Glass on iOS** is Apple's own Liquid Glass from iOS 26, under the same parts, and a see-through sheet before that.
- Glass is for what floats: bars, "Add payment", menus, questions and the banner. Pages are cards of warm white on paper, with warm light across it at the angle of the slash.
- Home's bar has the logo on the left, and "?", the bell and the user's initial on the right. Every other screen has a round back button, its title in the middle, and "?" on the right. The page fades out under the clock.
- **Scrolling stays smooth** because a list leaves out what is off screen: each pane of glass draws the whole page once more, so everything on it costs several times. A finger that starts to scroll keeps scrolling, however slanted: a payment moves aside only when the finger goes sideways first (`components/aside.tsx`), and nothing on a page gives way under a finger until it has rested for a tenth of a second.
- **Settings** starts with you: picture, name, username and UPI ID on orange. Changing them has a page of its own, because that is the only part that needs "Save". Everything else counts at once. At the bottom is the version, with the day of the update that is running, so that someone can tell whether they have the newest one.
- **A page about one sum** (a friend, a payment, a loan, paying back, how it adds up) has that sum at the top on a panel, with the friend or a picture of what it was for (`components/sum-cover.tsx`). The panel is dark when you owe the sum or have money of the other, and orange when it comes to you, when it is only what a bill cost, and while a loan is only asked for. That is the same as for the amounts and friends on Home. The words say it too. A question that waits for an answer comes next, and only then what else can be done there.
- **A picture in front of a row** says what a payment was for, and a white line icon on orange says what a row does. Red is only for what takes something away. History has none, because its rows need the width for what was left after each step.
- **Who pays whom** is shown with both faces. Your own payments come first, with "Repay". Once a group has a plan, its list of people has no amounts any more, so it comes after the payments.
- **Notifications** have the same pictures as their switches in Settings, and money that someone asks for has the coin.
- **A page that is only a message** (nothing there yet, a link that no longer works, settle up first) has a picture of what it is about above the words. Only an error while loading has none. Signing in starts with the logo.
- **Every picture that leaves the app looks the same** (`components/picture-top.tsx`): the cut coin in the corner of an orange top, the sum in large white figures, and a bright sheet over its lower edge with a drawing in front of each row. That goes for last month, for what a friend owes, for the QR code to pay, and for the three pictures that chats show for a link to the website (`apps/web/share-images.html`).
- **The coin** that spins while something loads, and when a page is pulled down, is large enough to see its cut: 104 points on a page, and about 70 in a card or above a page that is pulled down.
- **Buttons** for joining a group, making one, adding a friend and borrowing each have a drawn icon on orange, like the kinds of payments.
- What opens above a screen is drawn inside the app's own window, not in a system dialog, so that its glass has the page behind it.
- Small vibrations (`expo-haptics`) answer a choice, something opening, a payment being saved or marked as paid, and a mistake. On Android they follow the phone's own touch feedback setting.
- The app opens on the gold coin. It is sliced in two, and the orange behind it parts along the same line to show the app, in about a second and a half. Phones set to reduce motion skip this.
- **When a new version is on its way,** the coin spins behind the opening instead, with "Updating SlashIt" under it. Then the app starts again with it (see Expo Update).
- **In winter** the logo has snow on it, in the app and on shared pictures, snow lies on the cards and at the bottom of each page, and it snows for half a minute whenever the app comes to the front. It starts in December and ends by itself after the last day of February, by the date in India, where the next season begins in March (`lib/cold.ts`). "Winter theme" in Settings turns all of it off on one phone, and is on until then. The drawings are in `apps/mobile/assets/logo`.
  - **The app icon goes along,** with the switch and with the date, on Android (`modules/app-icon`). The app has two launcher entries, one for each icon, and shows one. Both lead to the same activity, which keeps everything else that opens the app, so shared screenshots and links work with either. Their names stay for ever: a phone remembers by them which icon it shows.
  - **Android closes an app when its icon changes.** So it changes three seconds after someone has left from Home or Settings, where nothing can get lost (`lib/calm.ts`). It does not while a picker or the camera is open on top, while a split or a screenshot is still to be sent, or when they are back before that. Whoever does not open SlashIt keeps the icon they have.
  - **The normal icon** is what the phone shows for the app everywhere else, such as its settings and its share menu. An iPhone always has that one: it would show a dialog of its own at each change, and we have none of those.
  - **Why our own module:** Expo has nothing for this. The best known package, `expo-alternate-app-icons` 11.0.0, puts our links on each icon as well, so that one link has two ways into the app and the phone may ask which. It also has no place for the picture behind the coin.
  - **The snow on a card can be pushed.** It is a row of heights along the card's outline, round corners included (`lib/snow.ts`). A finger moves it along, it slides where it is too steep, and what goes over the end falls and breaks on the next card. What is missing comes back while it snows. It lies a little over the edge of the card, never over words or amounts, and a finger that goes up or down still scrolls.
  - **Buttons shake their snow off when they are pressed** (`components/snowy-press.tsx`). Theirs is only pictures, because there are many buttons and nobody pushes snow along on one. What the button does never waits for the shaking. Buttons for what can't be undone have no snow: they are no toy.
  - **It must not slow anything down.** Until a finger touches it, the snow on a card is a picture, drawn from the same places (`scripts/draw-snow.ts`). The way of everything that falls is worked out once, when it starts, and the phone plays it with the native driver of React Native. Snow under a finger is worked out step by step (`lib/pile.ts`) and only its heights go to the phone, the same way. Reanimated would put the whole page together again for each frame on Android: with it, more than half of the frames while scrolling were late.
  - Phones with little memory get fewer flakes, and where the screen still can't keep up, only the snow on the cards stays (`components/snowfall.tsx`). Phones set to reduce motion have that from the start.

### Notifications

| When a friend | You hear |
|---|---|
| sends you a friend request, or accepts yours | who, with their username |
| adds you to a split, or changes your share | who, what for and how much, with **"Is this right?"** |
| adds a payment to your group without you | who, what for and how much |
| says that your share is not right | who, and which payment |
| takes you out, or deletes the payment | what your share was |
| deletes their account while something is open, keeps it after all, or is gone | until when to settle up, and then what ends and what stays. It opens what is between you two |
| says that a share between you is paid | who and how much, with **"Is this right?"**, once for everything they marked together |
| confirms that, says it is not paid yet, or takes it back | who, and how much |
| asks to take someone out of your group, who has not settled up | whom, and the group's page has the answers |
| asks the others to take you out | which group, and that you can settle up to stay |
| joins a group you made, or one where you paid for something before | who, and which group |
| asks to borrow money, or asks for more time | how much and until when, with **Accept** and **Reject** |
| answers that, sends the money, can't send it, or does not answer | which of these, and until when it is |
| splits earlier payments again, because someone joined later | one notice for all of it: your share now, and what it was |

- The bell on Home counts what is new and opens the list, which keeps the last 50. While the app is open, a new one also slides in at the top as a banner. Friend requests and questions stay at the top of the list until they are answered.
- With the app closed, it comes as a notification from the phone. Tapping it opens that payment, or the group, and so does answering its question. Its title alone says who and how much ("Asha says you owe ₹320 for Dinner"), because a folded notification has no room for more beside the buttons.
- **Accept and Reject**, and **Yes and No** for a question, are on the phone's notification, on the banner and in the list. Android shows the buttons of a notification only once it is unfolded, and no app can unfold it, so our own part (`modules/notices`) draws them on the folded one too (the owner's rule: unfolded when it arrives). When several SlashIt notifications wait, Android stacks them, and the stack has to be opened first.
- **Every notification vibrates and plays the phone's notification sound**, also when the app is open and shows its banner. The vibration is our own: two taps on the coin and one long cut. The phone's silent and vibrate modes decide as for any app. Android keeps a channel the way it was first made, so another sound or vibration needs new channel names (`channelId`).
- **Permissions:** the first time the app opens, before signing in, one screen names what it needs and why: notifications, the camera and contacts. One tap on "Continue" brings up the phone's own questions, one after the other. Each is asked for there only once, and any answer leads on. What opened the app, such as a shared screenshot or an invite, is handled after that. Later, the camera and contacts are asked for again when they are used, and notifications through "Turn on notifications", in the list or in Settings. Sharing or picking a picture needs no permission.
- Settings also has a switch for friend requests, one for splits and one for payments marked as paid. They only stop the phone's notifications. The list always has everything.
- You never hear about what you did yourself, or about a change that leaves your own share the same.
- Text uses the name you gave that friend, and never holds a phone number or a UPI reference.
- **Up to date by itself:** a notification from the phone loads the list at once, and the page that is open loads again with it, so amounts and answers change while someone looks at them. A phone that hears about everything this way does not ask on a timer, which keeps the database asleep more (see its free plan). Only while the list is open it looks once a minute, in case one got lost. A phone without notifications, or with one kind switched off, looks every 15 seconds, and every 10 while the list is open. After a change of one's own to a payment, the list loads again too. Only what was on screen is marked as seen, and an older answer from the server never replaces a newer one.
- **Old ones go:** a newer notice about the same share takes the place of the older one, in the list and on the phone, because what the older one said is not true any more. On the phone this works while the app is closed: both carry the same `tag`, made from the shares they are about, and Android shows one notification for each. An older notice stays only for what it still asks: one about several payments keeps those that did not change, with its old total, and stays on the phone too. A deleted payment takes every notice about it away. What was answered on another page, or is gone without a newer one, leaves the phone's list the next time the app loads.
- **Sending:** the server writes the notice together with the change, and sends it after that is saved, so a failed notification never fails the change. When Firebase is busy or out of reach, it is tried again after 1, 4 and 15 seconds, and after that with the next request of anyone, for up to an hour. Two requests at once never both send it, and nobody gets it again because another of their phones missed it. Signing out on a phone stops notifications there. If a session is ended from outside, in Clerk, that phone still gets them until someone signs in or out on it.
- **Firebase:** connected on 2026-12-30, with an Android app named `com.slashit.app`. Its `google-services.json` is in `apps/mobile` and needs a new build when it changes. The key of its service account is in `apps/server`, and `FIREBASE_KEY_FILE` holds the path. Neither goes into the repository. A copy of the project without these files still works, but new ones then show only while the app is open. On iOS, notifications with the app closed need Apple's service, which is not set up.

### Reminders to pay back

- Whoever owes money gets "A gentle reminder" on their own phone, one for each friend: "You have ₹350 left to repay Asha. Tap to check the balance." The person who paid does nothing. A tap opens the friend's page.
- **When:** 3 days after the oldest split that is still open, then once a week, and only from 9 in the morning until 9 at night. Android may be up to an hour late, so none is set for after 8. An old debt does not come up while the app is being opened, but an hour later at the earliest.
- **What counts:** only what is left after cuts on bills that I owe. Shares that are paid, claimed or disputed are left out, and so is money given.
- **How:** the phone works it out from the payments that Home loads anyway, and `expo-notifications` keeps the next four weeks for each friend. They come while the app is closed and without the internet, on Android and on iPhone, and no job runs on the server for them. An iPhone keeps 64 at most, so the soonest 60 are set. (The first version had a worker in Kotlin. That made it Android only, and it would have needed a new APK.)
- **What it knows** is from the last time the app was open. After a change in the app, the old ones are taken away before the new amount is loaded. A change on another phone counts the next time the app is opened. Each phone keeps its own times.
- **A loan has a day of its own,** so it is left out of these. Whoever borrowed is reminded the day before, on the day, and once a week after it, until it is marked as paid. Whoever lent does nothing.
- "When I owe money" in Settings turns them off on this phone, and a friend's page turns off theirs. Signing out takes them away.
- For an incoming split, `GET /activity` also says when it was saved and whether I said it is wrong. An older server leaves that out, and then nothing is set.

### Few words, few taps

SlashIt is made for people who do not read screens. So whatever the app can do or know by itself, it does:

- A code from an email or an invite is sent as soon as it is complete. A free username is filled in already.
- One tap asks for all permissions, one after another.
- People who are on SlashIt are told by it, so after a split there is nothing to send them. "Send" opens only when someone is left without it.
- A wrong or outdated link leads Home, not to an error page. One that is opened before signing in is kept, and its page comes right after.
- Without internet, a page loads by itself as soon as there is a connection again, and a quick split is saved then.
- **"?" explains the words,** at the top of every page once someone is set up (`components/words.tsx`). It brings up a page from the bottom with the words on that page first and all others below, each in a sentence or two, and an example where there is a sum to follow. The app keeps its words short because of it, but nobody should need it to get on. The words are in `lib/words.ts`, and a new one that is about money belongs there too. About loans it says only what the loan itself says (see "Borrowing").
- What stays, however short: what others can see, what is saved, and a question before anything is deleted or paid.

### Both sides agree

**A new split** (the owner's rule: everyone in it is asked if it is real).

- Everyone with a share is asked "Is this right?" when the payment is added, when their share changes, and when earlier payments are split again. The others in the group are told about the payment, so that someone who was forgotten can say so.
- A yes is only seen on the payment. A no is told to the payer at once, and shows in red with "Change it". When they save it again, the friend is asked once more.
- The share counts all the time, also after a no, because only the payer can change a payment. Payments from before 2026-12-30 count as agreed.

**Marking as paid** (the owner's rule: it is not paid until the other one says so).

- Tapping a share on the payment screen, "Mark all as paid" on the friend screen, a swipe on Home and "Yes, paid" after repaying all say that something is paid. Either person can do it. The other one is asked, and until they say yes it stays unpaid and shows "Waiting for" them. It is not offered for "Repay" meanwhile, so that nobody pays twice.
- **No answer:** the question comes back as new after 3 days and after 6, and then once a week. What happens in the end depends on who marked it:
  - **Whoever gets the money:** no answer for 7 days counts as yes. They can only lose by saying that it is there. So someone who was paid in cash can close it, and an open amount does not stop unfriending or a new username for ever. The question says from the start when that is, both are told when it happens, and either can still say that it is not paid.
  - **Whoever owes it:** it waits for a yes, however long that takes. Nobody gets rid of a debt because the other one did not look.
  - When several payments are marked together, what counts is who gets money in the end.
  - Nothing runs by itself on the server. It looks for such questions at most every 10 minutes, when anyone uses the app (`apps/server/src/silence.ts`). A question about a new split has no limit, because the share counts anyway.
- Marking it from the other side too is a yes. A no opens it again and tells the one who marked it. Whoever marked it can take it back by tapping it again.
- After a yes, making it unpaid again takes one more question. The other one hears about it.
- A friend who is only a name cannot be asked, so there it is paid at once.
- **Older apps:** the app says in each request that it knows about confirming (`x-slashit-confirms`). What a version without it marks as paid is paid at once, as it was before, and its phone is told things without being asked. All of this is in `apps/server/src/shares.ts`.

### Friend

- **Three cards at the top** say how it stands: what they spent for you, what they owe you, and what is adjusted between the two. They always have the same size. Their amounts share one text size, small enough for the longest, and are in whole rupees from ₹1 lakh on. What is left is the large amount below them. It counts what is not paid yet. Once all is paid, it shows what each of you ever spent for the other.
- When all that is left is money that one gave the other, it says "Your money with Asha" or "Asha's money with you", not that someone owes it. "Give back" is then a small button instead of "Repay".
- "Send on WhatsApp" shows when they owe you. It covers the full balance (see Send). When you owe them, there is "Repay" instead.
- Tapping a payment opens it.
- **"How it adds up"** is there when both of you owe the other something. The open payments then have a plus or a minus, each one names its group, and says "adjusted" or how much of it is left.
- **History** is like the passbook of a bank: every step between the two of you, newest first, with who did it, what it added or took away, and what was left after it. Both see the same steps, each from their own side.
  - It has a payment being added, changed or deleted, someone being taken out of it, and everything about paid, not paid, confirmed and wrong. A step that changes nothing yet, such as "said it's paid", says "No change".
  - The server compares the shares before and after each change and writes down the difference (`logged` in `apps/server/src/history.ts`), whichever version of the app asked for it. Everything that changes a share has to go through it.
  - What was left is counted back from the balance of now, so the newest line always agrees with every other screen.
  - A deleted payment stays in the history with its name and amount. What happened before 2026-12-30 is there as far as it was still known: when a payment was added, and when it was paid.

### When two people owe each other

Someone gives you ₹1,000 for a party. You pay for it in the group, and their share of that is ₹783. Nobody should pay anyone ₹1,000 or ₹783: their money went into their share, and ₹217 of it is left.

- **The smaller side is adjusted.** It goes off both sides, wherever it comes from: a group, another group, or a payment without one. What is left between the two does not change, only where it shows. So nobody is asked to confirm it, and nothing about it is stored.
- **The order:** first everything in one group is taken together, then groups are cleared before what was split outside of them, and the oldest payment goes first. **Money given comes last on both sides,** wherever the bills are, so it is used up only by what bills leave open. Otherwise a bill could stay unpaid while money for it counts as used. Both people get the same answer, also when one of them has left the group.
- **"How it adds up"** explains it with the real amounts: what each of you owes the other, what is adjusted, what is left, and where it is left. It opens from the group, the friend, the payment, and wherever a share that is adjusted would otherwise be asked for in full.
- **A single adjusted share is not asked for.** Its payment, the page after saving a split and a link for only that share lead to "How it adds up" instead, and from there to the friend, where "Repay" and "Send on WhatsApp" cover everything between the two. Marking such a share as paid still works, after a question. Home counts only what is left as unpaid, and swiping such a payment opens it instead of marking it.
- **Money that was given and spent together** needs no loan and no write-off: split what it was spent on, and it is used up by their share. If the rest was spent too, "Mark all as paid" on the friend's page closes it, once the other one confirms. See "Money given" below.
- The people in a group see only what is between them and someone else, never what two others owe each other elsewhere.
- The sum is `cutShares` in `packages/core/src/cut.ts`, and `apps/server/src/cut.ts` gives it the shares. Every page takes its amounts from there.

### Money given

A friend gives you ₹1,000 before a party. That is no bill, so it must not look like one.

- **Whoever gave it adds it.** With one friend ticked, and no group, "Split a bill" and "Gave money" stand above the button, on New payment, after sharing a screenshot, and on Split. With "Gave money" all of it goes to that friend, and the button says "Save ₹1,000".
- **It is nobody's spending.** It is left out of what either of the two spent on Home. What counts there is each one's share of the bills that it is used for.
- **The balance is that of any other share,** so it is adjusted, confirmed, marked as paid and kept in the history in the same way. Its payment says "Not used yet", "Not all used yet" or "All used up".
- **The words are different:** the friend hears "Asha says they gave you ₹1,000", not that they owe it, and saving it does not lead to a WhatsApp message. It is also "cleared" and not "paid" in questions, notices and lists, unless it is closed together with a bill.
- **"Clear it"** on its payment is for money that was spent on things that are not in SlashIt, or handed back. It asks first, because a bill that is added and split uses the money up by itself, and clearing it as well would charge the friend twice. The other one confirms it, as with any payment. Swiping it on Home opens its payment, so the question is not skipped. Once a part is used, "See how it was used" stands there instead, and "Mark all as paid" on the friend's page closes the rest.
- **It can be said later too.** The payment has a switch, "Money given, not a bill", for the one who gave it and the one who got it. No balance changes with it, so nobody is asked. It is there only for a payment that is all for one friend and in no group (`canBeGiven` in `packages/core`).
- **A payment that went to a friend is asked about.** Its screenshot names who got it. When that is a friend in the split, the app asks before it saves: "₹1,500 went to Meera. Did Meera pay a bill with it? Or did you just give them the money?" As a bill, everyone would owe a part of it, and whatever Meera then pays for with it would be charged a second time.
  - The names are compared without titles, middle names and look-alike letters (`sentTo` in `packages/core`). Two friends who both fit, or only a surname in common, count as nobody. It only ever asks, because a shop can have the name of a friend.
  - A split that is saved before its picture is read asks in the banner at the top, and waits for the answer.
  - A bill that is saved already has the switch on its payment, for its payer, as long as nobody has paid or marked a share. It then belongs to that friend alone, and the others owe nothing for it. The friend who got it reads why they are asked whether their share is right.
- An app from before this does not send it, so the server then keeps what it knows, and makes a bill of it only if the payment is split.

### Borrowing

A friend asks for money until a day. SlashIt asks the other one, leads to paying, and reminds the one who borrowed, so that nobody has to ask for their money back. It holds no money, and there is no interest and no fee.

1. **"Borrow"** first among the friends on Home, which asks from whom if there is more than one, or **"Borrow money"** on a friend's page: how much, until when ("In a week", "On the 1st" or a day), and what for, which can be skipped. It is there only when both are on SlashIt and have each other as a friend.
2. **The friend is asked** with Accept and Reject. Nothing counts yet.
3. **A yes leads on to sending it**, with the amount and the UPI ID ready, as with Repay. The borrower's UPI ID is only shown after the yes.
4. **Once it is sent,** there is a payment that is all for the borrower, with the day it comes back. The borrower is asked "Is this right?". It is in "You owe" and in the history, and in nobody's spending.
5. **It is paid back** like anything else: "Repay", or the screenshot of it. Only whoever lent it can confirm.

- **"Adjust with bills"** is on from the start. Then a loan is like any other debt: of ₹1,500, ₹1,100 are left once the borrower pays a dinner where the friend's part is ₹400. With it off, no bill changes the loan. It is then left out of every sum between the two and paid on its own, and the friend's page shows it in a card of its own. Its steps in the history say "Not adjusted", so that the newest line still agrees with the friend's page. Both see the same amounts. The borrower chooses when asking, the lender sees it before the yes, and it stays as it was agreed.
- **It stays between friends.** Both have to have added each other. What comes back is exactly what was sent, also when it is late or got more time. SlashIt takes no fee, holds no money, matches nobody, and does not offer loans anywhere, also not on the website. These limits are on purpose: in India, [an online service that arranges loans between people](https://rbi.org.in/scripts/NotificationUser.aspx?Id=12934) needs a registration with the Reserve Bank. Get legal advice before changing one of them, or before advertising this.
- **Nothing waits for good.** A request without an answer ends after 3 days, and the borrower hears it. The lender is asked once, after a day, whether it was sent, and 3 days after the yes it ends as not sent. If the money was sent all the same, the lender can still say so later, because then it has moved. None of this holds up anything else between the two.
- **"More time"** asks for a later day. Until there is a yes, the old day stays, also when nobody answers. That notification starts with the day, because a folded one cuts off the end, and a yes on it is all that it takes. For a new request the day is in the line below the title, and again on the page that sends the money.
- **Nobody is pestered.** There is one open request for each friend at a time, a day's wait after a no or no answer, and at most 3 requests a day to one friend and 10 in all.
- **A request is answered once.** Two taps, two phones or a lost connection make one loan, because the payment has the ID of the request.
- **What was agreed stays.** Amount, person and group of a loan can't be changed. Whoever lent it can delete it, which lets it go.
- **A screenshot is never guessed at.** It pays the loan alone, everything else, or all of it, whichever fits the amount. If a bill and a loan are equally large, SlashIt does not offer to mark either.
- **An older app** shows a loan as a payment for one friend, with the right balance. It can't ask for one, and answers a request with Yes and No.

The requests are in `apps/server/src/loans.ts`. What ends by time is worked out with the other due work (`whatIsDue`), not by a job.

### Payment

Shows the payment and everyone's share. Only the payer can edit or delete it. Whether it was money given can be said by both (see above).

- The payer also sees the screenshot, and can make it larger, delete it or add one. It leaves the app 30 days after everything in the payment is paid (`imageEnded` in `packages/core`), and comes back if something is open again. Until then none can be added, so that an older app does not replace the one that is kept. Nobody else in the split sees it or learns that there is one.
- Editing goes back through Review and Split, without the screenshot, which stays with the payment. If a share that was marked as paid changes, the app warns first and then marks it unpaid.
- Messages already sent cannot be changed. After an edit, the app offers to send a new one.
- Deleting asks for confirmation and removes the payment and its shares.

### Monthly splits

The payer switches on “Repeat every month” on a bill. On the same day each month, only the payer is asked whether they paid it again. For a day missing from a shorter month, use its last day, then return to the original day. Dates follow Indian time, and the question comes at 9 in the morning. When nobody used SlashIt during the day, it is in the list at once and the phone rings the next morning, never at night. Turning on an old payment starts with the next date in the future.

- **Yes** saves a regular payment through `createPayment`. The latest confirmed bill supplies the people and amounts. If the payer changes the total, they see the shares before saving. Friends then hear about the new bill and can disagree. Answers, repayments, screenshots and transaction references stay with the old bill.
- **This month's bill may be there already**, because the payer shared its screenshot or typed it in. So a Yes first looks for a bill of theirs with the same amount or the same name, up to 15 days before or after the day, and asks whether it is the same one. If it is, it only counts for the month and nothing is added. The same goes the other way round: a screenshot that comes after the Yes is compared with that bill. There the same amount is enough, or the same purpose at another price, because one tap costs less than a friend who owes it twice.
- **The question waits** on Home and under "Waiting for you" in the notifications until it is answered, like any other. Its button opens the bill, where the amount and the people are.
- **No** skips that month. With no answer the question comes back after 3 and 6 days, then disappears after 30 days. The payer can still add the bill by hand.
- **Stop** removes the schedule and open questions. Bills already saved stay. Changing the group of the latest bill or making it money given also ends the repeat. When the latest bill is deleted, maybe because Yes was a mistake, the next ones are made from the one before it. That month is not asked about again. Deleting the only one ends the repeat.
- **When someone leaves**, no amount moves to anyone else automatically. The payer sees who left, opens Split with the remaining friends selected and checks the shares before saving. This also applies to former friends, but not to a friend in the bill who was never in the group. If the payer leaves or the group is deleted, the repeat ends and the payer hears about it.
- **When nobody opens the app**, the next due check in `whatIsDue` asks separately for each missed month. Each question gets its full 30 days from then. Until the payer saves, there is no payment or share that could change balances or keep anyone in a group.
- **Two phones** share one record per repeat and calendar month. A transaction locks the schedule, saves the payment and records the answer together. A retry returns the saved bill. An older month answered later cannot replace a newer month's split.

### New payment

For a payment without a picture, everything is on one page, in the order people think of it:

1. **How much did you pay?** The keyboard is open already.
2. **What was it for?** (see above). The day is today, and one tap changes it.
3. **Who was with you?** The last five friends first, or a group. In a group everyone is ticked, and whoever was not there can be left out.

- The button always works, and says what is missing: "Enter the amount", "Choose friends", then "Split ₹300". What each one pays stands above it: "₹300 each, with you".
- **Tapping that opens "Who pays what?"**: equally with me, equally without me, or different amounts, which leads to Split with everything filled in. With one friend alone it also has "Gave Ravi money", for what was no bill (see "Money given"). It is beside the button because at the top of a page nobody noticed it.
- A shared screenshot asks both questions with the same parts (`note-field.tsx` and `who.tsx` in `apps/mobile/src/components`).

### Repayment from a shared screenshot

<img src="images/repayment-prompt.png" width="250" alt="SlashIt asks whether you paid Meera Test back ₹280, says that it saves the screenshot, and offers Mark as paid or Split instead.">

- Before a quick split can be saved, the phone checks the finished reading. It needs an exact amount in paise, a successful payment or money received, a clear name on the correct side and a twelve-digit UPI reference. A guess, a partial payment or a rounded amount stays in the usual split flow. Meanwhile people can already say who was with them, and that stays when it is split after all.
- The app sends the reference and the other person's UPI ID when shown to check the signed-in person's balances. If an ID is present it must match. The phone compares the name ignoring case and extra spaces. Two matching names are ambiguous even if only one balance fits. The whole balance after cuts must match the direction and amount. A pending claim, disputed share or friend without an account rules it out.
- One question asks “Paid Asha back ₹320?” or “Received ₹320 from Asha?” The person can choose to split instead. Marking it paid checks the shares and balance again and uses the usual confirmation, notices and history. It never saves a new payment.
- The screenshot is kept to learn from, like that of a split (the owner's rule, 2026-12-31), and the question says so. It is sent after the repayment is saved. If it does not get through, the app tries again each time it is opened, without a word about it. When "Split instead" or the close button is tapped, nothing of the repayment is kept.
- The server keeps the reference for the account that used it, even when the claim is later undone. That account cannot reuse it for a claim or a split. It is never shared with a friend.

### Review payment

```
              Amount
              ₹960
 [screenshot]  From Google Pay
 What was it for?   Dinner
 ----------------------------------
 Paid to         Pizza Hut
 Date            28 Dec 2026, 9:14 pm
 UPI reference   4512 xxxx xxxx
 [           Continue            ]
```

- The title is "Check payment" for a screenshot, "New payment" when typing it in, and "Edit payment" for a saved one.
- Continue is always there to press. If the amount or the UPI reference is not right, it goes to that box and says what is missing.
- Every field can be edited. The payment is saved only when the split is finished, so leaving halfway saves nothing.
- A field the app is unsure about is left empty and highlighted. An empty field is better than a wrong one.
- If the amount, payee or date is missing, those fields come first, with a line saying what was not found. The payee and date can be skipped with one tap, and a skipped date becomes today. The amount cannot be skipped, because there is nothing to split without it. A missing UPI reference is not asked for, because some receipts never show one.
- Paytm leaves the year out of new payments. The app fills it in only when that puts the date within the last month.
- Payment screens carry adverts such as "up to ₹25,000". Offers are skipped, and a larger figure below the payment leaves the amount empty.
- If the payment is, or may be, saved already, the app says so and offers to open that one (see "Never saved twice").
- If the screenshot shows a failed, pending or received payment, the app says so before continuing.
- If nothing can be read, the same screen asks for everything, and only the amount is needed.

### Split

- Pick one of your groups to bring in everyone in it, or people used before, or add someone new by name, and by email or number.
- Email and phone number are optional. Someone without them can be in a split and in the group message. Their email can be added later, which also matches them to their account.
- Two entries with the same email, number or account are the same person. Entries without any of them are kept separate.
- **Who pays what** is one list: you and each friend, with a tick, a picture and an amount. Tapping a name takes someone out, and you are in it like anyone else.
- "Equally" and "Different amounts" are right above the names. Tapping an amount starts to type it, without choosing that first.
- **The bar** shows the bill cut between people: grey for the payer, and a shade of orange for each friend, light and dark in turns. The same shade is around their picture or in front of their name. On a payment, a tick in a part says that it is paid back (`components/split-bar.tsx`). Below it stands what is left to pay back, without what is adjusted. What someone only says is paid is still left. On a friend's bill it is only about your own share, because what the others adjust is between them and your friend.
- The payer is included by default and can be taken out.
- **Equal:** the amount is divided in paise. Leftover paise go to the payer, or to the first person if the payer is not included.
- **Custom:** type each friend's amount. The payer takes what is left. Without the payer, the amounts must add up to the total. What is missing stands above "Save split", also with the keyboard open, and Save stays disabled until it is settled.

### Send

- **One by one** sends a friend their own share. **To a group** sends everyone's share at once.
- Each time it is **a picture and one link**. The picture has the payer's name, the total, and each payment with its date, its amount and a drawing of what it was for. The one for a group has each friend with their first letter, never with their photo. Pictures get forwarded, so there is no phone number, UPI ID or UPI reference in it. Below it is one sentence with the link.
- **Which WhatsApp:** with more than one on the phone, such as WhatsApp and WhatsApp Business, the app shows them and asks. A cloned app belongs to another user of the phone, which an app cannot see, so the phone itself asks for the original or the clone. Without any WhatsApp, the phone's own share menu opens. An iPhone shows its share sheet.
- The app shows "Opened in WhatsApp", never "Sent", because it cannot know whether the user pressed Send.

```
[picture: You owe Asha ₹300, with Dinner ₹240 and Cab ₹60]
You owe Asha ₹300. Repay on SlashIt: https://<our address>/p/k7rm4qxt9v
```

### Repay

- **The link** opens a page in SlashIt with what someone owes, each payment behind it, and "Repay ₹300". It is a web address because WhatsApp does not make `slashit://` links tappable. On Android the app opens at once, without the browser (see below). Otherwise a web page opens it, and that page says nothing about who owes what.
- **Who sees it:** anyone who is signed in and has the link, also someone who is not on the sender's list yet. They see the payments that were in it when it was sent, as they are now, and the sender's name and UPI ID. The code has 10 letters and digits without look-alikes. That is about 590 million million codes, and trying one needs an account. The same payments always give the same link.
- **Someone without SlashIt** has to get the app to see and repay it. That is on purpose (the owner's decision): it is how new people join. So the message and the web page show no UPI ID. The page still needs a download button, as soon as there is an app to share.
- **A link for a group** opens on your own share, or asks "Who are you?" if you are not matched to anyone in it.
- **Repay** shows the phone's UPI apps. What is handed to the one that is picked is a **QR code** with the UPI ID, the amount and a note of what it is for. It looks like SlashIt: the orange top with the name and the amount, orange corners and the coin in the middle. The corners are the deep orange, because the bright one is not read in dim light. The button is wherever you owe: Home has a "You owe" card with one for each friend, a payment there can be swiped to repay it, and a group shows it beside whoever you owe. These lead to the friend page or the payment page, which have the button that opens the UPI apps. It is never hidden for want of a UPI ID, but says so when tapped.
  - **Google Pay** takes the QR code as a shared picture and goes to the payment. This is from another payment service's documentation, and not yet seen on a phone of ours.
  - **Every other app** finds it in the gallery: SlashIt saves it there, shows that very picture with what to tap, and opens the app. The name and the amount are large in the middle of it, so it is known in a gallery. There is only ever one: the next one takes its place, and it is deleted after "Yes, paid" and when SlashIt starts next. PhonePe and Paytm open right at their scanner, through the links behind their own "Scan" shortcuts; slice has no such link that works, and opens at its home screen. They cannot take the picture directly: Paytm and PNB accept only text and contacts from other apps, slice and IDFC no pictures. The owner made two ₹1 payments this way on 2026-12-30, one in slice with a plain QR code and one with the SlashIt design, and the second was then marked as paid. Only the last QR code is kept, in `Pictures/SlashIt`. Android versions before 10 cannot do this without a permission, so there it is done by typing.
  - **Over ₹2,000** UPI takes no QR code from a picture for a person. SlashIt copies the UPI ID, opens the app, and says which amount to type.
  - **On an iPhone** the QR code goes to the share sheet. Not tried yet.
- **Coming back** from there, the app asks "Did it go through?", and marks it as paid only on a yes. A UPI app does not tell another app this for certain. Whoever is owed hears about it and can undo it. The app that worked is opened straight away next time, with "Other app" to change it.
- **Someone else's share** cannot be marked through a link once that person is on SlashIt themselves.
- **Never a payment link.** A link that opens a UPI app with everything filled in looks best, and is what this did first. On 2026-12-30 every app refused it at the last step: slice said "only for merchants", PhonePe "declined for security reasons". NPCI bans links that pay a person (circular OC 76A of 2024, and again section 7 of the consolidated circular of 18 September 2026). SlashIt does not pose as a shop to get around that.
- **IDFC FIRST Bank** does not work on a phone with developer options switched on, which has nothing to do with SlashIt.
- **"Copy UPI ID"** is at the end of the list of apps.

The last line appears only when an invite link is set for the build.

## v1 parts

Each part has one job and can be tested by itself.

| Part | Job | Depends on |
|---|---|---|
| Share intake | Receive an image from the share menu or the in-app picker and pass on one local file | `expo-sharing`, `expo-image-picker` |
| Text reader | Image in, lines of text with positions out | Small local Expo module: Apple Vision on iOS, Google ML Kit on Android |
| Payment parser | Lines in; amount, payee, date, UPI reference, status and source app out, each found or empty | Nothing (plain TypeScript) |
| Split maths | Total and people in, exact shares in paise out | Nothing (plain TypeScript) |
| Message builder | Split in, message text and `wa.me` link out | Nothing (plain TypeScript) |
| Server: accounts | Who a token belongs to, and profiles | Clerk, Postgres through Drizzle |
| Server: splits | People, payments, shares and balances, each limited to what the signed-in user may see | Postgres through Drizzle |
| Server: pictures | Draws each picture again, keeps it in a private bucket, and hands out short-lived links | Neon storage, `sharp` |
| Server: groups | Groups, codes, joining, and the page behind an invite link | Postgres through Drizzle |
| Server: loans | Requests to borrow or for more time, and what becomes of them | Postgres through Drizzle |
| Server: notices | Who hears about which change, the list, and sending to phones | Postgres through Drizzle, Firebase Cloud Messaging |
| Glass | Shows the page behind a pane, blurred and bent at the rim | Small local Expo module (Android) |
| Screens | Sign in, home, friend, group, join, payment, review, split, send, notifications, settings | Our own parts, Expo Router, `expo-notifications` |

The text reader is a local module because the existing community packages have not been confirmed to work with SDK 58.

## v1 data

| Table | Fields |
|---|---|
| users | id, clerk_id (unique), email (unique), phone (optional, not checked), name, username (unique, small letters), username_at, upi_id, photo (optional), notify_splits, notify_paid, notify_friends, deletes_at (asked to delete it, and it goes then at the latest), deleted_at (gone, and everything else in the row is empty), return_mark (only while a deleted account owes something) |
| people | id, owner_id, name, phone, phone_typed (by the owner of the list, and not taken over from the account), email and account_id (each optional, and unique for each owner), removed_at (no friend any more, kept for old payments) |
| friend_requests | id, from_id, to_id, person_id (the friend on the asker's list), rejected_at, created_at. One for each pair and direction |
| groups | id, owner_id, name, code (unique) |
| group_members | group_id, user_id, joined_at |
| group_votes | id, group_id, user_id (who it is about), yes (the accounts that agreed), created_at. One for each person in a group, only while it is not decided |
| payments | id, payer_id, amount_paise, payee, note, paid_at, upi_ref (unique for each payer), source_app, group_id (optional), image (optional), given (money given to one friend, and not a bill), due_on and adjusts (a loan: the day it comes back, and whether bills make it smaller) |
| loan_requests | id (also that of the payment it becomes), from_id (who borrows), to_id (who lends), payment_id (only when it asks for more time), amount_paise, due_on, note, adjusts, state (asked, accepted, refused, withdrawn, unsent or done), changed_at, created_at. Ones that are over are deleted after 30 days |
| shares | id, payment_id, person_id, amount_paise, settled_at, settled_by, claimed_at, claimed_by and claim_ends (someone says it is paid, it is not confirmed, and when no answer counts as yes), agreed (whether the friend says it is right, empty until they do) |
| history | id, payment_id (stays after the payment is deleted), payer_id, person_id, actor_id (nobody when no answer counted as yes), kind, title, amount_paise, was_paise, change_paise, created_at. One for each step of each share |
| pay_links | code, owner_id, share_ids, created_at. What one link to repay shows |
| notices | id, user_id, kind, title, text, payment_id (optional), group_id (optional), request_id (optional), share_ids (what it asks about), vote_id (optional), loan_id (optional), created_at, seen_at, pushed_at |
| devices | token (the phone's address), user_id, session_id (at Clerk), asks (whether its app can ask questions) |

- The tables are written once, in `apps/server/src/schema.ts`. After changing them, `bun run migration --name <name>` in `apps/server` writes the next step into `drizzle/`. `bun run deploy` applies new steps before it changes the server on Neon, and a server on this computer applies them when it starts. A step that has been applied anywhere is never edited.
- **Neon** holds the database and two private buckets: `pfp` for profile pictures and `images` for payment screenshots. New steps are applied through the direct address of the database, and requests on Neon use the pooled one. On this computer the server uses only the database in Docker (`compose.yaml`), so that everyone develops on a real Postgres and in the same way. Without the storage settings it saves no pictures. It refuses a database that is not on this computer, so nothing that is still being tried out can touch real money. `bun run copy-data` moves an old local database from `.data` into an empty Postgres database.
- On the free plan, the database sleeps after 5 minutes without use, and the first request after that takes about a second.
- **Free plan, as of 2026-12-30:** 100 compute hours a month for the whole project, which at the smallest size is 400 hours awake, or about 13 a day. Development uses the database in Docker, so nearly all of them are for the real one. 5 GB sent out, 1 GB of data on each branch and 5 GB of files. When the hours or the 5 GB run out, everything stops until the next month or an upgrade. Each time someone uses the app costs that time plus 5 minutes, so what counts is how spread out over the day people use it. See what was used with `bunx neon@latest projects get <id> --output json`: `compute_time_seconds` divided by 3,600.
- Row level security is on for all tables with no rules, so nobody gets anything if the database is ever opened to phones or browsers. The server is the owner of the tables and is not held back by it.
- Money is stored as whole paise, never as decimals.
- Ids are UUIDs. The phone creates the payment id, so saving again after a lost connection does not create a second payment.
- Codes and session tokens are never stored on our server. On the phone, they are in its secure storage.
- `CLERK_SECRET_KEY` and Firebase's key are only on the server: in `apps/server` on this computer, and as secrets of the function on Neon, which cannot be read back. The app has the publishable key, which is public by design. The production key is in `apps/server/.env.production.local`, which only `bun run deploy` reads. `.env.local` has the test key. In the app it is the same: `.env.local` holds what the real app gets, and `.env.development.local` what SlashIt (Dev) gets. `bun run release` and `bun run update` stop if a test setting is in the real app.
- The payer's own share is not stored. It is the total minus the shares.
- **Pictures** go through our server, never straight from the phone to a bucket. The server draws each one again, which drops where and when it was taken, and makes it smaller: 512 pixels for a profile picture, 3200 for a screenshot. The tables hold only the name of the file.
- A profile picture is seen by friends once both have each other on their list, and by people who share a group or a payment with you. Someone who only typed in your email address does not see it. In the app, a screenshot is seen only by the payer. Whoever trains the reader sees them too. Both are shown through links that stop working after 15 minutes.
- The payment is saved first and its screenshot after that, so a screenshot that does not get through never holds up a split. After a quick split, the app tries again by itself, up to five times each time it is opened. After a split by hand, it says so, and the screenshot can be added on the payment.
- The app's own copy of a screenshot is deleted once it is saved or the payment is cancelled. Deleting a payment deletes its screenshot too.

## Where the server runs

- **On Neon Functions**, next to the database, since 2026-12-30. It is one function named `api` in `neon.ts`. It runs only while someone uses the app, so there is no computer to rent or to keep on.
- **`bun run deploy`** in the main folder builds the server, applies new steps to the tables, and puts it online. `bunx neon@latest functions get api` shows its address, and `bunx neon@latest logs query --source function --since 1h` what went wrong. A request that was refused is one line there, such as "Refused POST /invites/:x/join: 404 wrong_invite". It never has a name, a code or an ID.
- **Links that open the app:** Android opens `/p/…` (pay back) and `/j/…` (join a group) straight in the app, once the address confirms which apps belong to it at `/.well-known/assetlinks.json`. On our own address that is a file in `apps/web/public`; on the server's address it comes from `ANDROID_APPS`. Both name an app by its ID and the SHA-256 print of its signing key. The real server names only the real app. It must never name one with the key of development builds, because everyone has that key. If the address is not confirmed, the web page opens the app.
- **Our own address:** `slashit.saidev.codes` for now (the owner's choice, 2026-12-30), for the website and the links. It points to Vercel, which serves `apps/web`: the home page, and the pages that `/p/…` and `/j/…` open in a browser. These need nothing from the server, so the server on Neon has no part in this address, and the app talks to it directly. SlashIt (Dev) has its own links, which start with `/dev/`, because its payments and groups are in another database. `EXPO_PUBLIC_LINK_URL` holds the start of the links, and without it they use the server's long address, which has the same pages. It is built into the app, so a change needs a new build.
- Neon runs it with Node.js, because it has no Bun. All tools stay Bun, and the same code runs on this computer with Bun: `bun run server`.
- Neon starts more copies when many people use it, and stops them at any time. So nothing that has to last is kept in memory, and notifications are handed to Neon to finish after the answer.
- **Connections that die:** a phone keeps a connection for the next request. When it is quiet for some minutes, a router on the way may forget it and tells nobody. The phone then sends into nothing for up to a quarter of an hour, and every new try goes the same way, so the app says that SlashIt cannot be reached although the internet works. It was seen on 2026-12-30, with the connection to Clerk. The time limits that would help are in the native part and cannot be changed by an update, so `apps/mobile/src/lib/reach.ts` does two things:
  - Every request to Clerk gets a new connection. It is asked only about once a minute while the app is used, and a new connection to it takes about 60 ms.
  - Our server is farther away, where a new connection takes over half a second, so it is kept. When reading has no answer after 5 seconds, it goes out a second time over other connections, and the first answer counts. The way that worked is used from then on. A change goes out only once.
- `sharp` has parts made for one kind of computer. The build fetches the ones for Neon's into `apps/server/dist`.
- It takes only JPEG, PNG and WebP. The app turns other photos, such as HEIC, into JPEG before it sends them. Neon refuses anything over 10 MB, which is also the app's limit.
- **SlashIt (Dev) uses the server and the database on this computer** (the owner's choice, 2026-12-31), so development uses none of Neon's hours. `bun run server` starts both. Only pictures are on Neon, in the storage of the branch `dev`, which does not wake its database. Links to pay or to join open the app only from an `https` address, so they are tried with the server on the branch `dev`: its address goes into `EXPO_PUBLIC_API_URL` in `apps/mobile/.env.development.local`. `bun run deploy:dev` updates it, and every release is tried there first. The real server changes only for a release.
- **To try something else out**, make a branch with `bunx neon@latest branches create`, and deploy with `--branch` and only `CLERK_SECRET_KEY` set. A branch copies everyone's phones, so without Firebase's key nobody hears about a test.
- **Free plan, as of 2026-12-30:** 10 hours of working time, 400 hours of waiting time and 1 million requests a month.

## Telemetry and crashes

- **In our own database:** each time the app is opened by someone who is signed in and set up, it saves one row in the table `telemetry`, with the account, the installed app's random ID and the time. The list of what is read is in `apps/mobile/src/lib/telemetry.ts`: the phone's model and parts, its system, the app's version, the screen, language and region, battery, network, storage, and which permissions were given.
- **It is everything a phone tells an app without asking the person.** Left out on purpose: contacts, location, other apps, the advertising ID, serial numbers, the phone's own name, the IP address and which link led to the installation. (Android lists a permission for that last one, which comes with `expo-application`. The app never uses it.) On iPhones also storage and the time since the last restart, which Apple does not let an app send.
- Rows go after 90 days, and each person has at most 500. No route reads them. A new detail only needs a line in the app, not a new table.
- **Expo Observe** gets how fast the app opens, crashes, and errors in reading a screenshot or changing a photo. **Expo Insights** gets one event each time the app starts. Expo sees the IP address, and works out the country from it. The random ID is the same as in our own table, so an error at Expo can be matched to an account. The store forms therefore have to say that this data is linked to a person.
- Expo is not told which screens are opened. That part of Observe also sends what is in a screen's link, which here can be a number, an email or an invite code. On the free plan it has no page to look at either.
- The app says this in Settings under "This phone", in short on the row and all of it with a tap, and in short on the first screen.
- **The reader of pictures on Android is Google's ML Kit.** It works on the phone. By [Google's own account](https://developers.google.com/ml-kit/android-data-disclosure) it sends details of the phone and the app, and how it ran, but the list has no picture in it.
- **The privacy page** (`apps/web/public/privacy.html`, at `/privacy`) says everything that is kept, who sees it and which companies help, for the people who use the app. Settings and the sign-in page lead to it. Questions go to the issues on GitHub, and the page warns that everyone can read them (the owner's choice, 2027-01-02). No email address is on it. It describes what the code does and is no legal text.
- **Before a store release:** the data forms of Google and Apple have to list this. Expo describes its part under "App store privacy declarations for Expo Observe".
- **Free plan, as of 2026-12-30:** 100,000 Observe events a month, kept for 90 days, with errors shown for the last 3 days. App usage in Insights is free while Expo calls it a preview.
- A development build sends nothing to Observe. To test it, call `Observe.configure({ dispatchInDebug: true })` before the app is drawn, and `Observe.configure({})` afterwards, because the phone remembers it. `bunx eas-cli@latest observe:errors` and `observe:metrics-summary` in `apps/mobile` show what arrived.

## Learning to read better

- **The goal** is a reader of our own that runs on the phone. It learns from payments that people save from a picture. There is no switch for it, or for the telemetry. The owner decided that on 2026-12-30.
- **What one example has:** the picture in the bucket `images`, and one row in the table `readings` with every line the phone's text reader gave and where it stood, what the app understood, what was saved, which reader and phone and app version it was, and whether someone checked the details by hand. Only checked ones are safe as the right answer. A quick split saves what the app found by itself.
- Who a payment was split with is in `shares` and `groups`, so a model that suggests friends can learn from those.
- **Repayments too:** when someone marks a debt as paid from a screenshot, the picture goes into the same bucket. Its row in `repayments` has what the phone read and what the question said: the amount, the name, and whether the money was paid or received. That was confirmed by hand, so it counts as checked.
- **Not kept:** pictures of splits that were never saved, and what the phone reads in a picture that is added to a payment later. That one can still be read again from the picture.
- **Leaving the app is not deleting.** 30 days after everything is paid, the payer does not see the screenshot any more. The file and the row stay for training, and nothing removes them by itself. The app, the website and the README say so. The owner decided that on 2026-12-30.
- **Deleting an account keeps them too.** The pictures and the rows stay when someone deletes their account, and the app says so on that page before it happens. The owner decided that on 2027-01-02. Get legal advice on this too, as the last point here says.
- **Deleting wins.** Deleting the picture of a payment, also one that has left the app, or deleting the payment, deletes the picture and the row. The screenshot of a repayment is shown nowhere in the app, so it cannot be deleted there. Settings, the website and the README say so. Nobody gets the row through the app. It never goes to Expo.
- The app says this where a picture is shared, checked and shown, and in Settings under "Payment pictures", in short on the row and all of it with a tap.
- **Before a store release:** pictures hold names, UPI IDs and parts of account numbers, also of people who do not use SlashIt. Using them for training has to be in the privacy policy and the store forms, and India's data protection law may ask for a clear yes from each person. Get advice on that first.

## Builds and updates

- **A push to GitHub changes only the app, not the server.** When the server changed too, run `bun run deploy` first and push after that. So the server has to keep working with the app that people still have.

- **On this computer:** `expo prebuild` and Gradle make the Android app, which uses nothing of Expo's free plan.
- **The real app** is not in the Play Store or the App Store (the owner's choice, 2026-12-30). The website's button leads to `/slashit.apk`, which forwards to the newest GitHub release. It is for Android only, since iPhones do not install apps from a link.
  - `bun run release` makes it on this Mac, for phones with 64-bit and 32-bit processors, and puts it into `apps/mobile/release`. It uses none of Expo's builds. The file is not in the repository.
  - It gets the real server's address from `.env.local`. The script stops if the key for the test side of Clerk, or the address of a test server, is anywhere in the app.
  - It is signed with a private key in `~/.slashit` on this Mac, outside the project. A phone takes a new version only if the key is the same, so a copy of that folder has to be kept somewhere safe.
  - The version in `app.json` has to go up with each release. The number that Android compares is made from it: 0.1.1 is 101.
  - Google starts to ask for verified developers for apps from outside the Play Store in 2027, one country after the other. No date is known for India yet.
- **Two apps that fit on one phone:** SlashIt (`com.slashit.app`) and SlashIt (Dev) (`com.slashit.app.dev`). Each is installed, signed in and updated by itself. SlashIt uses the real server, SlashIt (Dev) its own. There was a third, SlashIt (Preview), which Expo built and updated after a push to GitHub. It used the real server, so trying something in it would have changed real splits. The owner had it removed on 2026-12-31, before Expo had built it once.
  - `APP_VARIANT` decides which one it is. The scripts in `apps/mobile/package.json` set it to `development`. Without it, it is the real app, which only `bun run release` makes.
  - Both answer invite links and shared pictures, so a phone with both asks which to use.
  - Firebase knows only the real app. SlashIt (Dev) uses its entry under its own ID.
- **Expo Update** sends changes to screens and logic to phones that have the real app. An app takes an update only if its native part is the same, which a fingerprint decides. A change to the native part needs a new build. SlashIt (Dev) gets its code from this computer instead.
- **Updates for the real app** go out with `bun run update "What changed"` on this Mac, and with nothing else. They use the channel `production`. A push to GitHub sends nothing to any phone.
  - The command stops when the change is in the native part, because installed apps could not take it. Then a new app has to be made with `bun run release` and downloaded again. It compares with the file in `apps/mobile/release`, so that has to be the one people have.
  - The app looks for an update each time it starts. When there is one, the app stays behind its opening until it is there, and starts again with it (`apps/mobile/src/lib/updates.ts`). So nobody stays on an old version for days.
    - It waits at most 1.5 seconds to hear whether there is one, and at most 10 for it to arrive. When it takes longer, or without internet, the app opens as it is and uses the new version from the next start.
    - It does not wait when a shared screenshot, a link or a notification opened the app, because starting again would lose that.
    - It waits only once for each version. So a slow connection holds someone up a single time, and a broken version cannot make the app start again for ever.
    - **In the background:** phones keep an app open for days. So it also looks and downloads while it is open and as someone leaves it, at most every 30 minutes. It changes over when they come back to Home after 10 minutes or more, which looks like any other start. Nothing gets lost there: a payment being added, a UPI app that was opened to pay, or a link is never on Home. An app that a link has opened waits for its next start, because Android would open the old link again.
    - Downloading while the app is closed needs a native part (`expo-background-task`), so it can only come with a new version of the app.
    - There is no progress bar, because Android counts files and not how big they are. Nearly all of them are on the phone already, so a bar would stand still at almost full.
    - None of this runs in a development build. It can only be tried in a release build.
  - `bunx eas-cli@latest update:roll-back-to-embedded --channel production` takes every phone back to what was in the download.
- **Expo's free plan, as of 2026-12-30:** 1,000 people with updates a month. Its 15 Android and 15 iOS builds and 60 workflow minutes are not used, because everything is built on this computer.
- The app finds the server through `EXPO_PUBLIC_API_URL`. In development, when it is empty, the app uses the server on this computer, at the address where it got its code from. It has to be there and empty in `.env.development.local`: a line that is missing there is taken from `.env.local`, which has the real server. Open SlashIt (Dev) with the computer's Wi-Fi address. With `localhost` over a cable or adb, port 3000 has to be passed on too: `adb reverse tcp:3000 tcp:3000`.

## Risks

1. **Reading screenshots correctly.** The three apps use different layouts and change them. OCR may also misread the ₹ sign as a digit, which would make ₹960 look like 7960. The app leaves the amount empty when it cannot be sure, and offers what it may be, to be picked with one tap. PhonePe shows the amount twice, so when one place says 7,960 and the other 27,960, it offers 7,960 first. This must be tested on real images before friends use it.
2. **Sharing on iOS.** The share extension opens the main app, which Apple does not officially support and Expo marks as experimental. "Add payment" inside the app covers the same job if it stops working.
3. **Phone numbers.** A contact may have several numbers or no country code. The app asks which to use, and assumes India (+91) for 10-digit numbers.
4. **Clerk has two sides with separate keys and separate people.** The real server and SlashIt use the production side, on `clerk.slashit.saidev.codes`. SlashIt (Dev) uses the test side, which sends 100 emails a month. The production side works only while its DNS records at Namecheap stand. People are signed out after 7 days on both, and longer sessions cost money there.
5. **Wrong debts.** Anyone who knows your email address can add a share for you. You are asked about each one and can say no, but it counts until the payer changes it. Blocking people is left for later.
6. **Invite links that travel.** Anyone who gets a group's link can join and see its members' numbers. The maker is told about each new member, and can take them out and change the code.

## Build order

1. Shared logic: money, phone numbers, split maths, messages and the payment parser.
2. Server: accounts, then people, payments and balances.
3. Text reader on both platforms, checked first on made-up receipts.
4. Screens, then the share menu.
5. **Real screenshot check, before inviting friends.** This was planned first. It moved because no real images are available yet.
   - **Images:** the project owner supplies at least 10 from each of GPay, PhonePe and Paytm, mixing screenshots and shared receipts. They stay outside the repository.
   - **Pass mark, for each payment app on each reader:** the amount is right in at least 9 of 10, and never wrong in the rest, only empty. Payee, date and UPI reference must also be right or empty, with no minimum.
   - **First check, 2026-12-30:** one real receipt each from Google Pay, PhonePe, Paytm, BHIM, Slice, Navi and IDFC FIRST. After fixes made from these same images, Apple's reader gives the right amount, payee, date and reference on all seven. New images are still needed to test the pass mark, and Google's reader has not been tried.
   - **If one payment app fails:** v1 ships with manual entry for it. If two or more fail, revisit the design.

## Testing

- `bun test` covers the parser (against the redacted text fixtures), split maths, message text and links, and every server route against Postgres, including what a stranger must not see.
- The server tests run on the built-in database, and on a real Postgres when `TEST_DATABASE_URL` names a local one. They empty it, so they refuse any other.
- The text reader, share menu, contact picker, invite links and WhatsApp hand-off are checked on a real Android phone. Everything that changes data is tried on an emulator with the test account, also without internet and on a small screen with large text.
- **iPhone:** nobody uses it yet, so for now only that its code builds is checked (the owner's decision, 2026-12-30).

## v2 outline: WhatsApp reminders

v2 gets its own design. This records what is known, so v1 does not block it.

- **Reminders:** sent through WhatsApp's official Business Platform. Kapso is the leading provider option.
  - WhatsApp requires each person to agree before a business number messages them. v2 asks for this in the app, and people can turn reminders off at any time.
  - Friends who have not agreed still get the v1 message, sent by the payer.
  - Reminders use templates that WhatsApp approves in advance. Its policy bans debt collection. Whether a reminder between friends counts is unclear, so the wording should read as a payment update. Get the template approved before building the rest of the reminder feature.
  - Each reminder costs about ₹0.12 plus GST if WhatsApp classes the template as a utility message, and more if it classes it as marketing. There is a limit on how often one person is reminded.
- **Undecided:** reminder schedule, and whether to add a WhatsApp bot that accepts forwarded screenshots later. The bot would send screenshots through WhatsApp, so it needs its own privacy decision.

## Release

v1 goes to the owner and friends through the download on the website. A public App Store and Play Store release is not planned for now, because it adds store listings, data-use declarations and review time. The build order is the same either way.

## Left to the builder

Visual style within the platform's native look, animation, empty-screen wording, and file layout.
