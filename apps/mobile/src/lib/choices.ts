import type { Group, Person } from "@slashit/core";
import { api } from "./api";

export type Choices = { people: Person[]; groups: Group[] };

/** Who a payment can be split with: my groups, and my friends with the last used first. After them comes anyone who has split with me or shares a group with me and is not on my list yet. */
export async function loadChoices(): Promise<Choices> {
  const [people, { friends }, groups] = await Promise.all([api.people(), api.balances(), api.groups()]);
  const others = [
    ...friends.filter((friend) => friend.key.startsWith("u_")).map(({ key, name, username, phone, email, joined }) => ({ id: key, userId: key.slice(2), name, username, phone, email, joined })),
    ...groups.flatMap((group) => group.members).filter((member) => !member.isMe && member.id.startsWith("u_")).map(({ id, userId, name, username, phone, email, joined }) => ({ id, userId, name, username, phone, email, joined })),
  ];
  return { groups, people: [...people, ...new Map(others.map((person) => [person.id, person])).values()] };
}
