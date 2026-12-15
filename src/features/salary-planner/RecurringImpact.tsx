import { Disclosure } from "../../components/ui/Disclosure";
import { t, formatMonth } from "../../lib/i18n";
export type RecurringImpactData = {
  future_versions: number;
  version: number;
  token: string;
  scope: string;
  from_month: string | null;
  through_month: string | null;
  unlimited: boolean;
  eligible: boolean;
  changed_fields: string[];
  historical_before: string;
  override_policy: string;
  protected_months: { month: string; reason: string }[];
  override_conflicts: { month: string; fields: string[] }[];
};
const fieldNames: Record<string, Parameters<typeof t>[0]> = {
  title: "itemName",
  amount_minor: "m052",
  category: "selectedIconCategory",
  emoji: "icon",
  method: "m381",
  card_id: "m336",
  payment_channel: "m381",
  cash_share_minor: "cashPart",
  periods: "m385",
  due_day: "dueDate",
  essential: "m380",
  recurring: "m379",
  notes: "notesOptional",
};
export function RecurringImpact({ preview }: { preview: RecurringImpactData }) {
  return (
    <section
      className="notice recurring-impact"
      aria-label={t("rsPreview")}
      aria-live="polite"
    >
      <h3>{t("rsPreview")}</h3>
      <p>
        {preview.from_month
          ? t(
              preview.scope === "month"
                ? "rsMonthRange"
                : preview.unlimited
                  ? "rsOpenRange"
                  : "rsBoundedRange",
              {
                from: formatMonth(preview.from_month),
                to: preview.through_month
                  ? formatMonth(preview.through_month)
                  : "",
              },
            )
          : t("rsNoEligible")}
      </p>
      <Disclosure>
        <p>
          {t("rsHistory", { month: formatMonth(preview.historical_before) })}
        </p>
        <p>{t("rsVersions", { count: preview.future_versions ?? 0 })}</p>
        <p>
          {t("rsFields")}:{" "}
          {preview.changed_fields.length
            ? preview.changed_fields
                .map((f) => t(fieldNames[f] ?? "descriptionName"))
                .join(" · ")
            : t("rsNoChanges")}
        </p>
        <p>
          {t(
            preview.override_policy === "keep"
              ? "rsKeepExplanation"
              : "rsReplaceExplanation",
          )}
        </p>
      </Disclosure>
      {!preview.eligible && <p>{t("rsNoEligible")}</p>}
      <details>
        <summary>
          {t("rsExceptions", { count: preview.protected_months.length })}
        </summary>
        {preview.protected_months.map((p) => (
          <p key={p.month}>
            {formatMonth(p.month)} —{" "}
            {t(
              (
                {
                  paid: "rsPaid",
                  history: "rsHistoric",
                  completed: "rsCompleted",
                  cancelled: "rsCancelled",
                  stopped: "rsStopped",
                } as const
              )[p.reason as "paid"] ?? "rsPaid",
            )}
          </p>
        ))}
      </details>
      <details>
        <summary>
          {t("rsConflicts", { count: preview.override_conflicts.length })}
        </summary>
        {preview.override_conflicts.map((p, n) => (
          <p key={p.month + n}>
            {formatMonth(p.month)}:{" "}
            {p.fields
              .map((f) => t(fieldNames[f] ?? "descriptionName"))
              .join(" · ")}
          </p>
        ))}
      </details>
    </section>
  );
}
