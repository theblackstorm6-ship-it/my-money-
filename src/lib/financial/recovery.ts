import { supabase } from "../supabase/client";
export type PendingMutation = { key: string; rpc: string };
export const storageKey = (userId: string) => `my-money:pending:${userId}`;
export function readPending(userId: string): PendingMutation | null {
  try {
    const value = localStorage.getItem(storageKey(userId));
    if (!value) return null;
    const p = JSON.parse(value);
    return typeof p.key === "string" && typeof p.rpc === "string" ? p : null;
  } catch {
    return null;
  }
}
export async function beginMutation(key: string, rpc: string) {
  const session = await supabase?.auth.getSession();
  const uid = session?.data.session?.user.id;
  if (!uid) throw Error("يرجى تسجيل الدخول");
  const old = readPending(uid);
  if (old && old.key !== key)
    throw Error(
      "هناك عملية سابقة غير مؤكدة. استخدم «فحص العملية السابقة» قبل إنشاء عملية أخرى.",
    );
  // No amount, account, description, financial payload or authentication token is stored here.
  localStorage.setItem(storageKey(uid), JSON.stringify({ key, rpc }));
  window.dispatchEvent(new Event("money-mutation"));
  return uid;
}
export function finishMutation(uid: string, key: string) {
  if (readPending(uid)?.key === key) {
    localStorage.removeItem(storageKey(uid));
    window.dispatchEvent(new Event("money-mutation"));
  }
}
