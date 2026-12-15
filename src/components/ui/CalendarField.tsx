import { useState } from "react";
import { locale, t } from "../../lib/i18n";
export function monthlyDate(month: string, day: number) {
  const [year, m] = month.slice(0, 7).split("-").map(Number);
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${month.slice(0, 7)}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
export function monthDistance(from: string, to: string) {
  const [a, b] = from.split("-").map(Number),
    [c, d] = to.split("-").map(Number);
  return (c - a) * 12 + d - b;
}
/** Uses the system calendar, including VoiceOver and the native iOS date picker. */
export function CalendarField({
  label,
  name,
  defaultValue = "",
  nominalDay,
  required,
  max,
  min,
  readOnly,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  nominalDay?: number;
  required?: boolean;
  max?: string;
  min?: string;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(defaultValue),
    [changed, setChanged] = useState(false);
  const weekday = value
    ? new Intl.DateTimeFormat(locale(), {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(value + "T12:00:00Z"))
    : "";
  return (
    <label className="calendar-field">
      {label}
      <input
        type="date"
        aria-label={label}
        name={name}
        value={value}
        required={required}
        max={max}
        min={min}
        readOnly={readOnly}
        onChange={(e) => {
          setValue(e.target.value);
          setChanged(true);
        }}
      />
      {weekday && <span className="small muted">{weekday}</span>}
      {nominalDay != null && (
        <>
          <input
            type="hidden"
            name={`${name}_nominal_day`}
            value={changed ? Number(value.slice(8, 10)) : nominalDay}
          />
          <span className="small muted">{t("calendarClamp")}</span>
        </>
      )}
    </label>
  );
}
