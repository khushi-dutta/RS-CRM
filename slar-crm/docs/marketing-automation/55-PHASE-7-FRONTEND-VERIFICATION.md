# Phase 7 frontend verification

Run on 23 December 2026 in installed headless Chrome with real mouse and keyboard input events. The API ran at http://127.0.0.1:4001 and Vite in development mode at http://127.0.0.1:3006, using rs_crm_phase7_dashboard_test and synthetic accounts.

## Results

| Script | Result | Covers |
|---|---|---|
| audiences.cjs | 22 of 22 | Create, edit, sources, status and location filters, exact counts, duplicates, evidence, grant, withdraw, unsubscribe, suppress, history, persistence after refresh, dealer isolation |
| templates.cjs | 27 of 27 | Create, variables, seven refused inputs, sandboxed preview, versions, duplicate, archive, filters, caption with scoped event and offer, audit, dealer isolation |
| display.cjs desktop | 40 of 40 | 1440x900, English and Hindi, light and dark |
| display.cjs tablet | 40 of 40 | 820x1180, same combinations |
| display.cjs mobile | 36 of 36 | 390x844, same combinations. Consent history was not opened, because the dealer account has no consent records |
| disabled.cjs | 12 of 12 | Marketing off: no menu, no data on the new pages, 503 from six endpoints |

The layout runs found no page overflow, clipped control, raw translation key or text contrast below 3:1. The only English text in Hindi was synthetic data.

The ten matching records in the audience check gave one record without an address, one invalid address, three repeats and five unique addresses. None was eligible before consent was recorded. After one grant, one withdrawal, one unsubscribe and one suppression, one was eligible, and one remained without a consent record.

## Defects found and corrected

1. A validation message stayed on screen after the content was corrected. Changing a form now clears it.
2. Hindi pages used a different word for audience than the menu. Both now use लक्षित समूह.
3. The template page had two controls named Language. The filter is now Template language.
4. Triple braces such as {{{customerName}}} were accepted. An automated test found this, and they are now refused.

The template, audience and desktop runs were made after these corrections. The tablet and mobile runs were made before corrections 1 to 3, which changed only labels and message clearing. The full audience, template and desktop checks were repeated on the corrected pages.

Two early script failures were not application defects: a dialog that opened while the salesperson menu was being clicked, which passed when repeated, and a wrong field name in the disabled.cjs sign-in.

## Browser console

No uncaught exceptions. The 400 and 409 responses came from deliberate invalid actions. The missing vite.svg icon and existing Ant Design warnings are unchanged.

## Repeating the checks

The scripts are in phase7-browser and use lib.cjs from phase6b-browser. Its database guard now also accepts rs_crm_phase7_dashboard_test. Set DATABASE_URL and PHASE6_FIXTURE_PASSWORD for the process as in report 47, run verify-phase6-marketing.cjs once on a new database, then run from slar-crm:

    node docs/marketing-automation/phase7-browser/audiences.cjs E
    node docs/marketing-automation/phase7-browser/templates.cjs E
    node docs/marketing-automation/phase7-browser/display.cjs desktop
    node docs/marketing-automation/phase7-browser/disabled.cjs

Use a new suffix for each run. A to D are taken. Run one writing script at a time, and one process per account. Scripts slow themselves to stay below the API limit, so the first two take several minutes. Representative images are in phase7-browser/screenshots.
