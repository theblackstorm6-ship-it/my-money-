import { useTextSize } from "../lib/textSize";
import { t as tr, useLanguage } from "../lib/i18n";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase/client";
import { Workspace } from "../features/salary-planner/Workspace";
import { ErrorMessage } from "../components/ui/State";
export function App() {
  useLanguage();
  useTextSize();
  const [session, setSession] = useState<Session | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [online, setOnline] = useState(navigator.onLine);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("theme") ?? "system";
    } catch {
      return "light";
    }
  });
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    apply();
    media.addEventListener("change", apply);
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* Theme storage is optional; financial data remains on Supabase. */
    }
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    const invalid = (e: Event) => {
      const el = e.target;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement)
        el.setCustomValidity(tr("requiredField"));
    };
    const input = (e: Event) => {
      const el = e.target;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement)
        el.setCustomValidity("");
    };
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("input", input, true);
    document.addEventListener("change", input, true);
    return () => {
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("input", input, true);
      document.removeEventListener("change", input, true);
    };
  }, []);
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
          if (error) setError(tr("m001"));
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setError(tr("m002"));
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
      if (r.error) setError(tr("m003"));
    } catch {
      setError(tr("m004"));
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
          <span className="logo">{tr("m005")}</span>
          <span>
            {tr("m006")}
            <small>{tr("tagline")}</small>
          </span>
        </a>
      </header>
      <main>
        {loading ? (
          <p role="status" className="panel">
            {tr("m007")}
          </p>
        ) : !supabase ? (
          <section className="panel setup">
            <span className="eyebrow">MY MONEY</span>
            <h1>{tr("m008")}</h1>
            <p>{tr("m009")}</p>
            <ErrorMessage>{tr("m010")}</ErrorMessage>
          </section>
        ) : (
          <section className="panel login">
            <span className="eyebrow">{tr("m011")}</span>
            <h1>{tr("m012")}</h1>
            <p className="muted">{tr("m013")}</p>
            <form onSubmit={signIn}>
              <label>
                {tr("m014")}
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  dir="ltr"
                  required
                />
              </label>
              <label>
                {tr("m015")}
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <button className="primary" disabled={busy || !online}>
                {busy ? tr("m016") : tr("m017")}
              </button>
            </form>
            <p className="footnote">{tr("m018")}</p>
          </section>
        )}
      </main>
      <footer>{tr("m019")}</footer>
      {!online && (
        <p role="status" className="notice">
          {tr("m020")}
        </p>
      )}
    </div>
  );
}
