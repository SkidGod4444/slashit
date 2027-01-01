import { USERNAME_DAYS } from "@slashit/core";
import { useRouter } from "expo-router";
import { Action } from "../components/action";
import { LineBadge, PAGE_BADGE, StartBadge } from "../components/group-look";
import { Clock } from "../components/icons";
import { Intro } from "../components/intro";
import { Message } from "../components/screen";
import { useColors } from "../components/theme";
import { UsernameForm } from "../components/username-form";
import { api } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { useMe } from "../lib/session";
import { useLoad } from "../lib/use-load";

export default function EditUsername() {
  const router = useRouter();
  const colors = useColors();
  const { username } = useMe();
  const { data, error } = useLoad(api.usernameHeldBy);
  const from = data?.from ? formatDateTime(new Date(data.from)) : null;
  if (from && !data?.open) return <Message bar="Username" picture={<LineBadge size={PAGE_BADGE}><Clock color={colors.onAccent} /></LineBadge>} title="Not yet" text={`You can change @${username} from ${from}.`} />;
  if (data?.open)
    return (
      <Message
        bar="Username"
        picture={<StartBadge icon="swap" size={PAGE_BADGE} />}
        title="Settle up first"
        text={`${data.open === 1 ? "1 share is" : `${data.open} shares are`} still unpaid.${from ? ` You can change it from ${from}.` : ""}`}
      >
        <Action label="See what is open" onPress={() => router.dismissTo("/")} />
      </Message>
    );
  // Without an answer the form is there anyway, and the server has the last word.
  if (!data && !error) return <Message bar="Username" busy />;
  return <UsernameForm title="Username" header={<Intro title="Change your username" text={`After this you can change it again in ${USERNAME_DAYS} days.`} />} label="Save" onSaved={() => router.back()} />;
}
