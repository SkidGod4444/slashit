import { useRouter } from "expo-router";
import { Card, ListRow } from "../components/card";
import { ProfileForm } from "../components/profile-form";
import { FOUND_BY } from "../components/username-form";
import { useMe } from "../lib/session";

/** What friends see of you, and need to pay you back. */
export default function EditProfile() {
  const router = useRouter();
  const { username } = useMe();
  return (
    <ProfileForm title="Profile" label="Save" onSaved={() => router.back()}>
      <Card title="Username" help={FOUND_BY}>
        <ListRow title={username ? `@${username}` : "Pick a username"} opens onPress={() => router.push("/edit-username")} />
      </Card>
    </ProfileForm>
  );
}
