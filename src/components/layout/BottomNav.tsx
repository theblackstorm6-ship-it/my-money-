const tabs = [
  ["forecast", "◈", "المرتب"],
  ["home", "⌂", "الرصيد"],
  ["planner", "▦", "المخطط"],
  ["transactions", "⇄", "المعاملات"],
  ["accounts", "▤", "الحسابات"],
  ["reports", "◴", "التقارير"],
];
export function BottomNav({
  active,
  onChange,
}: {
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <nav aria-label="التنقل الرئيسي">
      {tabs.map(([id, icon, title]) => (
        <button
          key={id}
          aria-current={active === id ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <span aria-hidden="true">{icon}</span>
          {title}
        </button>
      ))}
    </nav>
  );
}
