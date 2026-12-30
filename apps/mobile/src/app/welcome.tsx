import { Intro } from "../components/intro";
import { ProfileForm } from "../components/profile-form";
import { useMe } from "../lib/session";

export default function Welcome() {
  // Accounts from before the UPI details were needed already have a name.
  const { name } = useMe();
  return <ProfileForm label="Continue" header={<Intro title={name ? "Add your UPI details" : "What should friends call you?"} text="Use the mobile number that your UPI is linked to." />} />;
}
