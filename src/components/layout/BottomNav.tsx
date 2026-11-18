import { t as tr } from "../../lib/i18n";
import { Icon } from "../ui/Icon";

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
  const tabs = [
    ["home", tr("m021")],
    ["budget", tr("m022")],
    ["cards", tr("m023")],
    ["wishlist", tr("m024")],
  ];

  return (
    <nav className="salary-nav" aria-label={tr("m025")}>
      {tabs.slice(0, 2).map(([id, title]) => (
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
      <button className="central-add" aria-label={tr("m026")} onClick={onAdd}>
        <Icon name="plus" size={30} />
      </button>
      {(cardsHidden ? [["income", tr("m027")], tabs[3]] : tabs.slice(2)).map(
        ([id, title]) => (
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
