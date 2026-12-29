import { t as tr, locale } from "../i18n";
export const MAX_MINOR = 1_000_000_000_000;
export function parseMoney(raw: string): number {
  const normalized = raw
    .replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace("٫", ".")
    .trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new Error(tr("m597"));
  const [whole, fraction = ""] = normalized.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount) || amount > MAX_MINOR)
    throw new Error(tr("m598"));
  return amount;
}
export function money(minor: number | bigint): string {
  const value = BigInt(minor),
    negative = value < 0n,
    abs = negative ? -value : value;
  const whole = abs / 100n;
  const parts = new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "EGP",
  }).formatToParts(negative ? (whole === 0n ? -0 : -whole) : whole);
  const fraction = new Intl.NumberFormat(locale(), {
    minimumIntegerDigits: 2,
    useGrouping: false,
  }).format(abs % 100n);
  // Whole pounds read cleaner without ".00"; piasters are shown when present.
  const whole_only = abs % 100n === 0n;
  return parts
    .filter(
      (p) => !(whole_only && (p.type === "decimal" || p.type === "fraction")),
    )
    .map((p) =>
      p.type === "fraction"
        ? fraction
        : p.type === "currency"
          ? p.value.replace(/\.$/, "")
          : p.value,
    )
    .join("");
}
