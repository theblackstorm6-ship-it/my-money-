import { Icon } from "../ui/Icon";
const tabs = [
  ["home", "⌂", "الرئيسية"],
  ["budget", "▦", "الميزانية"],
  ["cards", "▰", "البطاقات"],
  ["wishlist", "♡", "الرغبات"],
];
export function BottomNav({
  active,
  onChange,
  onAdd,
  cardsHidden = false,
}: {
  active: string;
  cardsHidden?: boolean;
  onChange: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <nav className="salary-nav" aria-label="التنقل الرئيسي">
      {tabs.slice(0, 2).map(([id, icon, title]) => (
        <button
          key={id}
          aria-current={active === id ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <Icon
            name={
              id === "income"
                ? "income"
                : id === "budget"
                  ? "budget"
                  : id === "cards"
                    ? "card"
                    : id === "wishlist"
                      ? "wishlist"
                      : "home"
            }
          />
          {title}
        </button>
      ))}
      <button className="central-add" aria-label="إضافة ذكية" onClick={onAdd}>
        <Icon name="plus" size={30} />
      </button>
      {(cardsHidden ? [["income", "", "الدخل"], tabs[3]] : tabs.slice(2)).map(
        ([id, icon, title]) => (
          <button
            key={id}
            aria-current={active === id ? "page" : undefined}
            onClick={() => onChange(id)}
          >
            <Icon
              name={
                id === "income"
                  ? "income"
                  : id === "budget"
                    ? "budget"
                    : id === "cards"
                      ? "card"
                      : id === "wishlist"
                        ? "wishlist"
                        : "home"
              }
            />
            {title}
          </button>
        ),
      )}
    </nav>
  );
}
