# Run the redesigned My Money on Windows

Use the existing repository, existing Supabase project and existing owner. No hosting changes, financial-data reset or Notion import are needed. The website runs on your laptop; its data still lives in hosted Supabase, so an internet connection is required.

## 1. Get the correct application version

In the private GitHub repository, use the branch dropdown to select **feature/salary-first-credit-forecast**, then **Code → Download ZIP**. Extract the ZIP. Do not download `main`, which still contains the previous interface. This is the updated version of the same application, not a new project.

Keep your previous project folder and its private `.env.local`. Copy that file into the extracted project's root (beside `package.json`). Do not upload it or overwrite it with `.env.example`.

If you already use Git, update the existing clean checkout instead:

```powershell
git fetch origin
git switch feature/salary-first-credit-forecast
git pull --ff-only
```

If Git reports local changes or conflicts, stop and keep those files; do not use reset/clean commands.

## 2. Apply migration 006 once

Migrations 001–005 were previously applied. Do not rerun them, reprovision the owner, reset the database or enable public signups. Existing test data may remain; the upgrade does not need deletion. A database backup remains useful for recovery; it is not created or verified by these SQL checks. The user has waived restoration of old financial test data, not preservation of authentication.

Open the **existing** Supabase project's SQL Editor. Use the default `postgres` administrator role.

1. Open `supabase/checks/before-salary-migration.sql` in Notepad, copy its entire contents into a new SQL query and run it. All six booleans must be true.
2. If `migration_006_not_applied` is false, **do not run 006 again**. Run the two readiness files below and share any errors/false results for inspection.
3. If an earlier migration attempt was truncated or readiness reports a missing table, follow [the diagnostic/recovery procedure](MIGRATION-006-RECOVERY.md) first. Do not blindly rerun any migration.
4. For an unapplied migration, use the supplied **`006-complete-guarded.sql`** file. It contains the full unchanged original migration, a preflight guard, transaction boundaries, authentication/owner preservation checks and a completeness/readiness guard. Nothing inside it needs editing. Open it in Notepad, use Ctrl+A then Ctrl+C, clear a new SQL Editor query, paste, and run the **entire** query with no subset selected.
5. The last visible statement must return **`MIGRATION_006_COMMITTED`**, with `credit_dues_exists` and `forecast_api_exists` both true. "Success. No rows returned" alone is not sufficient confirmation. On any error, do not continue with fragments; share only the error text.

The guarded file is supplied as a download in chat. Developers can regenerate it without connecting to a database:

```powershell
node scripts/prepare-salary-migration.mjs "$env:TEMP\006-complete-guarded.sql"
```

The application migration source remains `supabase/migrations/202611170006_salary_planner.sql`; do not edit it or apply both files. They are the same migration, packaged differently.

After success, run these files separately in new queries:

- `supabase/checks/salary-readiness.sql`: **16 rows**, all `passed = true`.
- `supabase/checks/application-readiness.sql`: **14 rows**, all `passed = true`.

Do not run anything under `supabase/tests/` in your hosted database. Those are disposable Docker fixtures.

## 2a. Latest user-testing update: migration 007

After successful 006, follow [USER-TESTING-FIXES.md](USER-TESTING-FIXES.md) to run the complete guarded `supabase/checks/007-complete-transaction.sql` once and verify its five readiness checks. This enables safe management actions, optional cards and the dedicated income page. Do not rerun 006 or reset Auth/data.

## 2b. Universal management update: migration 008

After successful 007, follow [UNIVERSAL-LIFECYCLE.md](UNIVERSAL-LIFECYCLE.md) to apply the complete guarded `supabase/checks/008-complete-transaction.sql` once and verify its eight checks. The latest client expects 008. Existing authentication and all confirmed journals remain intact.

## 2c. Bilingual UI and payment allocation: migration 009

For the latest client, follow [BILINGUAL-ALLOCATION.md](BILINGUAL-ALLOCATION.md) to apply the complete guarded 009 after 008. Cleanup is separate and not automatic.

## 3. Check your public environment settings

`.env.local` must be a real file with that exact name, not `.env.local.txt`. In Windows Explorer enable **View → Show → File name extensions** (Windows 10: **View → File name extensions**).

Keep the values you already saved. The existing project's public URL is:

```dotenv
VITE_SUPABASE_URL=https://udhjhmqnllkmgoweuosz.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_EXISTING_PUBLIC_PUBLISHABLE_OR_ANON_KEY
```

The second line is a placeholder only when creating a missing file; do not replace your working key with that text. Find the public key in Supabase's project API settings if needed. Do not use a database password, service-role key or secret key. `DATABASE_URL` is not required to run the application. Do not share `.env.local`, passwords or keys in chat/GitHub.

## 4. Start the application

Open the extracted project folder containing `package.json`. Click Explorer's address bar, type `powershell`, and press Enter. Run these commands **one at a time**:

```powershell
node --version
```

Use Node **22.12 or newer**. If updating Node, close and reopen PowerShell afterward.

```powershell
npm.cmd ci
```

```powershell
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Using `npm.cmd` works in PowerShell without changing its execution policy. Keep this window open. In Chrome or Edge, open **http://localhost:5173/** and sign in with your existing Supabase owner email/password. Localhost does not need HTTPS for laptop testing. No Netlify access, Supabase CLI, Docker or local PostgreSQL installation is required.

You should see next month's salary forecast, four tabs (**الرئيسية، الميزانية، البطاقات، الرغبات**) and the central **+** button. No account registration or authentication-setting changes are needed for the existing password sign-in flow.

Stop with **Ctrl+C**. Restart by running the same `npm.cmd run dev ...` command. Restart after changing `.env.local`.

## 5. Test in this order

Use clearly named test items. Existing records can change totals, so check each change rather than expecting an empty database.

1. **Settings / accounts:** create a cash or bank account with a known opening balance.
2. **Home:** set the recurring base salary. It appears in future months. Confirm a different actual receipt; the estimate stays visible and income is not added twice.
3. **Budget:** add a recurring cash obligation. Compare this month, next month and a past month. Try a one-month override, then a forward edit; earlier months must retain their values.
4. **Payments:** pay part of the obligation, inspect its remainder, then reverse it in **تم الدفع**. The actual account balance reverses; paying a planned bill must not increase projected salary surplus.
5. **Cards:** configure a card with its bank's closing/due rules and available credit. Record a purchase, installments and a partial repayment. Check correct due months, changing available credit and no second expense on repayment. Allocate existing debt from opening debt rather than entering the same purchase again.
6. **Corrections:** refund/cancel a mistaken purchase and edit remaining future installments. Paid history must remain. An already recorded purchase can be linked to a plan rather than posted twice.
7. **Wishlist:** create a draft and experiment with cash/single-charge/installments. Drafts/scenarios must not change saved totals. Explicitly approve the chosen scenario and check its affected months.
8. **Persistence / backup:** reload and sign out/in; saved data must remain. Download a JSON backup in Settings. Preview it before restoring; the restore is append-only and rejects conflicting records.

Optional developer checks (in the same folder; stop the dev server or use a second PowerShell window):

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build:trial
```

The PostgreSQL regression scripts require Bash/Docker and are already exercised in CI; they are not Windows laptop prerequisites. The real local API browser suite uses disposable PostgreSQL/PostgREST with a synthetic login and is not evidence of a hosted owner login or a physical iPhone test.

## Troubleshooting

- `package.json`/ENOENT: PowerShell is in the wrong folder. Open it from the folder containing `package.json`.
- Port 5173 in use: stop your earlier dev server with Ctrl+C. If necessary use `--port 5174 --strictPort` and open `http://localhost:5174/`.
- Setup screen: confirm `.env.local` is beside `package.json`, has no `.txt` extension and contains the two public settings; restart the dev server.
- Cannot load salary plan / missing `salary_snapshot`: verify migration 006 and both readiness scripts. Never substitute fictional balances or clear/reset the database.
- Old five-tab interface: confirm the downloaded branch, correct project folder and server port, then hard-refresh with Ctrl+Shift+R. Do not clear all browser storage; older draft data might need review/export.
- Login error: use the existing owner account, not a new signup. Check Supabase Auth for that user without changing the allowlist. Do not send the password here.

After these local workflows pass, choose and test a suitable HTTPS host accessible from Egypt, then test Safari installation on a physical iPhone. Neither hosting selection nor iPhone installation is part of this local trial step.
