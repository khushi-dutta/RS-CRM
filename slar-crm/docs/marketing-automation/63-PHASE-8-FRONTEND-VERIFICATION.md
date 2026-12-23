# Phase 8 frontend verification

Run on 23 December 2026 in installed headless Chrome with real mouse and keyboard input events. The API ran at http://127.0.0.1:4001 and Vite in development mode at http://127.0.0.1:3006, using rs_crm_phase8_dashboard_test and synthetic accounts. MARKETING_EMAIL_ENABLED was true only in this API process, with dry run on, the mock provider and no SendGrid settings.

## Results

| Script | Result | Covers |
|---|---|---|
| emails.cjs | 45 of 45 | Setup status, creation from a template, audience, event and approved offer, edit, refused content, sandboxed and personal preview, recipients, persistence after refresh, two approvals, opt-out page, suppression, dry run, disabled live controls, copy, cancel, audit, dealer isolation, denied roles |
| display.cjs desktop | 36 of 36 | 1440x900, English and Hindi, light and dark |
| display.cjs tablet | 36 of 36 | 820x1180, same combinations |
| display.cjs mobile | 36 of 36 | 390x844, same combinations, dealer account |
| disabled.cjs email | 7 of 7 | Email switch off: dry run and test message disabled and refused with 503, no delivery added, opt-out through an earlier link still recorded |
| disabled.cjs marketing | 10 of 10 | Marketing off: no menu or data, 503 from five endpoints, no delivery added, opt-out through an earlier link still recorded |

The layout runs found no page overflow, clipped control, raw translation key or text contrast below 3:1. The only English text on Hindi pages was the content of the synthetic English campaign.

In the main flow, four of five people had consent and were prepared. After approval one person opted out on the public page and one was suppressed. The prepared list stayed at four, two were eligible, and the dry run passed two and excluded two with the reasons. Every live figure stayed at zero.

## Defect found and corrected

Opening a second opt-out link in a tab that already showed the page kept the result of the first link, because only the URL fragment changed. The page now starts again for each link. The full flow, the desktop and tablet layouts, the lint and the production build were run after this correction. The mobile layout run was made before it.

Two incomplete runs were not application defects: one was stopped by a time limit of the test command, and one ended at the defect above.

## Phase 7 layouts

The tablet and mobile checks of the audience and template pages were repeated on the final source, as requested: tablet 40 of 40, mobile 36 of 36, and desktop 40 of 40.

## Browser console

No uncaught exceptions. The 400 responses came from deliberate invalid actions. The missing vite.svg icon is unchanged.

## Repeating the checks

The scripts are in phase8-browser and use lib.cjs from phase6b-browser. Its database guard now also accepts rs_crm_phase8_dashboard_test. Two Phase 7 scripts and verify-phase6-marketing.cjs now compare delivery counts with the start of the run instead of zero, because this database holds deliveries from before the upgrade.

Set DATABASE_URL and PHASE6_FIXTURE_PASSWORD as in report 47, and the same MARKETING_UNSUBSCRIBE_SECRET for the API and the scripts. Build the backend, then run from slar-crm:

    node docs/marketing-automation/phase8-browser/emails.cjs D
    node docs/marketing-automation/phase8-browser/dealer.cjs D
    node docs/marketing-automation/phase8-browser/display.cjs desktop
    node docs/marketing-automation/phase8-browser/disabled.cjs email

Use a new suffix for each run. A to C are taken. The main flow takes about seven minutes, because the scripts stay below the API limit. Representative images are in phase8-browser/screenshots.
