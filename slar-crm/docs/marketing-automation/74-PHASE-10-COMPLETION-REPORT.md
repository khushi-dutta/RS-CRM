# Phase 10 completion and verification

**READY FOR INTEGRATION.** Phase 10 is isolated on `feature/marketing-phase10`. The starting snapshot was `509133baff5f810fa22be9d46b531e758ab8819a`. The backend, frontend and shared trees match verified Phase 9 commit `9ff55dbd1387a62d3da301aa379d6387572fee08`.

The existing implementation was preserved in `01833feac6f899094f60a00e6ae6d57beb6d010a` and `cf60fd17061e243b5e12b37a2e4dc5a21fc11218`. Finalization restored the standard Marketing permission check for reminders, fixed offline BullMQ shutdown, and made readiness check the queue namespace. It also corrected browser fixture navigation on paginated event lists and added focused Instagram, restart and history checks.

## Delivered

- Campaign Scheduling supports approved email, Facebook and Instagram campaigns in dry-run mode. It displays queue and scheduler health, upcoming work, attempts and uncertain outcomes. Users can pause, resume, cancel, reschedule and reconcile eligible work in their own scope.
- Recurring event choices include the exact date and year. The approved campaign stores the occurrence separately from the UTC execution instant. Historical unknown dates stay null. Scheduling checks the verified event and promotion at the requested time and again when the work runs.
- Preparation reminders use the existing in-app notification table. The recipient must still have access to the Marketing scope. A reminder never changes campaign or approval state.
- Input is minute-precision in the selected timezone, with Asia/Kolkata as the default. UTC stores the execution instant. Nonexistent daylight-saving times are rejected and repeated times resolve to the earlier instant. The five-second dispatch cycle is a polling interval.

## Database and recovery

Migration `20261225000000_add_marketing_scheduling` was used unchanged. The fresh rehearsal applied 14 migrations. A separate populated rehearsal applied the first 13, inserted nine synthetic rows, then applied the actual fourteenth migration. Row counts and SHA-256 fingerprints matched across all 53 original tables. The event-linked promotion and campaign retained their original associations and null occurrence dates. The invoice remained ₹147,500 total, ₹47,500 paid and ₹100,000 due. Prisma reported no schema difference on the upgraded database.

PostgreSQL owns schedule state, attempts and delivery outcomes. The partial unique index allows only one open schedule per campaign across `PENDING`, `QUEUED`, `RUNNING`, `PAUSED` and `UNCERTAIN`. Scoped foreign keys and an immutable binding protect the stored references. The worker also revalidates the exact approved content, account and recipients. Deterministic queue IDs include the schedule ID, generation and attempt count. Dispatch can republish a `QUEUED` row after a failed handoff or missing Redis job. An atomic claim starts one attempt. A worker renews its 60-second lease every 15 seconds. Recovery marks expired attempts abandoned and consults existing delivery records before continuing.

Retries use bounded exponential backoff and repeat only eligible work that can be retried safely. Unknown provider outcomes remain visible for reconciliation. The worker rechecks consent, unsubscribe, suppression, authorization, exact approval, promotion, media, channel switches and current schedule state. Emergency stop persists per scope and is checked again immediately before provider invocation. Work already past that boundary can finish. No exactly-once guarantee is made for external providers.

## Redis and BullMQ

Authenticated Redis 7.2.16 on loopback port 56379 was verified against the approved package checksum and the installed executables and DLLs. It uses protected mode, a restricted key namespace, append-only persistence and `noeviction`. BullMQ 4.18.3 used real Redis with isolated names. The allowed namespace reported ready, a denied prefix reported unavailable, and append-only writes reported healthy. Redis was restarted during browser verification. A stored schedule survived the outage and ran once after recovery. An emergency stop also survived Redis and API restarts and held due work until explicit resume. The offline worker probe exited naturally after shutdown.

## Browser verification

| Area | Evidence |
| --- | --- |
| Email and event occurrence | Ten planning checks verified the two years, date validation, UTC storage and rescheduling. The browser runner's time limit interrupted the history steps after submission. The stored schedule completed once with both recipients passing, 1,126 ms after its scheduled instant. The history-only continuation passed 5/5, including the Email Automation result and completed-campaign exclusion. |
| Facebook, Discounts and reminders | 12/12 passed, including both festival years, persisted selection, one reminder notification, and a simulated Facebook result. The stored schedule completed in one attempt with one result. |
| Instagram | 4/4 passed, including the approved Instagram destination and a successful simulated execution in history. |
| Controls and audit | 9/9 passed for pause, resume, cancellation, an uncertain outcome, safe review and audit history. |
| Emergency stop | 7/7 passed, including protection across API and Redis restarts, audit history and execution only after explicit resume. The console check distinguishes temporary loopback disconnects during the intentional restart. |
| Redis outage and recovery | 5/5 while Redis was down and 3/3 after it returned. Work remained pending, the CRM stayed available and the pending campaign ran once after recovery. |
| Authorization, language and layout | 9/9 passed for dealer isolation, unauthorized access, Hindi labels, mobile layout and dark-mode contrast. The episode used the same frontend build. |
| Scheduler and Marketing disabled | 3/3 for each. Existing CRM pages continued to load. |

The browser harness used the isolated dashboard database, synthetic logins, and loopback ports 3007 and 4002. Its temporary copy of the production frontend omitted the external font import. All browser logs recorded an empty external-request list. Test processes use the retained loopback transport guard, with Redis and PostgreSQL on their dedicated local addresses.

## Automated verification

The final Jest process exited naturally with code 0 after 187.571 seconds. All 27 explicitly listed suites ran. The JSON manifest matched the expected paths exactly.

- Phase 9 baseline and prior phases passed 589/589, including all 164 original CRM tests.
- Phase 10 passed 56/56 across the two scheduling suites.
- Combined regression passed 645/645, with zero failed, skipped or todo tests and no reported open handles.

Machine-readable results are in %LOCALAPPDATA%/RSCRM-Phase10-Verification/full-result.json. The expected paths are in full-expected.txt and the raw runner output is in full-jest.log in the same directory.

The two isolated Phase 10 test databases each had 14 completed migrations, a matching migration-14 checksum and zero LIVE delivery rows after verification. Both used PostgreSQL 16.16. Browser logs recorded zero external requests. The loopback guard rejected one nonlocal TCP connection across verification and does not record its destination. Zero live marketing provider requests reached an external endpoint.

| Executed suite under backend | Tests passed |
| --- | ---: |
| `src/__tests__/auth.test.ts` | 6 |
| `src/__tests__/campaigns.test.ts` | 24 |
| `src/__tests__/escalation-log.test.ts` | 7 |
| `src/__tests__/geo.test.ts` | 7 |
| `src/__tests__/phase1-security.test.ts` | 10 |
| `src/__tests__/phase2-access.test.ts` | 10 |
| `src/__tests__/phase3-money.test.ts` | 4 |
| `src/__tests__/phase4-workflows.test.ts` | 4 |
| `src/__tests__/phase6-lifecycle.test.ts` | 3 |
| `src/__tests__/solar-calculator.test.ts` | 57 |
| `src/__tests__/team-hierarchy-integration.test.ts` | 8 |
| `src/__tests__/team-hierarchy-simple.test.ts` | 13 |
| `src/__tests__/team-hierarchy.test.ts` | 11 |
| `src/marketing/__tests__/api-foundation.test.ts` | 44 |
| `src/marketing/__tests__/audiences.test.ts` | 19 |
| `src/marketing/__tests__/configuration.test.ts` | 26 |
| `src/marketing/__tests__/discount-validation.test.ts` | 43 |
| `src/marketing/__tests__/discounts.test.ts` | 25 |
| `src/marketing/__tests__/email-events.test.ts` | 28 |
| `src/marketing/__tests__/emails.test.ts` | 53 |
| `src/marketing/__tests__/events.test.ts` | 32 |
| `src/marketing/__tests__/foundation.test.ts` | 19 |
| `src/marketing/__tests__/schedule-queue.test.ts` | 8 |
| `src/marketing/__tests__/scheduling.test.ts` | 48 |
| `src/marketing/__tests__/social-units.test.ts` | 26 |
| `src/marketing/__tests__/social.test.ts` | 41 |
| `src/marketing/__tests__/templates.test.ts` | 69 |
| **Total** | **645** |

Shared, backend and frontend production builds passed. Backend and frontend TypeScript checks and Prisma validation and generation passed. Lint matched all 143 baseline diagnostics by path, position, severity, rule and message, including 16 backend warnings, 21 frontend errors and 106 frontend warnings. Frontend lint retains its baseline nonzero exit. Existing dependencies, lockfiles, baseline tests and the previous thirteen migrations were preserved.

## Handoff and limits

See the [shared-file manifest](PHASE-10-SHARED-FILE-MANIFEST.md) and [integration requirements](PHASE-10-INTEGRATION-REQUIREMENTS.md) for merge-sensitive files, schema and API contracts, audit events, reminders and analytics. Integrate on top of verified Phase 9 so its final documentation is retained. Apply only the Phase 10 changes when integration is authorized.

Live email and social publishing remain closed. The Phase 10 worker is wired to mock providers. Live operation would require separate authorization, provider validation, approved permissions and production-supported Redis. Preparation reminders are in-app only. A scope stop cannot recall work the provider already accepted. To roll back application behavior, turn off `MARKETING_SCHEDULER_ENABLED` or use the verified earlier application build and retain the additive tables and audit history.

The shared PostgreSQL server and the dedicated Phase 10 Redis instance remain available. The branch has no integration, remote push or deployment.
