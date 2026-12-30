import { expect, test } from "bun:test";
import { formatInvite, inviteMessage, readInvite } from "./invite";

test("a code is read however it was typed, or out of a link", () => {
  for (const text of ["K7RM4QXT", "k7rm-4qxt", " K7RM 4QXT ", "https://slashit.example/j/K7RM-4QXT", "slashit://join?code=k7rm4qxt", inviteMessage("Goa trip", "K7RM4QXT", "https://slashit.example/j/K7RM4QXT")])
    expect(readInvite(text)).toBe("K7RM4QXT");
});

test("anything else is not a code", () => {
  for (const text of ["", "K7RM", "K7RM4QXT2", "K7RM4QX0", "K7RM4QXO", "hello there", "https://slashit.example/j/"]) expect(readInvite(text)).toBeNull();
});

test("a code is shown in two halves", () => expect([formatInvite("K7RM4QXT"), formatInvite("K7R")]).toEqual(["K7RM-4QXT", "K7R"]));
