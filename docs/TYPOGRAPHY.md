# Readability release 3.4.0

Settings → Text size offers Normal (16px), Large (17px, default), and Extra Large (19px). This device-only preference applies to both Arabic and English, including login, navigation, financial figures and forms. Existing smaller labels use scalable rem units with a 14px minimum at Normal. Form controls stay at least 16px to avoid iOS focus zoom. Arabic has additional line spacing; long labels and financial amounts wrap, and narrow allocation cards stack vertically.

No database migration, financial reset, authentication change or configuration change is required. The preference writes only `my-money:text-size` in localStorage. Financial records remain in Supabase.

Automated mobile checks cover preference persistence, both languages, both themes, 320–430px screens, form text sizes and absence of financial writes. Chromium device emulation is not physical iPhone verification. Production `/build-info.json` identifies the deployed version and Git commit without exposing environment variables. Existing service-worker update safety remains unchanged; close and reopen the installed PWA after deployment when no entry is in progress.
