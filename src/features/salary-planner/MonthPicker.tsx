import { t as tr, formatMonth } from "../../lib/i18n";
import { nextMonth } from "../../lib/financial/forecast";
/** One localized month line; tapping it opens the native month picker. */
export function MonthPicker({
  month,
  onChange,
}: {
  month: string;
  onChange: (month: string) => void;
}) {
  return (
    <div className="month-switch">
      <button
        aria-label={tr("m298")}
        onClick={() => onChange(nextMonth(month, -1))}
      >
        ‹
      </button>
      <label className="month-pick">
        <span className="month-name" aria-hidden="true">
          {formatMonth(month)}
        </span>
        <input
          type="month"
          aria-label={tr("m299")}
          value={month}
          onChange={(e) => {
            if (/^\d{4}-\d{2}$/.test(e.target.value)) onChange(e.target.value);
          }}
        />
      </label>
      <button
        aria-label={tr("m300")}
        onClick={() => onChange(nextMonth(month))}
      >
        ›
      </button>
    </div>
  );
}
