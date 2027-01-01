import type { GroupDetail, GroupVote } from "@slashit/core";
import { api } from "../lib/api";
import { formatDay } from "../lib/format";
import { useMe } from "../lib/session";
import { useAction } from "../lib/use-action";
import { Card, ListRow } from "./card";
import { Question } from "./question";

type Props = { group: GroupDetail; vote: GroupVote; onChange: (next: GroupDetail) => void; reload: () => Promise<void> };

/** Whether to take someone out who has not settled up. Everyone else answers, and they see that it is going on. */
export function GroupVoteCard({ group: { id, members }, vote: { userId, yes, of, voted, ends }, onChange, reload }: Props) {
  const me = useMe();
  const { busy, error, run } = useAction();
  const until = formatDay(new Date(ends));
  const who = members.find((member) => member.userId === userId);
  const name = who?.name ?? "them";
  const answer = (agree: boolean) =>
    run(async () => {
      try {
        onChange(await api.voteOut(id, userId, agree));
      } catch (problem) {
        await reload();
        throw problem;
      }
    });
  if (userId === me.id) return <Card><ListRow title="The group may take you out" text={`Settle up by ${until} to stay`} /></Card>;
  return (
    <Card error={error} help={`If nobody says no by ${until}, they're out. What's open between you stays.`}>
      {voted ? <ListRow face={who} title={`Taking ${name} out`} text={`${yes} of ${of} agreed`} /> : <Question title={`Take ${name} out?`} text="They aren't settled up yet." yes="Yes" no="No" busy={busy} onAnswer={(agree) => void answer(agree)} />}
    </Card>
  );
}
