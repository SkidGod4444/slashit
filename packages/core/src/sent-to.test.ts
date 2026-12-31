import { expect, test } from "bun:test";
import { niceName, sentTo } from "./sent-to";

const friends = [{ name: "Asha" }, { name: "Rahul Verma" }, { name: "Priya Nair" }, { name: "Om" }];
const found = (payee: string, among = friends) => sentTo(payee, among)?.name ?? null;

test("finds the friend a payment went to, by the name in the screenshot", () => {
  expect(found("Rahul Verma")).toBe("Rahul Verma");
  // Bank names come in capitals, with a title, a middle name or a surname that the friend's name here does not have.
  expect(found("MR ASHA KUMARI")).toBe("Asha");
  expect(found("Mrs. Priya S Nair")).toBe("Priya Nair");
  expect(found("RAHUL KUMAR VERMA")).toBe("Rahul Verma");
  expect(found("Rahul")).toBe("Rahul Verma");
  expect(found("om")).toBe("Om");
});

test("an l that was read as an i, or the other way round, does not matter", () => {
  expect(found("RAHUl VERMA")).toBe("Rahul Verma");
  expect(found("PRlYA NAIR")).toBe("Priya Nair");
  expect(found("Rahu1 Verma")).toBe("Rahul Verma");
});

test("a shop, someone else, or no name at all is nobody", () => {
  for (const payee of ["", "  ", "Blinkit", "Sharma Sweets", "Nair Stores", "Verma Electricals", "Rahul Sharma", "Mr", "Ashani Traders"]) expect(found(payee)).toBeNull();
  expect(found("Asha", [])).toBeNull();
  expect(found("Asha", [{ name: "" }, { name: "Mr" }])).toBeNull();
});

test("when two friends could be meant, it is the one with more of the name, and nobody when that is even", () => {
  expect(found("Rahul Verma", [{ name: "Rahul" }, { name: "Rahul Verma" }])).toBe("Rahul Verma");
  expect(found("Rahul", [{ name: "Rahul Verma" }, { name: "Rahul Nair" }])).toBeNull();
});

test("a name from a bank's records is written like a name", () => {
  const nice = { "MR RAHUL KUMAR VERMA": "Rahul Kumar Verma", "Mrs. PRIYA NAIR": "Priya Nair", BLINKIT: "Blinkit", KFC: "KFC", "SPICE GARDEN PVT LTD": "Spice Garden PVT LTD", "D MART": "D Mart", "Asha Sweets": "Asha Sweets", "McDonald's": "McDonald's", "asha@upi": "asha@upi", "MR": "MR", " OM  ": "Om", "ANN-MARIE D'SOUZA": "Ann-Marie D'Souza", "MR.DIY": "Mr.Diy", "ASHA'S CAFE": "Asha's Cafe" };
  for (const [name, expected] of Object.entries(nice)) expect(niceName(name)).toBe(expected);
});
