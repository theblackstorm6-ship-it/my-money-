import { Fragment, type ReactNode } from "react";
import { splitPayments } from "../../lib/financial/payment-list";
import { t, formatNumber } from "../../lib/i18n";
import { Disclosure } from "./Disclosure";
export function UnpaidFirstList<T>({
  items,
  remaining,
  date,
  id,
  inactive,
  renderItem,
}: {
  items: readonly T[];
  remaining: (item: T) => string | number | bigint;
  date: (item: T) => string | null | undefined;
  id: (item: T) => string;
  inactive?: (item: T) => boolean;
  renderItem: (item: T) => ReactNode;
}) {
  const lists = splitPayments(items, { remaining, date, id, inactive });
  const render = (rows: T[]) =>
    rows.map((item) => <Fragment key={id(item)}>{renderItem(item)}</Fragment>);
  return (
    <>
      <div className="unpaid-items">{render(lists.unpaid)}</div>
      <Disclosure
        className="completed-payments"
        label={`${t("completedPayments")} (${formatNumber(lists.completed.length)})`}
      >
        {render(lists.completed)}
      </Disclosure>
      {!!lists.inactive.length && (
        <Disclosure className="inactive-payments" label={t("inactivePayments")}>
          {render(lists.inactive)}
        </Disclosure>
      )}
    </>
  );
}
