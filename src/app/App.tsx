import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase/client";
import { useFinance } from "../hooks/useFinance";
import { money } from "../lib/financial/money";
import { Empty, ErrorMessage } from "../components/ui/State";
import { TransactionHistory } from "../features/transactions/TransactionHistory";
import { BottomNav } from "../components/layout/BottomNav";
import { AccountList } from "../features/accounts/AccountList";
import { TransactionForm } from "../features/transactions/TransactionForm";
import { Planner } from "../features/monthly-planner/Planner";
import { SalaryForecast } from "../features/monthly-planner/SalaryForecast";
import { Obligations } from "../features/debts/Obligations";
import { Reports } from "../features/reports/Reports";
import { RecoveryBanner } from "../components/ui/RecoveryBanner";
import { DataTools } from "../features/settings/DataTools";
const tabs = [
  ["forecast", "◈", "المرتب القادم"],
  ["home", "⌂", "الحسابات الحالية"],
  ["planner", "▦", "المخطط"],
  ["transactions", "⇄", "المعاملات"],
  ["accounts", "▤", "الحسابات"],
  ["reports", "◴", "التقارير"],
];
export function App() {
  const [session, setSession] = useState<Session | null>(null),
    [authLoading, setAuthLoading] = useState(true),
    [tab, setTab] = useState("forecast"),
    [form, setForm] = useState<"account" | "transaction" | null>(null),
    [authError, setAuthError] = useState(""),
    [signing, setSigning] = useState(false),
    [online, setOnline] = useState(navigator.onLine);
  const [theme, setTheme] = useState(
    () => localStorage.getItem("theme") ?? "light",
  );
  const { accounts, transactions, loading, error, reload, revision } =
    useFinance(session?.user.id);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (error) setAuthError("تعذر استعادة الجلسة");
        setSession(data.session);
        setAuthLoading(false);
      })
      .catch(() => {
        setAuthError("تعذر استعادة الجلسة");
        setAuthLoading(false);
      });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_OUT") setForm(null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSigning(true);
    setAuthError("");
    const f = new FormData(e.currentTarget);
    try {
      const result = await supabase!.auth.signInWithPassword({
        email: String(f.get("email")),
        password: String(f.get("password")),
      });
      if (result.error)
        setAuthError("تعذر تسجيل الدخول. تحقق من بياناتك واتصالك.");
    } catch {
      setAuthError("تعذر الاتصال بالخادم");
    } finally {
      setSigning(false);
    }
  }
  const history = (
    <TransactionHistory accounts={accounts} transactions={transactions} />
  );
  return (
    <div className="app">
      <header>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setTab("forecast");
            setForm(null);
          }}
        >
          <span className="logo">م</span>
          <div>
            أموالي<small>MY MONEY</small>
          </div>
        </a>
        {session && (
          <button
            className="icon-button"
            aria-label="الإعدادات"
            onClick={() => {
              setTab("settings");
              setForm(null);
            }}
          >
            ⚙
          </button>
        )}
      </header>
      {!online && (
        <p role="status" className="notice">
          أنت غير متصل. يلزم الاتصال لعرض الأرصدة وتسجيل المعاملات.
        </p>
      )}
      <main>
        {authLoading ? (
          <p role="status">جارٍ التحميل…</p>
        ) : !supabase ? (
          <section className="panel setup">
            <span className="eyebrow">MY MONEY · المرحلة الأولى</span>
            <h1>بداية منظمة لأموالك.</h1>
            <p>أضف إعدادات Supabase لتسجيل الدخول إلى حسابك الخاص.</p>
            <ErrorMessage>
              لم يتم إعداد الاتصال. اتبع README وأضف متغيرات البيئة ثم أعد تشغيل
              التطبيق.
            </ErrorMessage>
          </section>
        ) : !session ? (
          <section className="panel login">
            <span className="eyebrow">مساحتك المالية الخاصة</span>
            <h1>أهلاً بك في أموالي</h1>
            <p className="muted">كل حساباتك، في مكان واحد.</p>
            <form onSubmit={signIn}>
              <label>
                البريد الإلكتروني
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  dir="ltr"
                  required
                />
              </label>
              <label>
                كلمة المرور
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              {authError && <ErrorMessage>{authError}</ErrorMessage>}
              <button className="primary" disabled={signing}>
                {signing ? "جارٍ الدخول…" : "تسجيل الدخول"}
              </button>
            </form>
            <p className="small muted">الدخول متاح لصاحب الحساب المعتمد فقط.</p>
          </section>
        ) : (
          <>
            <RecoveryBanner
              userId={session.user.id}
              onResolved={async () => {
                setForm(null);
                setTab("forecast");
                await reload();
              }}
            />
            <div className="page-title">
              <div>
                <span className="eyebrow">
                  {new Intl.DateTimeFormat("ar-EG", {
                    month: "long",
                    year: "numeric",
                    timeZone: "Africa/Cairo",
                  }).format(new Date())}
                </span>
                <h1>
                  {tab === "settings"
                    ? "الإعدادات"
                    : tabs.find((t) => t[0] === tab)?.[2]}
                </h1>
              </div>
              <span className="private-badge">◈ خاص وآمن</span>
            </div>
            {error && (
              <>
                <ErrorMessage>{error}</ErrorMessage>
                <button onClick={() => void reload()}>إعادة المحاولة</button>
              </>
            )}
            {loading ? (
              <p role="status" className="panel">
                جارٍ تحديث البيانات…
              </p>
            ) : form ? (
              <TransactionForm
                key={form}
                accounts={accounts}
                opening={form === "account"}
                onCancel={() => setForm(null)}
                onDone={async () => {
                  setForm(null);
                  await reload();
                }}
              />
            ) : (
              <>
                {tab === "forecast" && <SalaryForecast accounts={accounts} />}
                {tab === "home" && (
                  <>
                    <section className="balance-card">
                      <span>إجمالي الأصول النقدية</span>
                      <h2>
                        {error || !online
                          ? "—"
                          : money(
                              accounts
                                .filter((a) => a.kind !== "credit_card")
                                .reduce((sum, a) => sum + a.balance_minor, 0n),
                            )}
                      </h2>
                      <div className="balance-foot">
                        <span>جنيه مصري · EGP</span>
                        <span>رصيد مُرحّل من دفتر الأستاذ</span>
                      </div>
                    </section>
                    <div className="actions">
                      <button
                        className="primary"
                        disabled={!online || !!error || !accounts.length}
                        onClick={() => setForm("transaction")}
                      >
                        ＋ تسجيل معاملة
                      </button>
                      <button
                        disabled={!online || !!error}
                        onClick={() => setForm("account")}
                      >
                        ＋ حساب جديد
                      </button>
                    </div>
                    {!accounts.length && !error && (
                      <Empty>
                        ابدأ بإضافة حساب نقدي أو بنكي ورصيده الافتتاحي.
                      </Empty>
                    )}
                    {!error && <Reports compact refreshToken={revision} />}
                    {!error && history}
                  </>
                )}
                {tab === "accounts" && (
                  <>
                    <div className="section-head">
                      <p className="muted">أرصدة مؤكدة من دفتر الأستاذ</p>
                      <button
                        disabled={!online || !!error}
                        onClick={() => setForm("account")}
                      >
                        ＋ حساب جديد
                      </button>
                    </div>
                    {!error &&
                      (accounts.length ? (
                        <AccountList accounts={accounts} online={online} />
                      ) : (
                        <Empty>لا توجد حسابات بعد.</Empty>
                      ))}
                  </>
                )}
                {tab === "accounts" && (
                  <Obligations accounts={accounts} onRefresh={reload} />
                )}
                {tab === "transactions" && (
                  <>
                    <div className="actions">
                      <button
                        className="primary"
                        disabled={!online || !!error || !accounts.length}
                        onClick={() => setForm("transaction")}
                      >
                        ＋ تسجيل معاملة
                      </button>
                      <button onClick={() => void reload()}>تحديث</button>
                    </div>
                    {!error && history}
                  </>
                )}
                {tab === "planner" && (
                  <Planner accounts={accounts} onRefresh={reload} />
                )}
                {tab === "reports" && <Reports />}
                {tab === "settings" && <DataTools onRefresh={reload} />}
                {tab === "settings" && (
                  <section className="panel">
                    <h2>تفضيلات التطبيق</h2>
                    <label>
                      المظهر
                      <select
                        value={theme}
                        onChange={(e) => setTheme(e.target.value)}
                      >
                        <option value="light">فاتح</option>
                        <option value="dark">داكن</option>
                      </select>
                    </label>
                    <p>العملة: الجنيه المصري (EGP)</p>
                    <p>المنطقة الزمنية: Africa/Cairo</p>
                    <p className="muted small">
                      الإصدار 2.0.0 · لا تُحفظ البيانات المالية دون اتصال. لتحديث
                      التطبيق، أغلق جميع نوافذه وافتحه من جديد بعد حفظ معاملاتك.
                    </p>
                    <button
                      onClick={async () => {
                        const { error } = await supabase!.auth.signOut();
                        if (error)
                          setAuthError("تعذر تسجيل الخروج. أعد المحاولة.");
                      }}
                    >
                      تسجيل الخروج
                    </button>
                    {authError && <ErrorMessage>{authError}</ErrorMessage>}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>
      {session && (
        <BottomNav
          active={tab}
          onChange={(id) => {
            setTab(id);
            setForm(null);
          }}
        />
      )}
      <footer>أموالك، بوضوح.</footer>
    </div>
  );
}
