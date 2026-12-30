import { USERNAME_DAYS } from "@slashit/core";
import { Intro } from "../components/intro";
import { UsernameForm } from "../components/username-form";

/** Comes right after the profile, and once for accounts from before there were usernames. */
export default function Username() {
  return <UsernameForm label="Continue" header={<Intro title="Pick a username" text={`Friends find you by it. It stays for ${USERNAME_DAYS} days.`} />} />;
}
