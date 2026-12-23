# Phase 5 browser verification

Used synthetic accounts with the in-app browser, Vite on 127.0.0.1 port 3006 and the isolated API on port 4001. Reproduce with the settings in report 40.

1. With marketing disabled, sign in and out across the ten roles in report 40. No Calendar appeared. An anonymous Calendar visit reached login. An authenticated admin received the disabled state.
2. Enable dry-run marketing, allow only the fixture dealer and sign in as admin. Calendar initially required scope setup. Confirm Create scope in Settings. A blank name displayed “Enter an event name.”
3. Create Solar open house, edit it to include Surat, archive, locate under Archived and restore as draft. Clear filters and add Partner workshop and Winter showcase. Reload showed all three including the edit. Search for Surat produced one match. The singular English count needed a translation correction.
4. Switch between month, week and year. Move from the week of Dec 21 to Dec 28–Jan 3 and back. Today returns to the current period. Promotions showed both promotional rows. Overview showed the upcoming showcase with five days left. Opening it resolved the dated Calendar detail. Open duplicate as draft and cancel. Recent activity showed creation and restoration.
5. Switch accounts. Provision the separate dealer scope. Opening the same company event under the dealer route produced an empty calendar and a generic error without company details. Calling staff returned to their dashboard. Dealer staff saw access denied. No unexpected console errors observed. Stopping only the API and advancing to January produced an error and Try again with no stale rows.
6. Exercise Enter on navigation and account menu actions. Check Hindi labels, month, weekdays, status and filters, then return to English. The existing CRM shell remains partly English. Switch dark and back to light. Check desktop and viewport overrides 390×844 and 820×1040. Document and main widths measured 384 and 814 respectively. Reset viewport. This was a browser smoke check, not a screen reader audit or physical device test.

Local JPEG evidence uses the prefix phase5- with calendar, form, promo, overview, hindi, dark and mobile. Files stay outside Git. The procedure tests synthetic planning data only.
