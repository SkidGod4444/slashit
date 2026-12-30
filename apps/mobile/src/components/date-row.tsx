import { formatDateTime } from "../lib/format";
import { Row } from "./card";
import { DatePicker } from "./date-picker";
import { Press } from "./motion";
import { present } from "./overlay";
import { Text } from "./text";
import { useColors } from "./theme";

/** Asks for a day and a time. */
export const openCalendar = (start: Date, onPick: (date: Date) => void) =>
  present((close) => (
    <DatePicker
      start={start}
      onCancel={close}
      onPick={(date) => {
        onPick(date);
        close();
      }}
    />
  ));

/** The day and time of a payment. Tapping it opens the calendar. */
export function DateRow({ value, onChange }: { value: Date | null; onChange: (date: Date) => void }) {
  const colors = useColors();
  const text = value ? formatDateTime(value) : "Set it, or skip for today";
  return (
    <Press accessibilityLabel={`Date: ${text}`} onPress={() => openCalendar(value ?? new Date(), onChange)}>
      <Row label="Date">
        <Text style={{ fontSize: 17, fontWeight: "500", color: value ? colors.ink : colors.accent }}>{text}</Text>
      </Row>
    </Press>
  );
}
