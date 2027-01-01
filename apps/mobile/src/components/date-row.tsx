import { daysAfter, LOAN_MOST_DAYS, periodOf, periodStart } from "@slashit/core";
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

/** Asks for a day that has yet to come. Days are written as "2027-01-15". */
export const openDays = ({ start, after, label, onPick }: { start: string; after: string; label: string; onPick: (day: string) => void }) =>
  present((close) => (
    <DatePicker
      start={periodStart(start)}
      ahead={{ after: periodStart(after), last: periodStart(daysAfter(periodOf("day", new Date()), LOAN_MOST_DAYS)), label }}
      onCancel={close}
      onPick={(date) => {
        onPick(periodOf("day", date));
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
