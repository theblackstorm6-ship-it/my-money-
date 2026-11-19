import { usePwaExperience, setAllowPinch } from "../../lib/pwaExperience";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { NotesContext } from "../../components/ui/ItemNotes";
import { useTextSize, setTextSize, TEXT_SIZES } from "../../lib/textSize";
import {
  t as tr,
  useLanguage,
  setLanguage,
  locale,
  formatDate,
} from "../../lib/i18n";
import {
  defaultPaymentChannel,
  savePaymentChannel,
  type PaymentChannel,
} from "../../lib/financial/preferences";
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
  const { standalone, allowPinch } = usePwaExperience();
  const language = useLanguage();
  const textSize = useTextSize();
  const [defaultChannel, setDefaultChannel] = useState(defaultPaymentChannel);
  const [tab, setTab] = useState(() => {
      try {
        const v = localStorage.getItem("my-money:tab");
        return [
          "home",
          "income",
          "budget",
          "cards",
          "wishlist",
          "settings",
        ].includes(v ?? "")
          ? v!
          : "home";
      } catch {
        return "home";
      }
    }),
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
  useEffect(() => {
    try {
      localStorage.setItem("my-money:tab", tab);
    } catch {}
  }, [tab]);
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
    if (window.confirm(tr("m460")))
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
    <NotesContext.Provider
      value={{
        notes: salary.data?.notes ?? [],
        userId: session.user.id,
        month,
        ready: salary.data?.notes_version === 10,
        edit: (target) => setIntent({ type: "notes_edit", noteTarget: target }),
      }}
    >
      <div className="app salary-app">
        <header className="salary-header">
          <button
            className="brand quiet"
            onClick={() => {
              setTab("home");
              setIntent(null);
            }}
          >
            <span className="logo">{tr("m005")}</span>
            <span>
              {tr("m006")}
              <small>{tr("tagline")}</small>
            </span>
          </button>
          <div className="header-actions">
            <button
              className="icon-button"
              aria-label={tr("m461")}
              onClick={() => setNotifications((v) => !v)}
            >
              <Icon name="bell" />
              {(salary.data?.notifications.length ?? 0) +
                (salary.data?.overdue.length ?? 0) >
                0 && <i className="notification-dot" />}
            </button>
            <button
              className="icon-button"
              aria-label={tr("m462")}
              onClick={() => setTab("settings")}
            >
              <Icon name="settings" />
            </button>
          </div>
        </header>
        {!online && (
          <p role="status" className="notice">
            {tr("m463")}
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
                  {tab === "home" ? tr("m464") : tr("m465")}
                </span>
                <h2>
                  {new Intl.DateTimeFormat(locale(), {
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
          {salary.data && salary.data.ux_version !== 9 && (
            <p role="alert" className="notice">
              {tr("newMigration")}
            </p>
          )}
          {salary.error && (
            <button onClick={() => void salary.reload()}>{tr("m467")}</button>
          )}
          {notifications && (
            <section className="panel notification-panel">
              <h2>{tr("m461")}</h2>
              <p className="muted">{tr("m468")}</p>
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
                    <small>{formatDate(n.due_date)}</small>
                  </span>
                  <b>{M(n.remaining_minor)}</b>
                </button>
              ))}
              {!salary.data?.notifications.length &&
                !salary.data?.overdue.length && <p>{tr("m469")}</p>}
            </section>
          )}
          {tab === "settings" ? (
            <>
              <div className="section-intro">
                <div>
                  <h1>{tr("m470")}</h1>
                  <p>{tr("m471")}</p>
                </div>
              </div>
              <section className="panel">
                <label>
                  {tr("m472")}
                  <select
                    aria-label={tr("m472")}
                    value={theme}
                    onChange={(e) => onTheme(e.target.value)}
                  >
                    <option value="system">{tr("system")}</option>
                    <option value="light">{tr("m473")}</option>
                    <option value="dark">{tr("m474")}</option>
                  </select>
                </label>
                {standalone && (
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={allowPinch}
                      onChange={(e) => setAllowPinch(e.target.checked)}
                      aria-label={tr("allowPinchZoom")}
                    />
                    <span>
                      {tr("allowPinchZoom")}
                      <small>{tr("allowPinchZoomHint")}</small>
                    </span>
                  </label>
                )}
                <label>
                  {tr("textSize")}
                  <select
                    aria-label={tr("textSize")}
                    value={textSize}
                    onChange={(e) =>
                      setTextSize(e.target.value as typeof textSize)
                    }
                  >
                    {TEXT_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {tr(
                          size === "normal"
                            ? "textNormal"
                            : size === "large"
                              ? "textLarge"
                              : "textExtraLarge",
                        )}
                      </option>
                    ))}
                  </select>
                  <small>{tr("textSizeHint")}</small>
                </label>
                <label>
                  {tr("language")}
                  <select
                    aria-label={tr("language")}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as "ar" | "en")}
                  >
                    <option value="ar">{tr("arabicLanguage")}</option>
                    <option value="en">English</option>
                  </select>
                </label>
                <label>
                  {tr("defaultMethod")}
                  <select
                    aria-label={tr("defaultMethod")}
                    value={defaultChannel}
                    onChange={(e) => {
                      const v = e.target.value as PaymentChannel;
                      setDefaultChannel(v);
                      savePaymentChannel(v);
                    }}
                  >
                    {(["cash", "debit", "bank", "split"] as const).map((v) => (
                      <option key={v} value={v}>
                        {tr(v)}
                      </option>
                    ))}
                  </select>
                </label>
                <p>EGP · Africa/Cairo</p>
                <button onClick={() => setTab("income")}>{tr("m137")}</button>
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
                  {tr("m475")}
                </label>
                <button onClick={() => setTab("cards")}>{tr("m476")}</button>
                <button onClick={() => setIntent({ type: "account" })}>
                  {tr("m477")}
                </button>
                <button
                  className="quiet"
                  onClick={async () => {
                    const r = await supabase!.auth.signOut();
                    if (r.error) setNotice(tr("m478"));
                  }}
                >
                  {tr("m479")}
                </button>
              </section>
              <section className="panel">
                <h2>{tr("m480")}</h2>
                <p>{tr("m481")}</p>
                {salary.data?.credit_account_review?.length ? (
                  salary.data.credit_account_review.map((c) => (
                    <div className="due-line" key={c.id}>
                      <div>
                        <strong>{c.name}</strong>
                        <small>
                          {c.configured ? tr("m482") : tr("m483")} ·{" "}
                          {c.created_at.slice(0, 10)} {tr("m484")}{" "}
                          {M(c.opening_minor)}
                        </small>
                        <small>
                          {tr("m485")} {M(c.balance_minor)}
                        </small>
                      </div>
                      {c.archived ? (
                        <button
                          disabled={command.busy}
                          onClick={() =>
                            void command.run("card_restore", { card_id: c.id })
                          }
                        >
                          {tr("m486")}
                        </button>
                      ) : (
                        <button
                          className="quiet danger"
                          disabled={command.busy}
                          onClick={() => {
                            if (window.confirm(tr("m487")))
                              void command.run("card_archive", {
                                card_id: c.id,
                              });
                          }}
                        >
                          {tr("m488")}
                        </button>
                      )}
                    </div>
                  ))
                ) : (
                  <p>{tr("m489")}</p>
                )}
              </section>
              <DataTools onRefresh={refresh} />
              {legacy && (
                <section className="panel">
                  <h2>{tr("m490")}</h2>
                  <p>{tr("m491")}</p>
                  <button
                    onClick={() =>
                      download("my-money-browser-forecast-review.json", legacy)
                    }
                  >
                    {tr("m492")}
                  </button>
                </section>
              )}
              <details className="panel">
                <summary>{tr("m493")}</summary>
                <p>{tr("m494")}</p>
                <button onClick={() => setIntent({ type: "transaction" })}>
                  {tr("m495")}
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
                    if (window.confirm(tr("m496")))
                      void command.run("journal_cancel", { id: t.id });
                  }}
                />
                <section className="panel">
                  <h2>{tr("m497")}</h2>
                  <p>{tr("m498")}</p>
                  {salary.data?.legacy_contracts?.map((c) => (
                    <div className="due-line" key={c.id}>
                      <strong>{c.title}</strong>
                      <ItemNotes entity="obligation" id={c.id} />
                      <ManagementActions
                        busy={command.busy}
                        onEdit={() =>
                          setIntent({
                            type: "legacy_contract_edit",
                            contract: c,
                          })
                        }
                        onDelete={() => {
                          if (window.confirm(tr("m499")))
                            void command.run("legacy_contract_cancel", {
                              id: c.id,
                            });
                        }}
                        onCancel={() => {
                          if (window.confirm(tr("m500")))
                            void command.run("legacy_contract_cancel", {
                              id: c.id,
                            });
                        }}
                        onStop={() => {
                          if (window.confirm(tr("m501")))
                            void command.run("legacy_contract_stop", {
                              id: c.id,
                              month: month + "-01",
                            });
                        }}
                        stopLabel={tr("m210")}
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
              {tr("m502")}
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
        <footer>{tr("m019")}</footer>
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
    </NotesContext.Provider>
  );
}
