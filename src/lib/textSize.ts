import { useSyncExternalStore } from "react";
export const TEXT_SIZE_KEY = "my-money:text-size";
export const TEXT_SIZES = ["normal", "large", "extra-large"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export function parseTextSize(value: unknown): TextSize {
  return TEXT_SIZES.includes(value as TextSize) ? (value as TextSize) : "large";
}
function read(): TextSize {
  try {
    return parseTextSize(localStorage.getItem(TEXT_SIZE_KEY));
  } catch {
    return "large";
  }
}
let current = read();
const listeners = new Set<() => void>();
export function getTextSize() {
  return current;
}
export function applyTextSize() {
  if (typeof document !== "undefined")
    document.documentElement.dataset.textSize = current;
}
export function setTextSize(value: TextSize) {
  current = parseTextSize(value);
  applyTextSize();
  try {
    localStorage.setItem(TEXT_SIZE_KEY, current);
  } catch {
    /* Readability also works when preference storage is unavailable. */
  }
  listeners.forEach((fn) => fn());
}
export function useTextSize() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getTextSize,
    () => "large" as TextSize,
  );
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.key === TEXT_SIZE_KEY || event.key === null) {
      current = read();
      applyTextSize();
      listeners.forEach((fn) => fn());
    }
  });
