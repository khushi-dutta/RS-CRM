# Phase 6 frontend verification

Actual native Brave private-window verification reached the local login page and the authenticated administrator console. The company scope was provisioned in the Settings screen. Discounts showed an empty state and the creation drawer, with amount, code, eligibility, event selector, validity and terms. A synthetic fixed offer was saved and displayed in the table. The on-screen calculator displayed ₹300,000, ₹10,000 discount and ₹290,000 final with Preview only status. The detail drawer submitted revision 1. The pending queue displayed the actual offer and creator; its submitter detail showed independent reviewer required without review buttons. Sign-out and independent reviewer sign-in succeeded. Overview displayed pending count 1 and active count 0 before the API exercise.

Screenshots were observed in the computer-use tool for the login, settings, Discounts page, form, calculator, confirmation, list, approval queue/detail and overview. Export was interrupted as another desktop window became foreground. The in-app browser surface was unavailable during Phase 6. The native browser session was left alone after the interference. No standalone Phase 6 screenshot files are claimed.

Browser verification of percentage/cap, festival selection, editing, reject/approve controls, history, dealer denial, disabled mode, all ten dashboard layouts, refresh, Hindi, phone/tablet, dark mode and repeat calendar views was incomplete at the end of Phase 6 and is covered by the Phase 6B section below. The real PostgreSQL API exercise and tests verified the corresponding data operations and role permissions where applicable. These are recorded separately from visual checks in report 48.

To repeat use the guarded isolated configuration in report 40, changing the database to the dedicated Phase 6 dashboard database and deploying temporary ports 3006 and 4001. Provision two independent synthetic admins and one allowlisted synthetic dealer. Use fresh temporary passwords. Continue through existing UI, with marketing disabled and enabled, and capture screenshots in each required view.

## Phase 6B browser verification

Run on 23 December 2026 against implementation commit e44b4679597f8f7e0bcb9eb59b32c6693ab83421, with no application source changes. Installed Chrome ran headless with real mouse and keyboard input events, so desktop activity could not interrupt it. No package was installed. The marketing pages were served by Vite in development mode at http://127.0.0.1:3006 and the API at http://127.0.0.1:4001, using rs_crm_phase6_dashboard_test.

### Results

| Area | Result |
|---|---|
| Discounts | Page load, fixed and percentage creation, cap, event selector and link, draft edit to revision 2, archive, expiry, search, status and validity filters, persistence after refresh: passed. Invalid input feedback: failed for some amounts, see defect 1 |
| Calculations on ₹300,000 | ₹10,000 fixed gives ₹290,000. 5% gives ₹285,000. 5% capped at ₹10,000 gives ₹290,000. All passed |
| Approvals | 27 of 27 passed: queue, details, self-review prevention, required reason, rejection, approval, refused second decision (409), history after refresh, replacement as revision 2, independent approval of the replacement |
| Overview | Active and pending counts matched the database three times, 1/1, 3/2 and 4/1. The four unbuilt metrics show a dash. Menu navigation and upcoming events passed |
| Ten roles, marketing enabled | All ten passed login, dashboard, every existing menu page, marketing route access or denial, and logout |
| Marketing disabled | ADMIN and DEALER_ADMIN passed: no marketing menu, routes show Marketing is disabled |
| Phase 5 calendar | 24 of 24 passed in dealer scope: month, week, year, create, edit, verify, details, archive, restore, annual recurrence, promotions, upcoming events, related discounts, no company data visible to the dealer |
| Desktop 1440x900, tablet 820x1180, mobile 390x844 | English and Hindi, light and dark, for the list, form, calculator, confirmation, details and approvals: no clipped controls or page overflow. Wide tables scroll inside their card |
| Hindi | Both files hold the same 264 marketing keys. No untranslated marketing text on the pages above, apart from defect 2. The existing non-marketing menu is English only, as before |
| Dark mode | Discounts and Approvals readable. Event links on Overview and Promotions failed, see defect 3 |

Existing menu counts matched report 40: 9, 6, 6, 5, 3, 5, 4, 8, 11 and 3.

### Defects found, not corrected

Each needs approval before application source is changed.

1. **Non-numeric amounts return HTTP 500.** Create a discount, leave Discount value empty or enter 10,000 with a comma, then select Calculate or Save offer. The page says "Could not verify marketing data" in place of "Check all offer fields, dates and amounts." A non-numeric Maximum discount does the same, as does an invalid capacity when both capacity limits are filled. Nothing is saved. In backend/src/marketing/services/discount-calculator.ts:18 the cross-field check still runs after a field has failed, and Prisma.Decimal throws. Proposed correction: skip that check when an amount is not a valid decimal, so the normal 400 is returned. Calculation is unaffected.
2. **Missing translation key.** Open an event and select Related discounts. The clear button reads marketing.clearFilters in both languages. frontend/src/marketing/Discounts.tsx:172 uses a key that is in neither file. Proposed correction: use the existing key reset, which reads Clear filters.
3. **Event links unreadable in dark mode.** On Overview and Promotions the links are pale blue on the browser's default light grey button, contrast 1.58:1. Proposed correction: a transparent background and no border on the two buttons at frontend/src/marketing/Calendar.tsx:25 and 115. This dates from Phase 5. Calendar day entries are not affected.
4. **Approval dates shown in UTC.** Approval details show raw values such as 2026-12-22T18:30:00.000Z for an offer that starts on 23 December in India, so a reviewer can read the wrong day. Proposed correction: format startsAt and expiresAt as India dates in frontend/src/marketing/Approvals.tsx:26, as the discount details do.

Minor observation: for an annual event that occurs twice in the upcoming list, the event selector (Discounts.tsx:132) shows only the later date. The association itself is correct.

### Browser console

No uncaught exceptions. Messages seen: a missing vite.svg icon, two Ant Design deprecation warnings on the salesperson pages, a 404 for the unset PETROL_RATE_PER_KM setting, and map requests stopped by the isolation policy. Expected 400 and 409 responses came from deliberate invalid actions, and the 500 is defect 1. Parallel runs on one account sometimes reached the existing limit of 100 requests a minute (429). Layout runs that this stopped were repeated on separate accounts and passed.

### Repeating the checks

The scripts are in phase6b-browser. Start the isolated API and Vite as in report 40, using rs_crm_phase6_dashboard_test. Renew the eleven synthetic passwords to one temporary value and pass it as PHASE6_FIXTURE_PASSWORD, with DATABASE_URL set for the process. Run from slar-crm:

    node docs/marketing-automation/phase6b-browser/discounts.cjs C
    node docs/marketing-automation/phase6b-browser/approvals.cjs C
    node docs/marketing-automation/phase6b-browser/calendar.cjs C
    node docs/marketing-automation/phase6b-browser/roles.cjs admin,warehouse
    node docs/marketing-automation/phase6b-browser/display.cjs mobile-hi dealer_admin

Use a new suffix for each run (A and B are taken). roles.cjs takes off as a second argument when the API runs with marketing disabled. display.cjs takes desktop, tablet or mobile with en or hi, then an account. Low contrast and untranslated text are printed for review and do not fail the run. Do not run two processes on one account at once. Representative images are in phase6b-browser/screenshots.
