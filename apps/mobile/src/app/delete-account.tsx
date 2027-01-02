import { formatRupees, type Leaving } from "@slashit/core";
import { useRouter } from "expo-router";
import { Action } from "../components/action";
import { Card, ListRow } from "../components/card";
import { LineBadge, PAGE_BADGE, ROW_BADGE, StartBadge } from "../components/group-look";
import { Bin, Clock, Person, Picture } from "../components/icons";
import { Intro } from "../components/intro";
import { Loading, Page } from "../components/screen";
import { Text } from "../components/text";
import { useColors } from "../components/theme";
import { api } from "../lib/api";
import { ask, tell } from "../lib/dialogs";
import { useDraft } from "../lib/draft";
import { forgetAccount } from "../lib/forget";
import { formatDay } from "../lib/format";
import { feel } from "../lib/haptics";
import { useMe, useSession } from "../lib/session";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

const PICTURES = "SlashIt keeps your payment pictures, and the text in them, to read better. Friends never see them. Don't want that? Delete the picture in each split first, and it is gone for good. Those of repayments stay.";

/** Says what goes and what stays before anything happens. Once it is asked for, it is the place to change your mind. */
export default function DeleteAccount() {
  const { data, error, reload } = useLoad(api.leaving);
  return data ? <Ready open={data.open} /> : <Loading error={error} retry={reload} />;
}

function Ready({ open }: Leaving) {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { setMe, signOut } = useSession();
  const { finish } = useDraft();
  const { busy, error, run } = useAction();
  const day = me.deletesAt ? formatDay(new Date(me.deletesAt)) : null;

  async function remove() {
    if (!(await ask(open.length ? "Delete in 7 days?" : "Delete your account?", open.length ? "Your friends are told now. Until then you can change your mind." : "It goes now, and nobody can bring it back.", "Delete", { danger: true }))) return;
    await run(async () => {
      const { deletesAt } = await api.deleteMe();
      if (deletesAt) return setMe({ ...me, deletesAt });
      finish();
      await forgetAccount(me.id);
      await signOut();
      tell("Your account is deleted", "You can start again any time, with an empty one.");
    });
  }
  const keep = () =>
    run(async () => {
      await setMe(await api.keepMe());
      feel.done();
    });

  return (
    <Page title="Delete account" footer={day ? <Action label="Keep my account" disabled={busy} onPress={keep} /> : <Action danger label="Delete my account" disabled={busy} onPress={remove} />}>
      {day ? (
        <Intro picture={<LineBadge size={PAGE_BADGE}><Clock color={colors.onAccent} /></LineBadge>} title={open.length ? `It goes on ${day}` : "It goes in a few minutes"} text={open.length ? "Or sooner, once everything is settled. Your friends know." : "Everything is settled."} />
      ) : (
        <Intro picture={<LineBadge alert size={PAGE_BADGE}><Bin color={colors.onAccent} /></LineBadge>} title={open.length ? "Settle up first" : "Delete your account"} text={open.length ? "You and your friends get 7 days. Then it goes anyway." : "It goes right away, for good."} />
      )}
      {open.length ? (
        <Card title="Still open" marked help="After 7 days, what they owe you ends. What you owe stays.">
          {open.map(({ key, name, paise }) => (
            <ListRow key={key} face={{ name }} title={name} text={paise ? (paise > 0 ? "owes you" : "you owe") : "something waits for an answer"} value={paise ? formatRupees(Math.abs(paise)) : undefined} valueColor={paise > 0 ? colors.accent : colors.owe} opens onPress={() => router.push({ pathname: "/friend/[key]", params: { key } })} />
          ))}
        </Card>
      ) : null}
      <Card title="What goes">
        <ListRow start={<LineBadge size={ROW_BADGE}><Person color={colors.onAccent} /></LineBadge>} title="Your details" text="Name, photo, number, UPI ID and email" />
        <ListRow start={<StartBadge icon="people" size={ROW_BADGE} />} title="You in your groups" text="Someone else looks after those you made" />
      </Card>
      <Card title="What stays">
        {open.some((one) => one.paise < 0) ? <ListRow start={<StartBadge icon="coin" size={ROW_BADGE} />} title="What you owe" text="Friends you owe can keep the number and email they typed for you until it's paid. Sign up again with this email, and it's back." /> : null}
        <ListRow start={<StartBadge icon="cart" size={ROW_BADGE} />} title="Bills with friends" text="Under the name they have for you" />
        <ListRow start={<LineBadge size={ROW_BADGE}><Picture color={colors.onAccent} /></LineBadge>} title="Payment pictures" text="SlashIt keeps them to learn from. Delete them in your splits first if you don't want that." opens onPress={() => tell("Payment pictures", PICTURES)} />
      </Card>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={{ textAlign: "center", color: colors.alert }}>
          {error}
        </Text>
      ) : null}
    </Page>
  );
}
