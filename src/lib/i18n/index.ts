import { useSyncExternalStore } from "react";
import messages from "./messages.json" with { type: "json" };
export type Language = "ar" | "en";
const listeners = new Set<() => void>();
const read = (): Language => {
  try {
    return localStorage.getItem("my-money:language") === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
};
let language: Language = read();
export const locale = () => (language === "ar" ? "ar-EG" : "en-EG");
export const getLanguage = () => language;
export function t(
  key: keyof typeof messages,
  values: Record<string, string | number> = {},
): string {
  return messages[key][language].replace(/\{(\w+)\}/g, (_, name) =>
    String(values[name] ?? ""),
  );
}
export function setLanguage(value: Language) {
  language = value;
  try {
    localStorage.setItem("my-money:language", value);
  } catch {
    /* Nonfinancial preferences are optional. */
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = value;
    document.documentElement.dir = value === "ar" ? "rtl" : "ltr";
  }
  listeners.forEach((fn) => fn());
}
export function useLanguage() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    getLanguage,
    () => "ar" as Language,
  );
}
export const formatNumber = (n: number | bigint) =>
  new Intl.NumberFormat(locale()).format(n);
export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? value + "T12:00:00Z" : value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(locale(), {
        dateStyle: "medium",
        timeZone: "Africa/Cairo",
      }).format(date);
}
export function formatMonth(value: string) {
  return new Intl.DateTimeFormat(locale(), {
    month: "long",
    year: "numeric",
    timeZone: "Africa/Cairo",
  }).format(new Date(value.slice(0, 7) + "-15T12:00:00Z"));
}

// A date-only legacy value has no known time: never synthesize one for display.
export function formatRecordedTime(value?: string | null) {
  if (!value) return "—";
  if (!value.includes("T") && !value.includes(" ")) return formatDate(value);
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(locale(), {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(date);
}
