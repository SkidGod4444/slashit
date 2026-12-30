import { describe, expect, test } from "bun:test";
import { askMessage, readPayLink, upiLink, upiNote } from "./index";

const code = "k7rm4qxt9v";

describe("a link to pay someone back", () => {
  test("has the amount in rupees and nothing that breaks the link", () => {
    expect(upiLink({ upiId: "asha.k@okbank", name: "Asha & Co", paise: 30050, note: "Dinner and Cab" })).toBe("upi://pay?pa=asha.k@okbank&pn=Asha%20%26%20Co&am=300.50&cu=INR&tn=Dinner%20and%20Cab");
    expect(upiLink({ upiId: "a@b", name: "A", paise: 100000, note: "x" })).toContain("am=1000.00&");
    const parts = new URL(upiLink({ upiId: "a@b&am=1", name: "A&am=2", paise: 500, note: "b&am=3" })).searchParams;
    expect(parts.getAll("am")).toEqual(["5.00"]);
  });

  test("the note says what it is for in at most 50 plain letters", () => {
    expect(upiNote(["Dinner"])).toBe("Dinner");
    expect(upiNote(["Dinner", "Cab", "Dinner"])).toBe("Dinner and Cab");
    expect(upiNote(["Café & bar #2 🍕"])).toBe("Cafe bar 2");
    expect(upiNote(["रात का खाना"])).toBe("SlashIt");
    expect(upiNote([])).toBe("SlashIt");
    expect(upiNote(["Weekend trip to Lonavala", "Petrol on the way back", "Snacks"])).toBe("Weekend trip to Lonavala and more");
    for (const titles of [["x".repeat(80)], ["x".repeat(80), "y"], Array.from({ length: 30 }, (_, i) => `Payment ${i}`)]) expect(upiNote(titles).length).toBeLessThanOrEqual(50);
  });
});

test("the code is found in a link, and nothing else is taken for one", () => {
  expect(readPayLink(`https://example.com/p/${code}`)).toBe(code);
  expect(readPayLink(`slashit://pay?code=${code}`)).toBe(code);
  expect(readPayLink(code)).toBe(code);
  // Some keyboards and apps write the first letter large.
  expect(readPayLink("K7rm4qxt9v")).toBe(code);
  for (const wrong of ["", "K7RM-4QXT", `${code}x`, `https://example.com/j/${code}`]) expect(readPayLink(wrong)).toBeNull();
});

test("the message has one link and no UPI ID or number", () => {
  expect(askMessage({ name: "Asha", paise: 30000 }, "https://example.com/p/x")).toBe("You owe Asha ₹300. Repay on SlashIt: https://example.com/p/x");
  expect(askMessage({ name: "Asha", title: "Dinner" }, "https://example.com/p/x")).toBe("Asha split Dinner with you. Your share on SlashIt: https://example.com/p/x");
});
