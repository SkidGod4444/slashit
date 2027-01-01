import type { GroupIcon } from "@slashit/core";
import type { Start } from "../components/group-look";
import { adjustText } from "./loans";

export type Word = {
  id: string;
  /** As the app writes it. */
  title: string;
  icon: GroupIcon | Start | "bell" | "bubble" | "clock" | "person" | "phone";
  /** One for each paragraph. */
  text: string[];
  /** With made-up friends. It starts with "Say", so that nobody takes it for their own money. */
  example?: string;
  /** The pages it is on, by their files in src/app. */
  on: string[];
};

/** What the words of the app mean, in the order in which most people meet them. */
export const WORDS: Word[] = [
  { id: "spent", title: "You spent", icon: "cart", text: ["Your own part of each bill, whoever paid it. What you paid for friends is not in it."], example: "Say you pay a ₹600 dinner for yourself and two friends. You spent ₹200.", on: ["index", "spending"] },
  { id: "given", title: "Given and taken", icon: "people", text: ["Given is what you paid for friends, or gave them.", "Taken is what friends paid for you, or gave you."], on: ["index"] },
  { id: "owes", title: "Owes you, you owe", icon: "coin", text: ["\"Owes you\" is money that a friend has to pay you. \"You owe\" is money that you have to pay."], on: ["index", "friend", "adjusted", "group", "spending", "pay"] },
  { id: "unpaid", title: "Unpaid, left", icon: "clock", text: ["What still has to be paid. What is paid or adjusted is taken off already."], on: ["index", "friend", "payment", "adjusted", "history", "send", "pay"] },
  { id: "adjusted", title: "Adjusted", icon: "swap", text: ["You owe each other, so the same amount goes off both sides. Nobody has to pay it."], example: "Say you owe Asha ₹300, and Asha owes you ₹200. ₹200 is adjusted. You pay only ₹100.", on: ["index", "friend", "payment", "adjusted", "history", "group", "spending", "send", "pay"] },
  { id: "spent-for-you", title: "Spent for you", icon: "cart", text: ["What a friend paid for you, or gave you."], on: ["friend", "adjusted"] },
  { id: "money-given", title: "Money given", icon: "coin", text: ["Money that one of you gave the other, and not a bill. It pays for the giver's part of your next bills.", "Until then it is \"not used\", or your friend's \"money with you\"."], example: "Say Rahul gives you ₹500. Then you pay a dinner, and Rahul's part is ₹200. ₹300 is not used.", on: ["index", "friend", "payment", "adjusted", "new-payment", "split", "handle-share"] },
  { id: "not-confirmed", title: "Not confirmed", icon: "bell", text: ["One of you says that it's paid. It counts as paid once the other one says yes.", "If it can end without an answer, the question names the day."], on: ["index", "friend", "payment", "history", "group", "settlement", "spending", "pay", "notices"] },
  { id: "split-not-confirmed", title: "Split not confirmed", icon: "bubble", text: ["Your friend hasn't said yet that their share is right. It counts all the same."], on: ["payment", "notices"] },
  { id: "mark-paid", title: "Mark as paid", icon: "coin", text: ["Says that it was paid back, for example in cash. It sends no money.", "A friend who has SlashIt is asked to say yes first."], on: ["friend", "payment", "handle-share"] },
  { id: "share", title: "Share", icon: "food", text: ["One person's part of a bill."], example: "Say a ₹900 dinner is split equally between three people. Each share is ₹300.", on: ["payment", "split", "send", "new-payment"] },
  { id: "simplify", title: "Simplify group debts", icon: "people", text: ["Fewer payments in a group, with the same result. Everyone in it has to agree first."], example: "Say Asha owes Rahul ₹300, and Rahul owes Priya ₹300. Asha pays Priya, and Rahul pays nothing.", on: ["group", "settlement"] },
  { id: "together", title: "Spent together", icon: "party", text: ["Everyone's part of the group's bills, added up. Paying each other back changes nothing here."], on: ["group", "group-spending"] },
  { id: "loan", title: "Adjusted with bills", icon: "swap", text: [`${adjustText({ adjusts: true })}.`, `"Not adjusted" means: ${adjustText({ adjusts: false })}.`], on: ["loan", "borrow"] },
  { id: "upi-id", title: "UPI ID", icon: "phone", text: ["Your address in a UPI app, such as name@bank. Friends use it to pay you back."], on: ["settings", "edit-profile", "add-friend", "pay"] },
  { id: "username", title: "Username", icon: "person", text: ["Your own name on SlashIt, such as @asha. Friends find you with it."], on: ["settings", "edit-profile", "edit-username", "add-friend"] },
];

/** The file in src/app that an address such as "/payment/12" belongs to. */
export const pageOf = (path: string) => path.split(/[/?]/)[1] || "index";

/** The words on a page, and all others. */
export function wordsFor(path: string): { here: Word[]; more: Word[] } {
  const page = pageOf(path);
  return { here: WORDS.filter(({ on }) => on.includes(page)), more: WORDS.filter(({ on }) => !on.includes(page)) };
}
