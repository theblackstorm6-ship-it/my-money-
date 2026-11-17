import { nextMonth } from "../../lib/financial/forecast";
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
        aria-label="الشهر السابق"
        onClick={() => onChange(nextMonth(month, -1))}
      >
        ‹
      </button>
      <label>
        <span className="sr-only">شهر الخطة</span>
        <input
          type="month"
          aria-label="شهر الخطة"
          value={month}
          onChange={(e) => {
            if (/^\d{4}-\d{2}$/.test(e.target.value)) onChange(e.target.value);
          }}
        />
      </label>
      <button
        aria-label="الشهر التالي"
        onClick={() => onChange(nextMonth(month))}
      >
        ›
      </button>
    </div>
  );
}
