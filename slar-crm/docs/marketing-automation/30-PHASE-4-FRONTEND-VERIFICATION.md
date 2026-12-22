# Frontend verification

Browser evidence used the running local CRM with synthetic logins, real PostgreSQL and the existing API. No new frontend runner or dependency was installed.

| Scenario | Method and result |
|---|---|
| Signed out | Browser redirected /admin/marketing to /login |
| Disabled | Browser passed ten login, dashboard, navigation and sign-out checks. Admin had 9 sidebar buttons, dealer admin 11. No festival entry. Admin deep link showed Marketing is disabled |
| Malformed capability | Local harness omitted required fields. Browser kept the Admin dashboard usable and hid Marketing. Deep link showed an error and retry. Real responses restored access |
| Enabled Admin | Browser verified overview, settings, breadcrumbs, current flags, unprovisioned scope, cancel, confirmed creation, real audit row and recent activity. Existing Overview still returned to Administrator Console |
| Future routes | Keyboard Enter opened all eleven translated placeholders with expected phase labels |
| History | Browser filtered by action and future date, observed empty state, cleared and refreshed. Limit 1 advanced to empty page 2 and Previous restored the real record |
| Unauthorized roles | Calling staff and salesperson returned to their dashboards on Admin history deep links. Dealer staff saw access denied. No previous Admin audit data appeared |
| Dealer | Browser showed 25 buttons including the 11 existing entries. Dealer had no company selection or history. Confirmed dealer creation returned a dealer-only row. Company deep link returned to Dealer Overview. Subsequent Admin login returned only company history |
| Dealer A and B | Existing PostgreSQL integration tests exercised both directions and foreign scope IDs. The browser exercised one allowlisted dealer and company, not two dealers |
| Responsive | Browser checked 1280×720 desktop, 820×1040 tablet audit and 390×844 mobile overview and audit. No measured main content overflow. Mobile drawer, desktop collapse/expand, keyboard navigation and dark/light switching worked |
| Console | No captured browser error entries during the exercised sessions |
| Languages | English browser run. English and Hindi resources checked for matching marketing keys. Hindi visual layout was not separately exercised |

Loading and network handling were inspected in code. The malformed response was an injected negative case. Packet loss, expiry during a mutation, live role revocation, simultaneous multiple grants and full screen-reader testing were not independently simulated. No claim of complete UI coverage.

Screenshots provided with the local completion report include the disabled sidebar, authorized Overview, Settings, history, dealer, mobile and dark views. They remain outside Git. The disabled comparison is from the Phase 4 candidate. The original navigation definition was compared by source diff.
