import { useCommand } from "../../hooks/useRows";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import type { Account } from "../../types";
import { Empty, ErrorMessage } from "../../components/ui/State";
import {
  displayMoney as M,
  type SalarySnapshot,
  type CreditEvent,
  type SmartIntent,
} from "./model";
const names: Record<string, string> = {
  purchase: "شراء عادي",
  installment: "شراء بالتقسيط",
  cash_advance: "سحب نقدي",
  repayment: "سداد",
  refund: "استرداد",
  opening: "تقسيط دين افتتاحي",
  correction: "تصحيح",
};
export function Cards({
  data,
  accounts,
  onAdd,
  revision,
  onDone,
}: {
  data: SalarySnapshot;
  accounts: Account[];
  onAdd: (i: SmartIntent) => void;
  revision: number;
  onDone: () => Promise<void>;
}) {
  const command = useCommand("salary_command", onDone);
  const [selected, setSelected] = useState(""),
    [events, setEvents] = useState<CreditEvent[]>([]),
    [offset, setOffset] = useState(0),
    [error, setError] = useState("");
  const card =
    data.profiles.find((c) => c.card_id === selected) ?? data.profiles[0];
  useEffect(() => {
    let live = true;
    if (!card) return;
    void (async () => {
      const r = await supabase!
        .from("credit_events")
        .select("*")
        .eq("card_id", card.card_id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 49);
      if (live) {
        if (r.error) setError("تعذر تحميل العمليات");
        else {
          setEvents(r.data ?? []);
          setError("");
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [card?.card_id, offset, revision]);
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>بطاقاتك</h1>
          <p>كل بطاقة بقواعدها. إدخال يدوي، دون ربط بنكي.</p>
        </div>
        <button onClick={() => onAdd({ type: "credit_configure" })}>
          ＋ بطاقة
        </button>
      </div>
      {accounts
        .filter(
          (a) =>
            a.kind === "credit_card" &&
            !data.archived_card_ids?.includes(a.id) &&
            !data.profiles.some((p) => p.card_id === a.id),
        )
        .map((a) => (
          <div className="notice" key={a.id}>
            <strong>{a.name}</strong>
            <p>بطاقة قائمة تحتاج إعداد دورة السداد والمتاح.</p>
            <button
              onClick={() =>
                onAdd({ type: "credit_configure", accountId: a.id })
              }
            >
              إكمال الإعداد
            </button>
          </div>
        ))}
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
      {data.profiles.length ? (
        <>
          <div className="card-selector">
            {data.profiles.map((p, i) => (
              <button
                className={
                  "bank-card card-tone-" +
                  (i % 3) +
                  (card?.card_id === p.card_id ? " selected" : "")
                }
                key={p.card_id}
                onClick={() => {
                  setSelected(p.card_id);
                  setOffset(0);
                }}
              >
                <span className="card-bank">
                  {p.bank || "بطاقة يدوية"} <span>▰</span>
                </span>
                <strong>{p.name}</strong>
                <small>المتاح الآن</small>
                <b>{M(p.available_minor)}</b>
                <span className="card-footer">
                  حد {M(p.limit_minor)}{" "}
                  <span>
                    قفل {p.statement_day} · سداد {p.due_day}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {card && (
            <>
              <div className="actions">
                <button
                  className="primary"
                  onClick={() =>
                    onAdd({ type: "credit_purchase", accountId: card.card_id })
                  }
                >
                  شراء / تقسيط
                </button>
                <button
                  onClick={() =>
                    onAdd({ type: "credit_repay", accountId: card.card_id })
                  }
                >
                  سداد البطاقة
                </button>
                <button
                  aria-label="إعدادات البطاقة"
                  onClick={() =>
                    onAdd({ type: "credit_configure", profile: card })
                  }
                >
                  ⚙
                </button>
              </div>
              <section className="panel">
                <button
                  className="quiet danger"
                  disabled={command.busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "إغلاق / حذف البطاقة من العرض النشط؟ يجب تصفية الرصيد والأقساط وإلغاء الخطط المرتبطة أولاً. يظل سجلها محفوظاً.",
                      )
                    )
                      void command.run("card_archive", {
                        card_id: card.card_id,
                      });
                  }}
                >
                  إغلاق / حذف البطاقة
                </button>
                <p className="small muted">
                  السجل المحاسبي محفوظ. لا يمكن إغلاق بطاقة برصيد أو أقساط غير
                  مسددة؛ صفِّ الرصيد الدائن أو المدين، ثم غيّر الخطط والرغبات
                  المرتبطة.
                </p>
                <h2>المديونية الحالية</h2>
                <p>
                  {BigInt(card.balance_minor) > 0n
                    ? "رصيد دائن"
                    : "مبلغ مستخدم"}
                  :{" "}
                  <strong>
                    {M(
                      BigInt(card.balance_minor) > 0n
                        ? card.balance_minor
                        : -BigInt(card.balance_minor),
                    )}
                  </strong>
                </p>
                {BigInt(card.unallocated_remaining_minor) > 0n && (
                  <div className="notice">
                    <strong>
                      دين افتتاحي غير موزع:{" "}
                      {M(card.unallocated_remaining_minor)}
                    </strong>
                    <p>
                      محتسب بتاريخ {card.opening_due}. وزّع الأقساط القائمة دون
                      تسجيل شراء جديد.
                    </p>
                    <button
                      onClick={() =>
                        onAdd({
                          type: "credit_opening",
                          accountId: card.card_id,
                        })
                      }
                    >
                      توزيع دين / قسط قائم
                    </button>
                  </div>
                )}
                <h3>دفعات الشهر المختار</h3>
                {data.credit_dues
                  .filter((d) => d.card_id === card.card_id)
                  .map((d, i) => (
                    <div className="due-line" key={d.id ?? i}>
                      <div>
                        <strong>{d.title}</strong>
                        <small>
                          {d.due_date} ·{" "}
                          {d.source === "planned" ? "توقع غير منفذ" : "مسجل"}
                        </small>
                      </div>
                      <div>
                        <b>{M(d.gross_minor)}</b>
                        <small>غير مسدد {M(d.remaining_minor)}</small>
                      </div>
                    </div>
                  ))}
              </section>
              <section className="panel">
                <h2>العمليات والتصحيحات</h2>
                {error && <ErrorMessage>{error}</ErrorMessage>}
                {events.length ? (
                  events.map((e) => (
                    <article
                      className={
                        "event-line " + (e.cancelled ? "cancelled" : "")
                      }
                      key={e.id}
                    >
                      <div>
                        <strong>{e.title}</strong>
                        <p>
                          {names[e.kind]} · {e.event_date} · {M(e.amount_minor)}
                          {e.cancelled ? " · ملغاة بقيد عكسي" : ""}
                        </p>
                      </div>
                      {!e.cancelled && (
                        <div className="row-actions">
                          {["purchase", "installment"].includes(e.kind) && (
                            <>
                              <button
                                onClick={() =>
                                  onAdd({ type: "credit_refund", event: e })
                                }
                              >
                                استرداد
                              </button>
                            </>
                          )}
                          {["purchase", "installment", "opening"].includes(
                            e.kind,
                          ) && (
                            <button
                              onClick={() =>
                                onAdd({ type: "credit_correct", event: e })
                              }
                            >
                              تصحيح الأقساط / القيمة
                            </button>
                          )}
                          {["cash_advance", "repayment", "refund"].includes(
                            e.kind,
                          ) && (
                            <button
                              onClick={() =>
                                onAdd({
                                  type:
                                    e.kind === "repayment"
                                      ? "credit_repay"
                                      : e.kind === "refund"
                                        ? "credit_refund"
                                        : "credit_advance",
                                  event: e,
                                })
                              }
                            >
                              تعديل
                            </button>
                          )}
                          {e.kind === "correction" && (
                            <button
                              onClick={async () => {
                                const r = await supabase!
                                  .from("credit_events")
                                  .select("*")
                                  .eq("id", e.reference_id!)
                                  .single();
                                if (r.error)
                                  setError("تعذر تحميل العملية الأصلية");
                                else
                                  onAdd({
                                    type: "credit_correct",
                                    event: r.data,
                                  });
                              }}
                            >
                              تعديل العملية الأصلية
                            </button>
                          )}
                          {e.kind !== "correction" && (
                            <button
                              className="quiet danger"
                              onClick={() =>
                                onAdd({ type: "credit_cancel", event: e })
                              }
                            >
                              إلغاء إدخال خاطئ
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  ))
                ) : (
                  <Empty>لا توجد عمليات مسجلة بعد.</Empty>
                )}
                <div className="actions">
                  <button
                    disabled={!offset}
                    onClick={() => setOffset((n) => Math.max(0, n - 50))}
                  >
                    الأحدث
                  </button>
                  <button
                    disabled={events.length < 50}
                    onClick={() => setOffset((n) => n + 50)}
                  >
                    عمليات أقدم
                  </button>
                </div>
              </section>
            </>
          )}
        </>
      ) : (
        <Empty>أضف أول بطاقة واضبط المتاح ودورة السداد.</Empty>
      )}
    </>
  );
}
