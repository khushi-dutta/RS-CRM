# Phase 5 regression and restart

The two migrated databases were rs_crm_phase5_api_test and rs_crm_phase5_dashboard_test on 127.0.0.1 port 55439. Both had 11 migrations. Keep PostgreSQL running throughout. No production access or schema change.

## Automated checks

From slar-crm with the guarded API test environment, run npm.cmd test --workspace=backend -- --runInBand --forceExit=false --detectOpenHandles. The first run exposed a concurrent edit returning 500. Mapping PostgreSQL serialization failures from the raw row lock to conflict fixed it. Final run exited naturally in 142.508 seconds with no reported open handles.

| Group | Passed |
|---|---:|
| CRM | 164 |
| Marketing database | 19 |
| Marketing security and API | 70 |
| Events | 32 |
| Total across 17 suites | 285 |

No skips or failures. Shared build, Prisma validation and generation, both TypeScript checks and production builds passed. Backend lint had 16 warnings. Frontend lint exited 1 with 21 errors and 106 warnings. All 143 diagnostics matched report 11 including locations, rules and messages. No lint rules changed.

## CRM

Disabled browser logins, dashboards and sign-outs passed for ADMIN, CALLING_STAFF, SALESPERSON, PROJECT_HEAD, DOCUMENTATION, WAREHOUSE, INSTALLATION, ACCOUNTANT, DEALER_ADMIN and DEALER_STAFF. Sidebar button counts respectively matched 9, 6, 6, 5, 3, 5, 4, 8, 11 and 3. Representative authenticated endpoints returned 200. Enabled checks covered admin, dealer admin, calling staff and dealer staff.

The 17-step API exercise passed raw lead, call outcome, conversion, visit, visit outcome, proposal, closing, department assignment, documentation, survey, BOM, stock, dispatch, delivery, installation, payment and completion. For 5.5 kW the ₹278,000 proposal less ₹78,000 subsidy produced a ₹200,000 invoice and matching synthetic payment. Panel inventory went from 20 to 10 after dispatching 10. Final states were PAID and COMPLETED. Duplicate phone and early survey returned 409, invalid warehouse input 400, unauthorized employee 403 and foreign dealer record 404.

Legacy template create/edit returned 201/200. Draft create returned 201. RUNNING and SCHEDULED each returned 503 COMING_SOON. Draft sent counts remained zero. The local S3 stand-in rejected two PUTs with 403. Storage success was outside the test. The outbound guard blocked its deliberate probe. No live provider traffic observed. Redis and workers stayed disabled.

## Repeating the isolated application restart

1. Verify loopback 55439 is already available. Do not cycle shared PostgreSQL. Check 3006, 4001 and mock 45994 are free. The original 3005 and 4000 were occupied by unrelated Node processes. Leave those alone.
2. Use separate temporary shells and the retained RSCRM-PG1B harness under LocalAppData. Strip provider credentials and proxy settings in child processes. Use guard5.cjs via NODE_OPTIONS --require, AWS_EC2_METADATA_DISABLED=true and AWS_ENDPOINT_URL_S3=http://127.0.0.1:45994. Resolve owner.dpapi privately under the same Windows user, construct DATABASE_URL only for the dashboard database above and generate fresh JWT and refresh secrets. Use approved synthetic logins only.
3. Set PORT=4001, FRONTEND_URL=http://127.0.0.1:3006, DISABLE_REDIS=true, AI_VOICE_ENABLED=false, MARKETING_ENABLED=true and MARKETING_DRY_RUN=true. Keep MARKETING_EMAIL_ENABLED, MARKETING_SOCIAL_ENABLED and MARKETING_AI_ENABLED false. Resolve MARKETING_DEALER_IDS from the test dealer admin. In backend run Node 20 with -r pointing to local5.cjs and dist/index.js. Verify loopback binding and /health before browsing.
4. In frontend use the local vite5.cjs preload with P4_CSP=1, VITE_API_URL=http://127.0.0.1:4001/api and VITE_SOCKET_URL=http://127.0.0.1:4001. Use Vite createServer with host 127.0.0.1, port 3006, strictPort true, /api and /socket.io proxies to http://127.0.0.1:4001 and ws true for Socket.IO. Override /api/staticmap to the local offline route before /api, and strip the remote font import in the temporary transform. Call listen. Do not change defaults or .env.
5. Check CORS, unauthenticated capabilities (401), Socket.IO polling and dashboard login. Stop only the verified owners of these application listeners, repeat steps 2–4 and check the stored events. Leave the shared database running. Test credentials are temporary and must be provisioned again for a future session.
