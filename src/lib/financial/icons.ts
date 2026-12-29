// Curated Lucide 1.77.0 SVG nodes. ISC/Feather MIT attribution: docs/LUCIDE-LICENSE.txt.
// Persisted i001..i168 IDs must never be reassigned. Append new icons only.
import catalog from "./icon-catalog.json" with { type: "json" };
export const financialIcons = catalog.icons;
export const iconCategories = catalog.categories;
export const findIcon = (id: string) => financialIcons.find((i) => i.id === id);
export const normalizeSearch = (value: string) =>
  value
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .trim();
export function searchIcons(query: string, category = "") {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return financialIcons.filter(
    (icon) =>
      (!category || icon.category === category) &&
      words.every((word) =>
        normalizeSearch(
          `${icon.ar} ${icon.en} ${icon.name} ${iconCategories[icon.category as keyof typeof iconCategories].ar} ${icon.category}`,
        ).includes(word),
      ),
  );
}
export function recentIcons(): string[] {
  try {
    const list: unknown = JSON.parse(
      localStorage.getItem("my-money:recent-icons") ?? "[]",
    );
    return Array.isArray(list)
      ? [
          ...new Set(
            list.filter(
              (id): id is string => typeof id === "string" && !!findIcon(id),
            ),
          ),
        ].slice(0, 12)
      : [];
  } catch {
    return [];
  }
}
export function rememberIcon(id: string) {
  if (!findIcon(id)) return;
  try {
    localStorage.setItem(
      "my-money:recent-icons",
      JSON.stringify(
        [id, ...recentIcons().filter((i) => i !== id)].slice(0, 12),
      ),
    );
  } catch {
    /* Nonfinancial optional preference. */
  }
}
export const iconId = (name: string) =>
  financialIcons.find((i) => i.name === name)?.id ?? "budget";
