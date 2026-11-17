import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase/client";
import { Workspace } from "../features/salary-planner/Workspace";
import { ErrorMessage } from "../components/ui/State";
export function App() {
  const [session, setSession] = useState<Session | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [online, setOnline] = useState(navigator.onLine);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("theme") ?? "light";
    } catch {
      return "light";
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* Theme storage is optional; financial data remains on Supabase. */
    }
  }, [theme]);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (active) {
          setSession(data.session);
          if (error) setError("تعذر استعادة الجلسة");
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setError("تعذر الاتصال");
          setLoading(false);
        }
      });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      if (active) {
        setSession(s);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !supabase) return;
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const r = await supabase.auth.signInWithPassword({
        email: String(f.get("email")),
        password: String(f.get("password")),
      });
      if (r.error) setError("تعذر تسجيل الدخول. تحقق من بياناتك واتصالك.");
    } catch {
      setError("تعذر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  }
  if (session)
    return (
      <Workspace
        key={session.user.id}
        session={session}
        theme={theme}
        onTheme={setTheme}
        online={online}
      />
    );
  return (
    <div className="app salary-app auth-app">
      <header>
        <a className="brand" href="#">
          <span className="logo">م</span>
          <span>
            أموالي<small>SALARY & CREDIT PLANNER</small>
          </span>
        </a>
      </header>
      <main>
        {loading ? (
          <p role="status" className="panel">
            جارٍ استعادة الجلسة…
          </p>
        ) : !supabase ? (
          <section className="panel setup">
            <span className="eyebrow">MY MONEY</span>
            <h1>بداية منظمة لأموالك.</h1>
            <p>خطط للراتب القادم والتزامات بطاقاتك.</p>
            <ErrorMessage>
              لم يتم إعداد الاتصال. أضف إعدادات Supabase الحالية وفق README، دون
              تغيير المشروع.
            </ErrorMessage>
          </section>
        ) : (
          <section className="panel login">
            <span className="eyebrow">خطة أوضح لراتبك القادم</span>
            <h1>أهلاً بك في أموالي</h1>
            <p className="muted">
              خطط قبل ما تقبض. نفس حسابك، وبياناتك محفوظة.
            </p>
            <form onSubmit={signIn}>
              <label>
                البريد الإلكتروني
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  dir="ltr"
                  required
                />
              </label>
              <label>
                كلمة المرور
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <button className="primary" disabled={busy || !online}>
                {busy ? "جارٍ الدخول…" : "تسجيل الدخول"}
              </button>
            </form>
            <p className="footnote">مساحة خاصة لصاحب الحساب المعتمد فقط.</p>
          </section>
        )}
      </main>
      <footer>راتبك القادم، وقرارات أهدأ.</footer>
      {!online && (
        <p role="status" className="notice">
          أنت غير متصل. يلزم الاتصال للدخول والمزامنة.
        </p>
      )}
    </div>
  );
}
