import { normalizeSearch } from "./icons";
export type DuplicateCandidate = {
  id: string;
  title: string;
  amount_minor: string | number;
  month: string;
  recurring?: boolean;
  cancelled?: boolean;
};
export function likelyDuplicates(
  candidate: DuplicateCandidate,
  records: DuplicateCandidate[],
) {
  const title = normalizeSearch(candidate.title)
    .replace(/[\p{P}\s]+/gu, " ")
    .trim();
  return records.filter(
    (r) =>
      r.id !== candidate.id &&
      !r.cancelled &&
      normalizeSearch(r.title)
        .replace(/[\p{P}\s]+/gu, " ")
        .trim() === title &&
      String(r.amount_minor) === String(candidate.amount_minor) &&
      r.month.slice(0, 7) === candidate.month.slice(0, 7) &&
      !!r.recurring === !!candidate.recurring,
  );
}
