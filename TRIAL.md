# Phase 1 real end-to-end trial: new Supabase + Netlify

> Historical Phase 1 provisioning guide. For the current application, follow README.md to apply migrations 002–005 after the foundation/owner setup. Current uncertain-request recovery persists an opaque UUID and supports server resolution after reopening; the earlier in-memory retry limitation described below is superseded by docs/PRD.md. Never rerun the foundation on an already-provisioned project.

Status: code and local verification are ready for provisioning. **No hosted Supabase project, Netlify deployment, or physical iPhone installation has been verified.** No Phase 2 feature is included.

## 1. Create the trial backend

Use a **new, dedicated Supabase project** for this trial. The example balances below are synthetic and must stay out of your eventual production project. Phase 1 has no UI for deleting or reversing trial records. After the trial, keep this project isolated or discard it; use a separate fresh backend for real finances.

1. Sign in directly at https://supabase.com/dashboard and create a project in your organization. Choose an appropriate nearby region and save the database password privately in your password manager. Wait until the database is ready.
2. Open **SQL Editor** in that specific project. Run `supabase/checks/before-migration.sql`. All seven booleans must be `true`. PostgreSQL 15+ is required. If names already exist, stop and check whether the migration was already applied; do not drop objects or rerun it over existing data.
3. Open a new SQL Editor query. Put `BEGIN;` on the first line, paste the entire contents of `supabase/migrations/202611160001_foundation.sql`, then put `COMMIT;` on the last line. Run **all** the query as the project's administrative `postgres` role. This wraps the installation in one transaction, avoiding a partially installed schema if a statement fails. Do not use the test-only `auth` shim or `ledger.sql` against the hosted project.
4. Run `supabase/checks/after-migration.sql`. All rows should be `true` **except `exactly_one_owner`**, which is expected to be false until the next section. A permission/schema error is a failed check; do not work around it by disabling RLS or granting table writes to client roles.
5. Supabase normally exposes the `public` schema through its Data API. Confirm the Data API is enabled and `public` is exposed in the API settings. If the first app call reports `PGRST202` after migration, run `NOTIFY pgrst, 'reload schema';` in SQL Editor, wait briefly, then retry.

The SQL Editor route above is the recommended one-time trial installation. Do not subsequently run `supabase db push` against the same foundation without reconciling migration history: manual SQL execution does not register a CLI migration. For a fresh CLI-managed project instead, first run `supabase init` from this directory, then `supabase login`, `supabase link --project-ref YOUR_PUBLIC_PROJECT_REF`, `supabase db push --dry-run`, inspect the plan, then `supabase db push`. Enter CLI credentials only in your own local terminal. Choose one installation method.

## 2. Provision your authorized account

1. In Supabase **Authentication → Sign In / Providers** (label may vary), enable Email/password and disable **Allow new users to sign up**. This app does not provide signup.
2. In **Authentication → Users → Add user → Create new user**, enter your own email and a strong unique password directly in Supabase. For this administratively created private account, use the dashboard's **Auto confirm user** option. An invite by itself is insufficient: Phase 1 has no invitation/password-setup callback. If Auto confirm is unavailable, confirm the user using Supabase's supported admin process before continuing.
3. Copy that user's UUID from Authentication → Users. In a new SQL Editor query paste `supabase/checks/provision-owner.sql`, replace `REPLACE_WITH_AUTH_USER_UUID` with the UUID, and run the complete query. It requires a confirmed user and refuses to authorize a second, different owner. It is safe to rerun for the same UUID.
4. Rerun `supabase/checks/after-migration.sql`: **all rows must now be true**. Login alone is not authorization; omitting the allowlist entry deliberately blocks financial reads and writes.
5. Keep signup disabled and exactly one authorized owner. Reset forgotten passwords through Supabase administration; a self-service recovery flow is outside Phase 1.

Do not send your password, database password/URI, service-role/secret key, Supabase personal access token, session JWT, recovery link, or Netlify token in chat. Account provisioning happens in Supabase, not through a service-role key embedded in the app.

## 3. Supply the public frontend environment

In Supabase's **Connect** dialog or **Project Settings → API / API Keys**, copy the project URL and **publishable** key (or legacy `anon` key). Both values must belong to this same new project.

| Variable                 | Value                                   | Where to set it                                                    |
| ------------------------ | --------------------------------------- | ------------------------------------------------------------------ |
| `VITE_SUPABASE_URL`      | `https://YOUR_PROJECT_REF.supabase.co`  | Netlify build environment; `.env.local` for local build            |
| `VITE_SUPABASE_ANON_KEY` | `sb_publishable_…` or legacy `anon` JWT | Same build environment                                             |
| `DATABASE_URL`           | Not needed                              | Do not set for Netlify/frontend; only optional disposable DB tests |

VITE variables are public and compiled into JavaScript. **Never use `sb_secret_…`, a service-role JWT, a database connection string or an owner password here.** The build checks reject missing, partial, unsafe or incompatible trial settings without printing values. They validate format, not project existence or key authenticity. This hosting configuration expects a standard `*.supabase.co` endpoint; a custom domain requires an explicit CSP change.

For a local production build, create `.env.local` privately with the two public frontend variables listed above, then run the commands below. All `.env*` files, including examples, are intentionally excluded from the repository.

```sh
cd /path/to/my-money
npm ci
npm run build:trial
```

Changing build environment values requires a new build and deployment; restarting an already-built static site does not change its backend. The ordinary `npm run build` still permits a fully unconfigured shell for development/automated tests, but rejects unsafe keys. Netlify uses the stricter `build:trial` command.

## 4. Deploy on Netlify with HTTPS

Choose either method; no Netlify token belongs in the application.

**Git-based deployment:** Put this source directory in a private repository. In Netlify choose Add new project / Import an existing project and connect it. The base directory is the directory containing this `package.json` and `netlify.toml`: leave blank if those are at repository root; set `my-money` if the repository contains this project as a subdirectory. Set the two public VITE values for the Production build context before deploying. The included configuration uses Node 22, `npm run build:trial`, and publishes `dist/`.

**Manual deployment:** Build locally with the public variables in `.env.local` using `npm run build:trial`. In Netlify choose Deploy manually and upload the **contents of `dist/`**, including `_headers`, `index.html`, `sw.js`, `manifest.webmanifest`, `assets/` and `icons/`. Do not upload the repository, `.env.local`, `node_modules`, or test files. A manual upload is already compiled; setting Netlify environment variables afterward does not modify it.

1. Wait for the deployment to complete and save its stable `https://YOUR-SITE.netlify.app/` origin. Use the default domain for the first trial; custom DNS is unnecessary. Confirm HTTPS is active, and enable Force HTTPS if the host exposes that setting.
2. In Supabase **Authentication → URL Configuration**, set **Site URL** to that exact HTTPS origin and add the same origin with `/` to allowed Redirect URLs. Current email/password login is direct, but URL configuration must still match the deployed site. Avoid wildcard preview URLs for this private trial.
3. From this source directory run the following public-resource check (no login credentials required):

```sh
npm run check:deployment -- https://YOUR-SITE.netlify.app/
```

All lines must pass. It checks HTTPS, same-origin resources, CSP/HSTS, HTML/worker revalidation, manifest, icon dimensions and built assets. It does **not** test login, database access or an iPhone. If the site uses Netlify visitor protection, check the site in your authenticated browser instead; the unauthenticated checker cannot bypass host login.

4. Open the deployed URL on a desktop browser and sign in with the confirmed owner. There must be no missing-configuration screen and no loading/access error. An empty account list is correct in a new trial project. If an error appears, use the troubleshooting table below before entering transactions.

## 5. Perform the real persisted workflow on the trial backend

Use only the dedicated trial project. Enter these amounts as EGP decimals (the app converts them into integer piastres); do not type thousands separators.

| Step | Action                                                       | Expected Cash | Expected Bank | Expected cash assets |
| ---- | ------------------------------------------------------------ | ------------: | ------------: | -------------------: |
| 1    | Create `Trial Cash` / Cash (`نقدي`), opening `100.00`        |        100.00 |             — |               100.00 |
| 2    | Create `Trial Bank` / Bank (`بنكي`), opening `0.00`          |        100.00 |          0.00 |               100.00 |
| 3    | Record Income (`دخل`) of `25.00` **to Trial Cash**           |        125.00 |          0.00 |               125.00 |
| 4    | Record Expense (`مصروف`) of `12.00` **from Trial Cash**      |        113.00 |          0.00 |               113.00 |
| 5    | Transfer (`تحويل`) `30.00` **from Trial Cash to Trial Bank** |         83.00 |         30.00 |               113.00 |

Review Transactions (`المعاملات`): exactly five journals should exist for these steps (two openings, income, expense, transfer), with the expected descriptions, dates and account names. Transfer must appear once and must not increase/decrease total cash assets. Amounts are rendered in Arabic numerals in the UI.

Reload, then sign out and sign back in. The same two balances and five journals must remain. In Supabase SQL Editor run `supabase/checks/trial-reconcile.sql`: all four booleans must be true. These database checks are read-only and do not display your financial records. Confirm all readiness rows remain true. Do not run the destructive-fixture test suite on this hosted project.

To test public denial without changing Auth settings or creating extra users, sign out and use an anonymous browser session: financial content must not be displayed. Direct anonymous table access is denied; SQL local tests cover additional cross-user/RPC cases. The UI's absence of data alone is not a hosted penetration test.

For an intentionally failed request, try choosing the same source/destination in a transfer. The form must reject it, and balances/history must remain unchanged. Then correct it or close the form. Avoid simulating a dropped response after commit with real money: if a save outcome is unclear, retry the **unchanged open form**. Closing/reloading loses its in-memory retry key; check history before submitting a new request. Durable ambiguous-request recovery remains deferred.

## 6. Open and install on your iPhone

1. On the iPhone, connect to the internet and open **Safari** (not an email/social-app embedded browser). Use a normal tab and the exact deployed **HTTPS** URL, not localhost or a computer's Vite development URL.
2. Confirm there is no certificate warning or configuration error. Sign in directly with your authorized account; never share the password in chat. Check the persisted trial balances/history first.
3. In Safari tap **Share** (square with upward arrow; its location varies with Safari's layout), scroll the actions and choose **Add to Home Screen**. If missing, use Edit Actions / More and ensure you are viewing the top-level page in Safari.
4. Confirm the name **My Money** and the app icon. If iOS offers **Open as Web App**, leave it enabled. Tap **Add**.
5. Return to the Home Screen and open My Money from its icon. Confirm it launches as a standalone app without the usual Safari address bar. The installed app may have a separate login session; sign in again if asked.
6. Confirm Arabic RTL, all five tabs, and Settings (`الإعدادات`). Switch light/dark theme. Check that the notch/status area and Home indicator do not cover controls. Focus amount fields and check that keyboard use and save controls remain usable. Inputs now use a 16px font to avoid Safari's small-input focus zoom.
7. Confirm the same server-persisted trial balances and history after closing and reopening the app. Do not repeat the table's transactions unless you intend another set of journals. To test posting from the installed app, record an additional explicitly labeled trial income of `1.00` to Trial Cash: expected Cash **84.00**, Bank **30.00**, total **114.00**, six journals. Confirm from the desktop browser after refreshing too.
8. With no form pending, enable Airplane Mode and reopen the already-installed app. The shell should load after a successful cached visit; offline status must be visible and new posting controls disabled. This phase has no offline financial queue. Restore internet, reload or use Transactions → Refresh (`تحديث`), and confirm balances remain unchanged.
9. For updates, finish/retry every pending save, then close **all** Safari tabs and installed windows for this site and reopen. The new worker waits for old clients; there is no forced reload during a save. Do not clear browser data to resolve an ambiguous save before checking history.
10. Record device model, iOS version, deployment URL/build time, each step's pass/fail and any issue **without including credentials or raw financial screenshots in shared logs**. Physical installation stays “not verified” until these steps are actually completed.

## Troubleshooting and release gate

| Symptom                              | Check / fix                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Netlify build rejects configuration  | Set both public VITE variables in Production context; use publishable/anon key, then redeploy. Values are intentionally not printed.                                                 |
| Setup screen on deployed app         | Wrong artifact or unconfigured ordinary build; rebuild with `build:trial`, upload `dist/`, activate the new worker after closing old clients.                                        |
| Login fails                          | Project not paused, same-project URL/key, Email provider enabled, correct email/password, user confirmed; reset password in Supabase. Never replace the key with a service-role key. |
| Login works but finance access fails | Auth UUID is in `authorized_users`, all readiness checks pass, `public` Data API exposed; inspect browser network status privately without copying tokens or payloads into chat.     |
| `PGRST202` / missing RPC             | Migration applied to the correct project, then `NOTIFY pgrst, 'reload schema';`; retry after the schema cache refresh.                                                               |
| Calls blocked by CSP                 | Standard project URL ends in `.supabase.co`; preserve secure CSP, or explicitly update `connect-src` for a chosen custom backend.                                                    |
| Save outcome unclear                 | Retry unchanged form; if already closed, inspect history/balances before making another request.                                                                                     |
| Duplicate/extraneous trial balances  | Confirm only the intended trial operations were entered; no deletion/reversal UI exists. Use a new dedicated project rather than altering real ledger records by hand.               |
| App doesn't update                   | Close every client; check worker/HTML no-cache and deploy checker. Do not force activation while a save is pending.                                                                  |
| Cannot Add to Home Screen            | Use Safari, valid HTTPS, correct top-level URL; verify manifest, icons and device-specific Safari controls.                                                                          |

Trial acceptance requires hosted migration/provisioning/readiness, real Auth + all posting workflows + persisted reconciliation, HTTPS resource checks, and physical iPhone installation to pass. Local mock-based browser tests and PostgreSQL role tests are evidence of implementation, not substitutes for these hosted/device checks. Phase 2 remains on hold.
