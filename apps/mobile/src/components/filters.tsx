import type { ActivityFilter } from "@slashit/core";
import { ScrollView, StyleSheet, View } from "react-native";
import { monthName } from "../lib/format";
import { Menu } from "./menu";
import { Segments } from "./segments";

/** Every way to narrow the list. They all work together. */
export function Filters({ filter, months, friends, onChange }: { filter: ActivityFilter; months: string[]; friends: { key: string; name: string }[]; onChange: (change: Partial<ActivityFilter>) => void }) {
  return (
    <View style={{ gap: 12 }}>
      <View style={styles.side}>
        <Segments<ActivityFilter["kind"]>
          label="Given or taken"
          value={filter.kind}
          onChange={(kind) => onChange({ kind })}
          options={[
            { value: null, label: "All" },
            { value: "given", label: "Given" },
            { value: "taken", label: "Taken" },
          ]}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row} contentContainerStyle={styles.menus}>
        <Menu title="Month" value={filter.month} onPick={(month) => onChange({ month })} options={[{ value: null, label: "All months" }, ...months.map((month) => ({ value: month, label: monthName(month) }))]} />
        <Menu title="Friend" value={filter.friend} onPick={(friend) => onChange({ friend })} options={[{ value: null, label: "All friends" }, ...friends.map(({ key, name }) => ({ value: key, label: name }))]} />
        <Menu
          title="Paid or not"
          value={filter.settled}
          onPick={(settled) => onChange({ settled })}
          options={[
            { value: null, label: "Paid and unpaid" },
            { value: false, label: "Unpaid" },
            { value: true, label: "Paid" },
          ]}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  side: { paddingHorizontal: 16 },
  // Room for the shadow under each button, which a scrolling row would otherwise cut off.
  row: { marginTop: -10, marginBottom: -14 },
  menus: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14 },
});
