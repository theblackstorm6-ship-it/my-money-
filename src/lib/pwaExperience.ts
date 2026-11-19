import { useSyncExternalStore } from "react";
const preferenceKey = "my-money:allow-pinch-zoom";
const listeners = new Set<() => void>();
function readPreference() {
  try {
    return localStorage.getItem(preferenceKey) === "true";
  } catch {
    return false;
  }
}
let allowPinch = readPreference();
export function isStandalone() {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true)
  );
}
function snapshot() {
  return `${isStandalone()}:${allowPinch}`;
}
function apply() {
  document.documentElement.dataset.appMode = isStandalone()
    ? "standalone"
    : "browser";
  document.documentElement.dataset.allowPinch = String(allowPinch);
  listeners.forEach((fn) => fn());
}
export function setAllowPinch(value: boolean) {
  allowPinch = value;
  try {
    localStorage.setItem(preferenceKey, String(value));
  } catch {
    /* Device preference is optional. */
  }
  apply();
}
export function usePwaExperience() {
  const state = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    snapshot,
    () => "false:false",
  );
  return {
    standalone: state.startsWith("true:"),
    allowPinch: state.endsWith(":true"),
  };
}
export function initializePwaExperience() {
  apply();
  window
    .matchMedia("(display-mode: standalone)")
    .addEventListener("change", apply);
  window.addEventListener("storage", (e) => {
    if (e.key === preferenceKey || e.key === null) {
      allowPinch = readPreference();
      apply();
    }
  });
  const viewport = window.visualViewport;
  let frame = 0;
  let fullHeight = viewport?.height ?? window.innerHeight;
  const updateViewport = () => {
    frame = 0;
    // Intentional page magnification must not trigger keyboard reflow or hide navigation.
    if (viewport && Math.abs(viewport.scale - 1) > 0.05) return;
    const height = viewport?.height ?? window.innerHeight;
    const el = document.activeElement;
    const editing =
      el instanceof HTMLElement &&
      el.matches(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),textarea,select,[contenteditable="true"]',
      );
    if (!editing) fullHeight = height;
    const keyboard =
      editing && Math.max(fullHeight, window.innerHeight) - height > 150;
    document.documentElement.dataset.keyboardOpen = String(keyboard);
    document.documentElement.style.setProperty(
      "--visible-top",
      `${viewport?.offsetTop ?? 0}px`,
    );
    document.documentElement.style.setProperty(
      "--visible-height",
      `${height}px`,
    );
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(updateViewport);
  };
  viewport?.addEventListener("resize", schedule);
  viewport?.addEventListener("scroll", schedule);
  window.addEventListener("resize", schedule);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);
  updateViewport();
}
