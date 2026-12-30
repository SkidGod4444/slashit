import { formatRupees, splitUnchecked, type Group, type Person } from "@slashit/core";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Action } from "../components/action";
import { AmountGuesses } from "../components/amount-guesses";
import { Card, ListRow } from "../components/card";
import { Message, Page } from "../components/screen";
import { Segments } from "../components/segments";
import { Spinner } from "../components/spinner";
import { Text } from "../components/text";
import { sheet, useColors } from "../components/theme";
import { loadChoices } from "../lib/choices";
import { STATUS_WARNINGS, useDraft, type Draft } from "../lib/draft";
import { aboutPerson, formatDay, nameList } from "../lib/format";
import { asFriend, friendsIn } from "../lib/groups";
import { feel } from "../lib/haptics";
import { hasSharedImage, takeSharedImage } from "../lib/incoming-share";
import { useQuickSplits } from "../lib/quick-split";
import { useAction } from "../lib/use-action";
import { useLoad } from "../lib/use-load";

/** Opens when another app shares a screenshot. It asks who to split with, while the screenshot is being read. */
export default function HandleShare() {
  const router = useRouter();
  const { draft, startFromImage, finish } = useDraft();
  const [looked, setLooked] = useState(false);
  const taking = useRef(false);
  /** What to keep showing while the screen closes, once the draft has been handed to the split. */
  const [leaving, setLeaving] = useState<Draft | null>(null);
  /** Review goes on with the draft, so it must stay when this screen closes. */
  const handedOver = useRef(false);

  async function take(first: boolean) {
    if (taking.current || !(first || hasSharedImage())) return;
    taking.current = true;
    const uri = await takeSharedImage().catch(() => null);
    taking.current = false;
    if (uri) void startFromImage(uri);
    setLooked(true);
  }
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      void latest.current(!opened.current);
      opened.current = true;
      // The next screenshot can be shared while this one is still open.
      const listener = AppState.addEventListener("change", (state) => state === "active" && void latest.current(false));
      return () => listener.remove();
    }, []),
  );
  useEffect(
    () => () => {
      if (!handedOver.current) finish();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the screen closes
    [],
  );

  if (!looked) return <Message busy />;
  const current = draft ?? leaving;
  if (current?.imageUri) return <Choose key={current.id} draft={current} onLeave={setLeaving} onHandOver={() => (handedOver.current = true)} />;
  return (
    <Message title="No image came through" text="Share the screenshot again.">
      <Action label="Go to home" onPress={() => router.dismissTo("/")} />
    </Message>
  );
}

const RECENT = 5;
const othersIn = (group: Group) => group.members.filter((member) => !member.isMe);

function Choose({ draft, onLeave, onHandOver }: { draft: Draft; onLeave: (draft: Draft) => void; onHandOver: () => void }) {
  const router = useRouter();
  const colors = useColors();
  const { update, take } = useDraft();
  const { start } = useQuickSplits();
  const { busy, error, run } = useAction();
  const { data, error: notLoaded, reload } = useLoad(loadChoices);
  const [picked, setPicked] = useState<"friends" | "group" | null>(null);
  const [groupId, setGroupId] = useState<string | null>(null);

  const { people = [], groups = [] } = data ?? {};
  const way = picked ?? (data && !people.length && groups.some((group) => othersIn(group).length) ? "group" : "friends");
  const group = way === "group" ? (groups.find((one) => one.id === groupId) ?? null) : null;
  const friends = draft.split.friends.map((friend) => friend.person);
  const count = way === "group" ? (group ? othersIn(group).length : 0) : friends.length;
  const split = splitUnchecked(draft, count);
  // Saved without another look only when the reading leaves no doubt. Before it is done, that is decided afterwards.
  const quick = draft.reading || split !== null;

  const toggle = (person: Person) => {
    feel.tick();
    update(({ split: old }) => ({
      split: { ...old, friends: old.friends.some((friend) => friend.person.id === person.id) ? old.friends.filter((friend) => friend.person.id !== person.id) : [...old.friends, { person, amountPaise: null }] },
    }));
  };

  function splitNow() {
    const mine = take();
    if (!mine) return;
    onLeave(mine);
    start({ ...mine, group: group && { id: group.id, name: group.name }, split: { payerIncluded: true, custom: false, friends: group ? [] : mine.split.friends } });
    router.dismissTo("/");
  }
  const checkFirst = () =>
    run(async () => {
      const chosen = group ? await friendsIn(group) : await Promise.all(friends.map(asFriend));
      update({ group: group && { id: group.id, name: group.name }, split: { payerIncluded: true, custom: false, friends: chosen.map((person) => ({ person, amountPaise: null })) } });
      onHandOver();
      router.replace("/review");
    });

  const each = split && count ? `${formatRupees(split.friendPaise[0]!)} each, with you. ` : "";
  const row = (person: Person) => (
    <ListRow key={person.id} title={person.name} text={aboutPerson(person)} ticked={friends.some((friend) => friend.id === person.id)} onPress={() => toggle(person)} />
  );
  const rest = people.slice(RECENT).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Page
      close
      title="Split payment"
      footer={
        <>
          <Action
            label={!count ? (way === "group" ? "Choose a group" : "Choose friends") : !quick ? "Continue" : draft.amountPaise ? `Split ${formatRupees(draft.amountPaise)}` : "Split"}
            disabled={busy || !count}
            onPress={quick ? splitNow : checkFirst}
          />
          {quick ? <Action variant="text" label="Check details first" disabled={busy || draft.reading} onPress={checkFirst} /> : null}
        </>
      }
    >
      <View style={{ gap: 9 }}>
        <Shot draft={draft} />
        <Text style={{ paddingHorizontal: 8, fontSize: 14, lineHeight: 20, color: colors.soft }}>The screenshot is saved. Friends can't see it. SlashIt learns from it to read better.</Text>
      </View>
      {draft.amountGuesses.length ? <AmountGuesses guesses={draft.amountGuesses} value={draft.amountPaise} onPick={(amountPaise) => update({ amountPaise })} /> : null}
      <Segments
        label="Split with"
        value={way}
        options={[
          { value: "friends", label: "Friends" },
          { value: "group", label: "Group" },
        ]}
        onChange={setPicked}
      />
      {!data ? (
        <Card error={notLoaded}>{notLoaded ? <ListRow title="Try again" color={colors.accent} onPress={() => void reload()} /> : <View style={styles.loading}><Spinner size={34} /></View>}</Card>
      ) : way === "group" ? (
        <Card error={error} help={groups.length ? each || "Split equally between everyone in it." : "No groups yet. Make one on Home."}>
          {groups.map((one) => {
            const names = othersIn(one).map((member) => member.name);
            return (
              <ListRow
                key={one.id}
                title={one.name}
                text={names.length ? nameList(names) : "Only you so far"}
                ticked={one === group}
                onPress={
                  names.length
                    ? () => {
                        feel.tick();
                        setGroupId(one === group ? null : one.id);
                      }
                    : undefined
                }
              />
            );
          })}
        </Card>
      ) : (
        <>
          <Card title={people.length ? "Recent friends" : undefined} error={error} help={each || (people.length ? null : "Add who you split this with.")}>
            {people.slice(0, RECENT).map(row)}
            <ListRow title="New friend" color={colors.accent} opens onPress={() => router.push({ pathname: "/add-friend", params: { split: "yes" } })} />
          </Card>
          {rest.length ? <Card title="All other friends">{rest.map(row)}</Card> : null}
        </>
      )}
    </Page>
  );
}

/** The screenshot, and what could be read from it so far. */
function Shot({ draft }: { draft: Draft }) {
  const colors = useColors();
  const { reading, amountPaise, payee, paidAt, status } = draft;
  const warning = status ? STATUS_WARNINGS[status] : undefined;
  const guesses = draft.amountGuesses.length > 0;
  const details = [payee && `To ${payee}`, paidAt && formatDay(paidAt)].filter(Boolean).join(", ");
  return (
    <View style={[sheet, styles.shot]}>
      <Image source={draft.imageUri} contentFit="cover" contentPosition="top" accessibilityLabel="The shared screenshot" style={[styles.thumb, { borderColor: colors.line }]} />
      <View accessibilityLiveRegion="polite" style={styles.words}>
        {reading ? (
          <Text style={{ fontSize: 17, color: colors.soft }}>Reading the screenshot</Text>
        ) : (
          <>
            <Text numberOfLines={1} adjustsFontSizeToFit style={amountPaise ? [styles.amount, { color: colors.ink }] : { fontSize: 19, fontWeight: "700", color: colors.ink }}>
              {amountPaise ? formatRupees(amountPaise) : guesses ? "How much was it?" : "Amount not found"}
            </Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: warning ? colors.alert : colors.soft }}>{warning ?? (amountPaise ? details : guesses ? "Tap the right one." : "Choose who, then type it in.")}</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shot: { flexDirection: "row", alignItems: "center", gap: 18, padding: 14, borderRadius: 30 },
  thumb: { width: 84, height: 112, borderRadius: 18, borderWidth: 1 },
  words: { flex: 1, gap: 4 },
  amount: { fontSize: 38, lineHeight: 46, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: -0.8 },
  loading: { alignItems: "center", paddingVertical: 24 },
});
