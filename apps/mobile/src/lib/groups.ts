import { inviteMessage, type Group, type GroupDetail, type GroupMember, type Person } from "@slashit/core";
import { api, LINKS } from "./api";

/** The screen of the friend behind a member. */
export const friendKey = (member: GroupMember) => (member.id.startsWith("u_") ? member.id : `p_${member.id}`);

/** Someone I have not split with before is put on my list first. */
export const asFriend = async ({ id, userId, name, username, phone, email, joined }: Person): Promise<Person> => (id.startsWith("u_") ? api.addPerson({ name, phone, userId }) : { id, userId, name, username, phone, email, joined });

/** Everyone else in a group, as friends of mine. `leftOut` are the accounts of those who do not count. */
export const friendsIn = (group: Group, leftOut: string[] = []): Promise<Person[]> => Promise.all(group.members.filter((member) => !member.isMe && !leftOut.includes(member.userId)).map(asFriend));

export const invitation = ({ name, code }: GroupDetail) => inviteMessage(name, code, `${LINKS}/j/${code}`);
