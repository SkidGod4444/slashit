import { Children, Fragment, useRef, type ReactNode, type Ref } from "react";
import { Pressable, StyleSheet, View, type TextInputInstance, type TextInputProps } from "react-native";
import { feel } from "../lib/haptics";
import { Face, type Someone } from "./faces";
import { Forward, Tick } from "./icons";
import { SmallButton } from "./small-button";
import { SnowCap } from "./snow-cap";
import { Text, TextInput } from "./text";
import { sheet, useColors } from "./theme";
import { Toggle } from "./toggle";

/** A sheet of rows with a line between them, and room for a word of help or an error below. */
export function Card({ title, marked, help, error, children }: { title?: string; /** Draws the eye to it. */ marked?: boolean; help?: string | null; error?: string | null; children?: ReactNode }) {
  const colors = useColors();
  const rows = Children.toArray(children);
  return (
    <View style={{ gap: 9 }}>
      {title ? (
        <Text accessibilityRole="header" style={[styles.title, { color: marked ? colors.accent : colors.ink }]}>
          {title}
        </Text>
      ) : null}
      {rows.length ? (
        <View>
          <View style={[sheet, styles.card, marked ? { borderColor: colors.bar } : null]}>
            {rows.map((row, i) => (
              <Fragment key={i}>
                {i ? <View style={[styles.line, { backgroundColor: colors.line }]} /> : null}
                {row}
              </Fragment>
            ))}
          </View>
          <SnowCap radius={26} />
        </View>
      ) : null}
      {error || help ? (
        <Text accessibilityLiveRegion={error ? "polite" : "none"} style={[styles.help, { color: error ? colors.alert : colors.soft }]}>
          {error || help}
        </Text>
      ) : null}
    </View>
  );
}

/** A name on the left and its value beside it, with room for a word of help below. */
export function Row({ label, help, alert, children }: { label: string; help?: string | null; /** The help says what is wrong. */ alert?: boolean; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: colors.soft }]}>{label}</Text>
      <View style={styles.value}>
        {children}
        {help ? <Text style={{ fontSize: 13, lineHeight: 18, color: alert ? colors.alert : colors.soft }}>{help}</Text> : null}
      </View>
    </View>
  );
}

/** A row to type in. Tapping anywhere on it starts typing. */
export function TextRow({ label, help, alert, input, ...props }: Omit<TextInputProps, "style" | "accessibilityLabel"> & { label: string; help?: string | null; alert?: boolean; input?: Ref<TextInputInstance> }) {
  const colors = useColors();
  const own = useRef<TextInputInstance>(null);
  return (
    <Pressable accessible={false} onPress={() => own.current?.focus()}>
      <Row label={label} help={help} alert={alert}>
        <TextInput
          {...props}
          ref={(box) => {
            own.current = box;
            if (typeof input === "function") input(box);
            else if (input) input.current = box;
          }}
          accessibilityLabel={label}
          placeholderTextColor={colors.mine}
          selectionColor={colors.bar}
          cursorColor={colors.brand}
          style={[styles.text, { color: colors.ink }]}
        />
      </Row>
    </Pressable>
  );
}

type ListRowProps = {
  title: string;
  text?: string;
  value?: string;
  valueColor?: string;
  /** In small letters under the value. */
  state?: string;
  /** For something that is done here, not opened. */
  color?: string;
  /** Whose row it is. */
  face?: Someone;
  /** In front of the words. */
  start?: ReactNode;
  /** A round box on the left that is ticked or not. */
  ticked?: boolean;
  /** Shows that it leads to another screen. */
  opens?: boolean;
  /** Marks something new. */
  dot?: boolean;
  /** What to do next, as a button at the end. It does the same as tapping the row. */
  button?: string;
  onPress?: () => void;
};

/** One thing in a card, with an amount or an arrow at its end. */
export function ListRow({ title, text, value, valueColor, state, color, face, start, ticked, opens, dot, button, onPress }: ListRowProps) {
  const colors = useColors();
  return (
    <Pressable
      accessible
      accessibilityRole={!onPress ? undefined : ticked === undefined ? "button" : "checkbox"}
      accessibilityState={ticked === undefined ? undefined : { checked: ticked }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: PRESSED }]}
    >
      {ticked === undefined ? null : <View style={[styles.box, ticked ? { backgroundColor: colors.brand, borderColor: colors.brand } : { borderColor: onPress ? colors.bar : colors.line }]}>{ticked ? <Tick color={colors.onAccent} /> : null}</View>}
      {face ? <Face name={face.name} photo={face.photo} size={46} /> : null}
      {start}
      <View style={styles.value}>
        <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: "500", color: color ?? colors.ink }}>{title}</Text>
        {text ? <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{text}</Text> : null}
      </View>
      {value ? (
        <View style={{ alignItems: "flex-end", gap: 2 }}>
          <Text style={{ fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"], color: valueColor ?? colors.ink }}>{value}</Text>
          {state ? <Text style={{ fontSize: 13, color: colors.soft }}>{state}</Text> : null}
        </View>
      ) : null}
      {dot ? <View accessibilityLabel="New" style={[styles.dot, { backgroundColor: colors.brand }]} /> : null}
      {button && onPress ? <SmallButton filled label={button} onPress={onPress} /> : null}
      {opens ? <Forward color={colors.mine} /> : null}
    </Pressable>
  );
}

/** A row with a switch. The whole row can be pressed. */
export function ToggleRow({ title, text, start, value, disabled, onChange }: { title: string; text?: string; /** In front of the words. */ start?: ReactNode; value: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => {
        feel.tick();
        onChange(!value);
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: PRESSED }]}
    >
      {start}
      <View style={styles.value}>
        <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: "500", color: disabled ? colors.soft : colors.ink }}>{title}</Text>
        {text ? <Text style={{ fontSize: 14, lineHeight: 19, color: colors.soft }}>{text}</Text> : null}
      </View>
      <Toggle on={value} />
    </Pressable>
  );
}

const PRESSED = "rgba(232, 85, 0, 0.08)";

const styles = StyleSheet.create({
  title: { paddingHorizontal: 6, fontSize: 20, fontWeight: "700", letterSpacing: -0.2 },
  help: { paddingHorizontal: 8, fontSize: 14, lineHeight: 20 },
  card: { borderRadius: 26, overflow: "hidden" },
  line: { height: 1, marginLeft: 20 },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 11 },
  label: { width: 104, fontSize: 15 },
  value: { flex: 1, gap: 1 },
  text: { minHeight: 36, padding: 0, fontSize: 17, fontWeight: "500" },
  dot: { width: 9, height: 9, borderRadius: 5 },
  box: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
