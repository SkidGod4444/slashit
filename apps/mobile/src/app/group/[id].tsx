import { formatInvite, formatRupees, groupTotals, type GroupDetail, type GroupMember, type GroupPayment } from "@slashit/core";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Share, StyleSheet, View } from "react-native";
import { Action } from "../../components/action";
import { AddPayment } from "../../components/add-payment";
import { Card, ListRow } from "../../components/card";
import { DateTile } from "../../components/date-tile";
import { EarlierCard } from "../../components/earlier";
import { Faces } from "../../components/faces";
import { GroupBadge, GroupCover, LineBadge, ROW_BADGE } from "../../components/group-look";
import { GroupSettlement } from "../../components/group-settlement";
import { GroupVoteCard } from "../../components/group-vote";
import { Cross, Forward, Pen } from "../../components/icons";
import { Press } from "../../components/motion";
import { Loading, Page } from "../../components/screen";
import { SmallButton } from "../../components/small-button";
import { Text } from "../../components/text";
import { sheet, useColors } from "../../components/theme";
import { memberText } from "../../lib/adjusted";
import { api } from "../../lib/api";
import { ask, tell } from "../../lib/dialogs";
import { paidText } from "../../lib/format";
import { friendKey, invitation } from "../../lib/groups";
import { feel } from "../../lib/haptics";
import { useMe } from "../../lib/session";
import { useAction } from "../../lib/use-action";
import { useLoad } from "../../lib/use-load";
import { openWhatsApp } from "../../lib/whatsapp";

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload, set } = useLoad(() => api.group(id), id);
  return data ? <Details group={data} onChange={set} reload={reload} /> : <Loading error={error} retry={reload} />;
}

/** You have something to pay them, and nobody says yet that it is paid. */
const repays = ({ netPaise, restPaise, leftPaise = netPaise }: GroupMember) => restPaise < 0 && leftPaise < 0;

function Details({ group, onChange, reload }: { group: GroupDetail; onChange: (group: GroupDetail) => void; reload: () => Promise<void> }) {
  const router = useRouter();
  const colors = useColors();
  const me = useMe();
  const { error, run } = useAction();
  const [inviting, setInviting] = useState(false);
  const { id, name, spentPaise, members, payments } = group;
  const alone = members.length === 1;
  const plan = group.plan?.active ? group.plan : undefined;
  const simplified = !!plan;
  // As everywhere, what waits for an answer still counts as open.
  const left = plan ? (groupTotals([...plan.transfers, ...plan.pending]).find((one) => one.id === me.id)?.paise ?? 0) : (group.leftPaise ?? group.netPaise);

  const unsettled = members.some((member) => member.isMe && member.unsettled);

  async function leave() {
    if (unsettled) return tell("Settle up first", "You can leave once nothing is open between you and the others here.");
    if (!(await ask(`Leave ${name}?`, "You keep only the payments you're part of.", "Leave", { danger: true }))) return;
    await run(async () => {
      await api.removeFromGroup(id, me.id);
      router.dismissTo("/");
    });
  }

  const side = (paise: number) => (paise > 0 ? { value: formatRupees(paise), valueColor: colors.accent } : paise < 0 ? { value: formatRupees(-paise), valueColor: colors.owe } : {});
  const payment = (one: GroupPayment) => (
    <ListRow
      key={one.id}
      title={one.title}
      text={`${one.payer.isMe ? "You" : one.payer.name} paid ${formatRupees(one.amountPaise)}`}
      start={<DateTile date={new Date(one.paidAt)} year />}
      {...side(one.sharePaise)}
      {...((one.leftPaise ?? one.netPaise) ? {} : { valueColor: colors.soft })}
      state={paidText(one.sharePaise, one.netPaise, one.restPaise, one.leftPaise)}
      onPress={() => router.push({ pathname: "/payment/[id]", params: { id: one.id } })}
    />
  );
  const open = (member: GroupMember) => {
    const [params, left] = [{ key: friendKey(member) }, member.leftPaise ?? member.netPaise];
    // Repaying covers everything between the two, so that is on the page of the friend.
    if (left !== member.netPaise && !repays(member)) router.push({ pathname: "/adjusted/[key]", params });
    else router.push({ pathname: "/friend/[key]", params });
  };
  const people = alone ? null : (
    <Card title={`People (${members.length})`}>
      {members.map((member) => (
        <ListRow
          key={member.userId}
          title={member.isMe ? "You" : member.name}
          face={member}
          text={simplified ? undefined : memberText(member)}
          {...(simplified ? {} : side(member.leftPaise ?? member.netPaise))}
          button={!simplified && repays(member) ? "Repay" : undefined}
          onPress={member.netPaise ? () => open(member) : undefined}
        />
      ))}
    </Card>
  );
  return (
    <Page title={name} float={alone || inviting ? null : <AddPayment group={group} />}>
      <GroupCover owe={left < 0}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <View accessible>
              <Text style={styles.onCover}>{alone ? "Just you so far" : left > 0 ? "You get back" : left < 0 ? "You owe" : simplified && (group.netPaise || plan.debts.length) ? "Even in this plan" : unsettled ? "Even overall" : spentPaise ? "All settled" : "Nothing spent yet"}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={styles.figure}>
                {left ? formatRupees(Math.abs(left)) : name}
              </Text>
            </View>
            {spentPaise ? (
              <Press accessibilityLabel={`${formatRupees(spentPaise)} spent together. See who paid and where it went`} hitSlop={8} onPress={() => router.push({ pathname: "/group-spending/[id]", params: { id } })} style={styles.spent}>
                <Text style={styles.onCover}>{`${formatRupees(spentPaise)} spent together`}</Text>
                <Forward color={colors.onAccent} />
              </Press>
            ) : null}
          </View>
          <GroupBadge onOrange name={name} size={76} />
        </View>
        {alone ? null : (
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Faces onOrange people={members} size={42} />
            </View>
            <SmallButton label={inviting ? "Close" : "Invite"} name={inviting ? "Close the invite" : "Invite friends"} onPress={() => setInviting(!inviting)} />
          </View>
        )}
      </GroupCover>
      {inviting && !alone ? <InviteCard group={group} /> : null}
      {alone ? <InviteCard group={group} /> : <EarlierCard group={group} onChange={onChange} reload={reload} />}
      {group.votes?.map((vote) => <GroupVoteCard key={vote.userId} group={group} vote={vote} onChange={onChange} reload={reload} />)}
      {group.plan ? <GroupSettlement key={group.plan.version} group={group} plan={group.plan} onChange={onChange} reload={reload} /> : null}
      {/* With a plan, the amounts are in it, and this is only who is in the group. */}
      {simplified ? null : people}
      {payments.length ? <Card title="Payments">{payments.map(payment)}</Card> : null}
      {simplified ? people : null}
      <Card error={error}>{group.mine ? <ListRow start={<LineBadge size={ROW_BADGE}><Pen color={colors.onAccent} /></LineBadge>} title="Edit group" opens onPress={() => router.push({ pathname: "/edit-group", params: { id } })} /> : <ListRow start={<LineBadge alert size={ROW_BADGE}><Cross color={colors.onAccent} /></LineBadge>} title="Leave group" text={unsettled ? "Settle up first" : undefined} color={colors.alert} onPress={leave} />}</Card>
    </Page>
  );
}

/** The link and the code, and the ways to send them. */
function InviteCard({ group }: { group: GroupDetail }) {
  const colors = useColors();
  const [copied, setCopied] = useState(false);
  const message = invitation(group);
  async function copy() {
    await Clipboard.setStringAsync(formatInvite(group.code));
    feel.tap();
    setCopied(true);
  }
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        Invite your friends
      </Text>
      <Press accessibilityLabel={`Code ${[...group.code].join(" ")}. ${copied ? "Copied" : "Copy it"}`} onPress={copy} style={[sheet, styles.code]}>
        <Text maxFontSizeMultiplier={1.2} style={[styles.letters, { color: colors.ink }]}>
          {formatInvite(group.code)}
        </Text>
        <Text style={{ fontSize: 15, color: copied ? colors.accent : colors.soft }}>{copied ? "Copied" : "Tap to copy the code"}</Text>
      </Press>
      <Action label="Send link on WhatsApp" onPress={() => void openWhatsApp(message)} />
      <Action variant="text" label="Share another way" onPress={() => void Share.share({ message }).catch(() => {})} />
      <Text style={{ paddingHorizontal: 8, fontSize: 14, lineHeight: 20, color: colors.soft }}>Anyone with this can join, and sees everyone's name, number and the group's payments.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  onCover: { fontSize: 16, lineHeight: 22, color: "#FFFFFF" },
  figure: { fontSize: 44, lineHeight: 54, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -1, color: "#FFFFFF" },
  spent: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, marginLeft: -2, paddingLeft: 14, paddingRight: 16, paddingVertical: 7, borderRadius: 18, backgroundColor: "rgba(255, 255, 255, 0.2)" },
  title: { paddingHorizontal: 6, fontSize: 20, fontWeight: "700", letterSpacing: -0.2 },
  code: { alignItems: "center", gap: 4, paddingVertical: 20, borderRadius: 26 },
  letters: { fontSize: 38, lineHeight: 46, fontWeight: "700", letterSpacing: 2 },
});
