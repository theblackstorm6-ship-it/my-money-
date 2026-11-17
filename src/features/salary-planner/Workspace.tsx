import { Icon } from "../../components/ui/Icon";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabase/client";
import { useFinance } from "../../hooks/useFinance";
import { useCommand } from "../../hooks/useRows";
import { nextMonth } from "../../lib/financial/forecast";
import { currentMonth } from "../../lib/financial/dates";
import { download } from "../../lib/financial/backup";
import { BottomNav } from "../../components/layout/BottomNav";
import { RecoveryBanner } from "../../components/ui/RecoveryBanner";
import { ErrorMessage } from "../../components/ui/State";
import { SalaryForecast } from "../monthly-planner/SalaryForecast";
import { DataTools } from "../settings/DataTools";
import { AccountList } from "../accounts/AccountList";
import { TransactionHistory } from "../transactions/TransactionHistory";
import { Obligations } from "../debts/Obligations";
import { Reports } from "../reports/Reports";
import { Budget } from "./Budget";
import { Cards } from "./Cards";
import { Wishlist } from "./Wishlist";
import { SmartAdd } from "./SmartAdd";
import { MonthPicker } from "./MonthPicker";
import { useSalary } from "./useSalary";
import { displayMoney as M, type SmartIntent, type PaidRow } from "./model";
export function Workspace({
  session,
  theme,
  onTheme,
  online,
}: {
  session: Session;
  theme: string;
  onTheme: (s: string) => void;
  online: boolean;
}) {
  const [tab, setTab] = useState("home"),
    [month, setMonth] = useState(() => nextMonth(currentMonth())),
    [version, setVersion] = useState(0),
    [intent, setIntent] = useState<SmartIntent | null>(null),
    [notifications, setNotifications] = useState(false),
    [notice, setNotice] = useState("");
  const finance = useFinance(session.user.id),
    salary = useSalary(month, finance.revision + version);
  const refresh = async () => {
    setVersion((v) => v + 1);
    await finance.reload();
  };
  const command = useCommand("salary_command", refresh);
  useEffect(() => {
    const listener = () => {
      if (document.visibilityState === "visible") setVersion((v) => v + 1);
    };
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  }, []);
  const reverse = (p: PaidRow) => {
    if (window.confirm("عكس هذا التأكيد مع الاحتفاظ بالسجل الأصلي؟"))
      void command.run(
        p.source === "salary"
          ? "reverse_payment"
          : p.source === "credit"
            ? "credit_cancel"
            : "reverse_legacy",
        p.source === "salary"
          ? { id: p.id }
          : p.source === "credit"
            ? { event_id: p.id }
            : { transaction_id: p.transaction_id },
      );
  };
  const legacy = (() => {
    try {
      return localStorage.getItem("my-money:salary-forecast:v1");
    } catch {
      return null;
    }
  })();
  return (
    <div className="app salary-app">
      <header className="salary-header">
        <button
          className="brand quiet"
          onClick={() => {
            setTab("home");
            setIntent(null);
          }}
        >
          <span className="logo">م</span>
          <span>
            أموالي<small>SALARY & CREDIT PLANNER</small>
          </span>
        </button>
        <div className="header-actions">
          <button
            className="icon-button"
            aria-label="تنبيهات الاستحقاق"
            onClick={() => setNotifications((v) => !v)}
          >
            <Icon name="bell" />
            {(salary.data?.notifications.length ?? 0) +
              (salary.data?.overdue.length ?? 0) >
              0 && <i className="notification-dot" />}
          </button>
          <button
            className="icon-button"
            aria-label="الإعدادات"
            onClick={() => setTab("settings")}
          >
            <Icon name="settings" />
          </button>
        </div>
      </header>
      {!online && (
        <p role="status" className="notice">
          أنت غير متصل. يلزم الاتصال للمزامنة وتأكيد العمليات.
        </p>
      )}
      <RecoveryBanner
        userId={session.user.id}
        onResolved={async () => {
          setIntent(null);
          await refresh();
        }}
      />
      <main>
        {tab !== "settings" && (
          <div className="workspace-heading">
            <div>
              <span className="eyebrow">
                {tab === "home" ? "الراتب القادم، بصورة أوضح" : "خطتك الشهرية"}
              </span>
              <h2>
                {new Intl.DateTimeFormat("ar-EG", {
                  month: "long",
                  year: "numeric",
                  timeZone: "Africa/Cairo",
                }).format(new Date(month + "-15T12:00:00Z"))}
              </h2>
            </div>
            <MonthPicker month={month} onChange={setMonth} />
          </div>
        )}
        {[salary.error, finance.error, command.error, notice]
          .filter(Boolean)
          .map((v, i) => (
            <ErrorMessage key={i}>{v}</ErrorMessage>
          ))}
        {salary.error && (
          <button onClick={() => void salary.reload()}>
            إعادة تحميل الخطة
          </button>
        )}
        {notifications && (
          <section className="panel notification-panel">
            <h2>تنبيهات الاستحقاق</h2>
            <p className="muted">تنبيهات داخل التطبيق فقط، دون ربط بالبنوك.</p>
            {[
              ...(salary.data?.notifications ?? []),
              ...(salary.data?.overdue ?? []),
            ].map((n, i) => (
              <button
                className="notification-line"
                key={i}
                onClick={() => {
                  setMonth(n.due_date.slice(0, 7));
                  setTab(n.type === "credit" ? "cards" : "budget");
                  setNotifications(false);
                }}
              >
                <span>
                  {n.title}
                  <small>{n.due_date}</small>
                </span>
                <b>{M(n.remaining_minor)}</b>
              </button>
            ))}
            {!salary.data?.notifications.length &&
              !salary.data?.overdue.length && (
                <p>لا توجد استحقاقات قريبة أو متأخرة.</p>
              )}
          </section>
        )}
        {tab === "settings" ? (
          <>
            <div className="section-intro">
              <div>
                <h1>الإعدادات والبيانات</h1>
                <p>نفس الحساب ونفس قاعدة البيانات، مع سجل مالي محفوظ.</p>
              </div>
            </div>
            <section className="panel">
              <label>
                المظهر
                <select value={theme} onChange={(e) => onTheme(e.target.value)}>
                  <option value="light">فاتح</option>
                  <option value="dark">داكن</option>
                </select>
              </label>
              <p>EGP · Africa/Cairo</p>
              <button onClick={() => setIntent({ type: "account" })}>
                إضافة حساب نقدي / بنكي
              </button>
              <button
                className="quiet"
                onClick={async () => {
                  const r = await supabase!.auth.signOut();
                  if (r.error) setNotice("تعذر تسجيل الخروج. أعد المحاولة.");
                }}
              >
                تسجيل الخروج
              </button>
            </section>
            <DataTools onRefresh={refresh} />
            {legacy && (
              <section className="panel">
                <h2>توقعات متصفح قديمة</h2>
                <p>
                  توجد بيانات من النسخة التجريبية السابقة. لم تُحذف أو تُعتمد
                  كقيود فعلية. صدّرها للمراجعة ثم أدخل المعتمد عبر الإضافة الذكية
                  للمزامنة.
                </p>
                <button
                  onClick={() =>
                    download("my-money-browser-forecast-review.json", legacy)
                  }
                >
                  تنزيل بيانات المتصفح للمراجعة
                </button>
              </section>
            )}
            <details className="panel">
              <summary>الحسابات والسجل المحاسبي السابق</summary>
              <p>
                الأقساط المرتبطة ببطاقة تُسدد من تبويب البطاقات. القيود النقدية
                المستقلة تغير الرصيد الفعلي؛ لتسوية بند في الخطة استخدم «تسجيل
                الدفع» في الميزانية.
              </p>
              <button onClick={() => setIntent({ type: "transaction" })}>
                قيد نقدي / تحويل بين الحسابات
              </button>
              <AccountList accounts={finance.accounts} online={online} />
              <TransactionHistory
                accounts={finance.accounts}
                transactions={finance.transactions}
              />
              <Obligations
                accounts={finance.accounts.filter(
                  (a) => a.kind !== "credit_card",
                )}
                onRefresh={refresh}
              />
              <Reports />
            </details>
          </>
        ) : salary.loading && !salary.data ? (
          <p className="panel" role="status">
            جارٍ حساب خطة الراتب…
          </p>
        ) : salary.data ? (
          <>
            {tab === "home" && (
              <SalaryForecast
                data={salary.data}
                onAdd={setIntent}
                onBudget={() => setTab("budget")}
              />
            )}{" "}
            {tab === "budget" && (
              <Budget
                data={salary.data}
                onAdd={setIntent}
                onReverse={reverse}
                onMonth={setMonth}
              />
            )}{" "}
            {tab === "cards" && (
              <Cards
                data={salary.data}
                accounts={finance.accounts}
                onAdd={setIntent}
                revision={finance.revision + version}
              />
            )}{" "}
            {tab === "wishlist" && (
              <Wishlist
                month={month}
                data={salary.data}
                revision={version}
                onAdd={setIntent}
                onDone={refresh}
              />
            )}
          </>
        ) : null}
      </main>
      <footer>راتبك القادم، وقرارات أهدأ.</footer>
      <BottomNav
        active={tab}
        onChange={setTab}
        onAdd={() => setIntent({ type: "obligation" })}
      />
      {intent && salary.data && (
        <SmartAdd
          key={
            intent.type +
            (intent.item?.series_id ??
              intent.profile?.card_id ??
              intent.event?.id ??
              intent.wish?.id ??
              intent.accountId ??
              "")
          }
          intent={intent}
          month={month}
          data={salary.data}
          accounts={finance.accounts}
          onDone={refresh}
          onClose={() => setIntent(null)}
        />
      )}
    </div>
  );
}
