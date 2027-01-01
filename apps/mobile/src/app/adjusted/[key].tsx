import { formatRupees, type FriendDetail } from "@slashit/core";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Action } from "../../components/action";
import { Card, ListRow } from "../../components/card";
import { Face } from "../../components/faces";
import { GroupBadge, ROW_BADGE, StartBadge } from "../../components/group-look";
import { Loading, Page } from "../../components/screen";
import { SumCover } from "../../components/sum-cover";
import { useColors } from "../../components/theme";
import { onlyGivenIn, partsOf, placesOf, sidesOf, standing } from "../../lib/adjusted";
import { api } from "../../lib/api";
import { signed } from "../../lib/history";
import { useLoad } from "../../lib/use-load";

/** Why someone who owes you ₹783 in a group may have nothing to pay: what you owe each other is adjusted, wherever it comes from. */
export default function AdjustedScreen() {
  const { key, from } = useLocalSearchParams<{ key: string; from?: string }>();
  const { data, error, reload } = useLoad(() => api.friend(key), key);
  return data ? <Sum friend={data} fromFriend={from === "friend"} /> : <Loading error={error} retry={reload} />;
}

function Sum({ friend: { key, name, photo, items: all, onlyGiven: given }, fromFriend }: { friend: FriendDetail; fromFriend: boolean }) {
  const router = useRouter();
  const colors = useColors();
  const { main: items, apart } = partsOf(all);
  const onlyGiven = apart.length ? onlyGivenIn(items) : given;
  const { owed, owe, adjustedPaise, leftPaise } = sidesOf(items);
  const places = placesOf(items);
  const tint = (paise: number) => (paise > 0 ? colors.accent : paise < 0 ? colors.owe : colors.soft);
  const count = (many: number) => (many === 1 ? "1 payment" : `${many} payments`);
  const result = leftPaise ? standing(name, leftPaise, onlyGiven) : "Nothing left to pay";
  return (
    <Page title="How it adds up" footer={fromFriend ? null : <Action label={`Open ${name}`} onPress={() => router.push({ pathname: "/friend/[key]", params: { key } })} />}>
      <SumCover
        owe={leftPaise < 0}
        picture={<StartBadge onOrange icon="swap" size={76} />}
        {...(leftPaise ? { label: result, figure: formatRupees(Math.abs(leftPaise)) } : { title: result })}
        text={adjustedPaise ? `You and ${name} owe each other. ${formatRupees(adjustedPaise)} is the same on both sides, so nobody pays it.` : undefined}
      />
      <Card title="In all" help={apart.length ? `Without ${apart.length === 1 ? "the loan that bills don't" : "the loans that bills don't"} change.` : null}>
        <ListRow start={<StartBadge icon="cart" size={ROW_BADGE} />} title={`${name} spent for you`} text={count(owe.count)} value={formatRupees(owe.paise)} valueColor={tint(-owe.paise)} />
        <ListRow start={<StartBadge icon="coin" size={ROW_BADGE} />} title={`${name} owes you`} text={count(owed.count)} value={formatRupees(owed.paise)} valueColor={tint(owed.paise)} />
        <ListRow start={<StartBadge icon="swap" size={ROW_BADGE} />} title="Adjusted" text="Taken off both sides" value={formatRupees(adjustedPaise)} valueColor={colors.soft} />
        <ListRow start={<Face name={name} photo={photo} size={ROW_BADGE} />} title={result} value={formatRupees(Math.abs(leftPaise))} valueColor={tint(leftPaise)} />
      </Card>
      {places.length > 1 ? (
        <Card title="Where" help="Groups are cleared first.">
          {places.map((place) => (
            <ListRow
              key={place.groupId ?? place.name ?? ""}
              start={place.name ? <GroupBadge name={place.name} size={ROW_BADGE} /> : <StartBadge icon="people" size={ROW_BADGE} />}
              title={place.name ?? "Not in a group"}
              text={place.netPaise > 0 ? `${name} owes you ${formatRupees(place.netPaise)}` : place.netPaise ? `You owe ${name} ${formatRupees(-place.netPaise)}` : "Even"}
              value={place.leftPaise ? signed(place.leftPaise) : formatRupees(0)}
              valueColor={tint(place.leftPaise)}
              state="left"
              onPress={place.groupId ? () => router.push({ pathname: "/group/[id]", params: { id: place.groupId! } }) : undefined}
            />
          ))}
        </Card>
      ) : null}
    </Page>
  );
}
