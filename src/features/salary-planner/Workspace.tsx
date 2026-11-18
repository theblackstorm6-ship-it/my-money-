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
import { ManagementActions } from "./RecordActions";
import { Income } from "./Income";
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
  const [cardsHiddenDraft, setCardsHiddenDraft] = useState<boolean | null>(
    null,
  );
  const finance = useFinance(session.user.id),
    salary = useSalary(month, finance.revision + version);
  const refresh = async () => {
    setVersion((v) => v + 1);
    await finance.reload();
  };
  const command = useCommand("salary_command", refresh);
  useEffect(() => {
    setCardsHiddenDraft(null);
  }, [salary.data?.cards_hidden]);
  const cardsHidden = cardsHiddenDraft ?? salary.data?.cards_hidden ?? false;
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
        {salary.data && salary.data.ux_version !== 8 && (
          <p role="alert" className="notice">
            شاشات الإدارة الجديدة تتطلب migration 008 بعد 007. لا تعِد تشغيل
            migration 006.
          </p>
        )}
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
              <button onClick={() => setTab("income")}>الدخل والراتب</button>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={cardsHidden}
                  disabled={command.busy || !salary.data}
                  onChange={(e) => {
                    const hidden = e.target.checked;
                    setCardsHiddenDraft(hidden);
                    void command
                      .run("cards_visibility", { hidden })
                      .then((ok) => {
                        if (!ok) setCardsHiddenDraft(null);
                      });
                  }}
                />
                إخفاء البطاقات من التنقل الرئيسي
              </label>
              <button onClick={() => setTab("cards")}>
                إدارة البطاقات الاختيارية
              </button>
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
            <section className="panel">
              <h2>مراجعة سجلات البطاقات الموجودة</h2>
              <p>
                هذه بيانات فعلية من حساباتك السابقة؛ لا ينشئ التطبيق بطاقات أو
                أرصدة تجريبية تلقائياً. الإخفاء لا يلغي ديناً حقيقياً أو يغيّر
                توقعات السداد.
              </p>
              {salary.data?.credit_account_review?.length ? (
                salary.data.credit_account_review.map((c) => (
                  <div className="due-line" key={c.id}>
                    <div>
                      <strong>{c.name}</strong>
                      <small>
                        {c.configured ? "مضبوطة يدوياً" : "حساب سابق غير مضبوط"}{" "}
                        · {c.created_at.slice(0, 10)} · رصيد افتتاحي{" "}
                        {M(c.opening_minor)}
                      </small>
                      <small>الرصيد الفعلي {M(c.balance_minor)}</small>
                    </div>
                    {c.archived ? (
                      <button
                        disabled={command.busy}
                        onClick={() =>
                          void command.run("card_restore", { card_id: c.id })
                        }
                      >
                        استعادة البطاقة
                      </button>
                    ) : (
                      <button
                        className="quiet danger"
                        disabled={command.busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              "إغلاق هذا الحساب؟ لا يُسمح بذلك مع أي رصيد أو التزام قائم.",
                            )
                          )
                            void command.run("card_archive", { card_id: c.id });
                        }}
                      >
                        إغلاق / حذف
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p>لا توجد حسابات بطاقات.</p>
              )}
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
                reversedIds={salary.data?.reversed_journal_ids}
                linkedIds={salary.data?.linked_journal_ids}
                onEdit={(t) =>
                  setIntent({ type: "journal_edit", transaction: t })
                }
                onCancel={(t) => {
                  if (
                    window.confirm(
                      "عكس هذا القيد المستقل مع الاحتفاظ بتاريخه؟ القيود المرتبطة تُدار من مصدرها.",
                    )
                  )
                    void command.run("journal_cancel", { id: t.id });
                }}
              />
              <section className="panel">
                <h2>تصحيح العقود والأقساط السابقة</h2>
                <p>
                  يلزم عكس مدفوعات العقد أو فك ربطه بالبطاقة قبل تعديل أصله؛
                  تُحفظ جميع القيود السابقة.
                </p>
                {salary.data?.legacy_contracts?.map((c) => (
                  <div className="due-line" key={c.id}>
                    <strong>{c.title}</strong>
                    <ManagementActions
                      busy={command.busy}
                      onEdit={() =>
                        setIntent({ type: "legacy_contract_edit", contract: c })
                      }
                      onDelete={() => {
                        if (
                          window.confirm(
                            "حذف عقد أنشئ بالخطأ؟ لا تُمحى مدفوعات مؤكدة؛ استخدم إيقاف المتبقي إذا أُلغي فعلاً.",
                          )
                        )
                          void command.run("legacy_contract_cancel", {
                            id: c.id,
                          });
                      }}
                      onCancel={() => {
                        if (
                          window.confirm(
                            "إلغاء العقد غير المؤكد بقيد عكسي مع حفظ التاريخ؟",
                          )
                        )
                          void command.run("legacy_contract_cancel", {
                            id: c.id,
                          });
                      }}
                      onStop={() => {
                        if (
                          window.confirm(
                            "إيقاف المتبقي من الشهر المختار؟ للقسط الفعلي يجب أن يكون المتبقي أُلغي أو رُدّ فعلاً؛ سيُسجل تصحيح للمديونية مع حفظ المدفوعات. الدين الآخر القائم يجب تسويته أولاً.",
                          )
                        )
                          void command.run("legacy_contract_stop", {
                            id: c.id,
                            month: month + "-01",
                          });
                      }}
                      stopLabel="إيقاف المتبقي"
                    />
                  </div>
                ))}
              </section>
              <Obligations
                key={version}
                accounts={finance.accounts.filter(
                  (a) => a.kind !== "credit_card",
                )}
                onRefresh={refresh}
              />
              <Reports refreshToken={version} />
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
                onIncome={() => setTab("income")}
                onSettings={() => setTab("settings")}
              />
            )}{" "}
            {tab === "income" && (
              <Income
                data={salary.data}
                month={month}
                onAdd={setIntent}
                onDone={refresh}
                onReverse={reverse}
              />
            )}
            {tab === "budget" && (
              <Budget
                data={salary.data}
                onAdd={setIntent}
                onReverse={reverse}
                onMonth={setMonth}
                onDone={refresh}
                month={month}
              />
            )}{" "}
            {tab === "cards" && (
              <Cards
                data={salary.data}
                accounts={finance.accounts}
                onAdd={setIntent}
                revision={finance.revision + version}
                onDone={refresh}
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
        cardsHidden={cardsHidden}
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
