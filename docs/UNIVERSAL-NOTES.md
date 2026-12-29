# Universal notes — release 3.5.0

## Required hosted database step

The app requires migration **010** to save notes. There is no hosted Supabase administrator access in the development environment, so hosted application is a manual step.

1. In the **existing** Supabase project, open SQL Editor → New query.
2. Open `supabase/migrations/202611180010_universal_notes.sql` from this branch. Copy the **entire file**, including `begin;` and `commit;`, into the query and Run once. There are no placeholders. Do not reset the project or rerun older migrations. A failure rolls back the whole migration; report the exact error rather than running fragments.
3. Run `supabase/checks/notes-readiness.sql`. All five checks must be true. Then close and reopen My Money while online.

Apply 010 **before enabling notes in production**. Ideally apply it before the frontend update deploys; it is compatible with the previous frontend. As Cloudflare deploys this branch automatically, the new frontend also explicitly supports a server still on 009: existing operations continue, note fields are disabled, and the app explains migration 010 is required. It never silently accepts a note it cannot save. After applying 010, refreshing enables notes without another build.

Migration 010 creates one RLS-protected notes table and wraps existing APIs. It does not delete existing financial rows, reset balances, alter Auth users, or change authentication/configuration. It refuses a repeat application. No reset or cleanup SQL is part of installation.

## Behavior and decisions

- Optional multiline notes, maximum 4,000 characters, are attached to existing identities; no titles are used to guess identity. No existing dedicated user-note fields were present in migrations 001–009.
- Supported targets include salary/other income and obligations, one-time and recurring plans, credit purchases/advances/repayments/refunds/corrections, installments, receipts, withdrawals, journals, wishlist, accounts, legacy contracts/schedules/statements, and the safety buffer.
- Smart Add and its existing Edit forms include Notes. Each list/card also offers Add/Edit notes; this metadata-only edit never reverses a confirmed transaction. Empty notes have no text container. Long notes show two lines, with accessible Expand/Collapse.
- Recurring notes support this month only, or this month forward. A forward edit supersedes later note overrides. Earlier months and confirmed financial history remain intact. Clearing stores an explicit empty note so an earlier recurring note does not reappear.
- Notes are plain text, not HTML, and preserve line breaks. They inherit the existing Normal/Large/Extra Large typography, use automatic text direction, and wrap long words.
- Financial creation/correction plus note attachment runs in one backend transaction under the existing owner check and user lock. Retries are idempotent. RLS isolates users; clients cannot write directly to the notes table or call internal helpers.
- Notes are included in version-10 JSON backups, with reviewed, additive restoration and conflict detection. Older backup versions remain supported. CSV remains the existing transaction export; full notes/history are in JSON.
- Device synchronization uses the existing server refresh on reopening, foregrounding, reloading or changing month. It does not introduce a realtime subscription or offline financial writes.
- The guarded maintenance reset file now recognizes the notes table for future maintenance compatibility. It is **not** executed on the hosted project by this release.

## Verification

`npm run typecheck`, `npm test`, `npm run test:notes`, `npm run test:e2e`, `npm run test:salary:live`, `bash scripts/test-full-reset.sh`, and `npm run build`.

Database tests use disposable local PostgreSQL only. Browser tests cover real persisted Arabic notes, edit/clear, one-month/forward history, payment consistency, backup and narrow mobile layouts; English tests exercise all Smart Add variants, readable Extra Large text, line expansion and safe literal HTML rendering. This is device emulation, not a new physical iPhone verification. Hosted notes functionality remains unverified until migration 010 is applied there.
