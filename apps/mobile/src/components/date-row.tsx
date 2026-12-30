import { formatDateTime } from "../lib/format";
import { Row } from "./card";
import { DatePicker } from "./date-picker";
import { Press } from "./motion";
import { present } from "./overlay";
import { Text } from "./text";
import { useColors } from "./theme";

/** The day and time of a payment. Tapping it opens the calendar. */
export function DateRow({ value, onChange }: { value: Date | null; onChange: (date: Date) => void }) {
  const colors = useColors();
  const text = value ? formatDateTime(value) : "Set it, or skip for today";
  const open = () =>
    present((close) => (
      <DatePicker
        start={value ?? new Date()}
        onCancel={close}
        onPick={(date) => {
          onChange(date);
          close();
        }}
      />
    ));
  return (
    <Press accessibilityLabel={`Date: ${text}`} onPress={open}>
      <Row label="Date">
        <Text style={{ fontSize: 17, fontWeight: "500", color: value ? colors.ink : colors.accent }}>{text}</Text>
      </Row>
    </Press>
  );
}
