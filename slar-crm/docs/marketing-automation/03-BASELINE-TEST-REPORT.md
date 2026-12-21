# Baseline test report

Run from slar-crm on Windows against 1ee5f84a4ee7f4613524a96f41750d981acd22cf. Used npm 11.7.0 and Node 20.20.2 via npx and its cached bin directory first on PATH. CI uses Node 20. No dependency upgrades. All test secrets process-only. Redis disabled with DISABLE_REDIS=true, dummy JWT secret, DATABASE_URL pointed to an unused loopback port 1 for tooling. backend/jest.setup.js supplies its own test defaults. TEST_DATABASE_URL absent. No migration, database setup, service credentials or delivery.

Command | Result
---|---
`npx.cmd --yes --package=node@20 -c "node -v && npm ci --no-audit --no-fund"` | Pass, 1433 packages, dependency deprecation warnings
`npm.cmd run build --workspace=shared` | Pass
`node_modules\.bin\prisma.cmd validate --schema=backend/prisma/schema.prisma` | Pass
`node_modules\.bin\prisma.cmd generate --schema=backend/prisma/schema.prisma` | Pass
`node_modules\.bin\tsc.cmd -p backend/tsconfig.json --noEmit` | Pass
`node_modules\.bin\tsc.cmd -p frontend/tsconfig.json --noEmit` | Pass
`npm.cmd test --workspace=backend -- phase1-security phase2-access phase3-money phase4-workflows phase6-lifecycle --runInBand --forceExit` | Pass, five CI suites and 31 tests
`npm.cmd test --workspace=backend -- geo.test solar-calculator.test team-hierarchy-simple.test team-hierarchy.test --runInBand --forceExit` | Pass, four suites and 88 tests
`npm.cmd test --workspace=backend -- --runInBand --forceExit` | Pass with exclusions, 10 suites passed, 127 passed, 37 skipped in 3 suites. Includes earlier subsets
`npm.cmd run build --workspaces --if-present` | Pass, backend tsc, frontend tsc and Vite, shared tsc. Large chunk warning
`npm.cmd run lint --workspace=backend` | Pass with 16 warnings, no errors
`npm.cmd run lint --workspace=frontend` | Fail, 21 errors and 106 warnings. Includes conditional React hooks, banned ts-nocheck directives and missing effect dependencies

## Existing issues and exclusions

No frontend test script. auth, campaigns and escalation-log suites use their own describeWithDatabase guard. No TEST_DATABASE_URL for a disposable local PostgreSQL database. Do not point cleanup tests at retained data. Hierarchy integration tests cover unauthenticated responses. Jest used forceExit as in CI. Clean shutdown remains unverified. Deprecation warnings included express-rate-limit. No changes to dependencies, scripts or tests.

## Local checks

- `npm.cmd run dev --workspace=frontend -- --host 127.0.0.1` reported ready on 3005 per vite.config.ts despite README 3000. Browser and Invoke-WebRequest timed out. Retried outside sandbox with `npm.cmd run dev --workspace=frontend -- --host 127.0.0.1 --port 3006 --strictPort`. Browser rendered http://127.0.0.1:3006/login with email, password, continue and forgot-password controls. Stopped both temporary servers.
- After build, from backend with fresh process-only dummy JWT secrets, disabled Redis and unused database port, ran the following isolated liveness probe. HTTP 200 ok. No normal main listener or cron startup, database readiness or authenticated dashboard verification. No external provider tests. Missing voice and Maps keys generated warnings.

```
node -e "const {app}=require('./dist/index');const s=app.listen(4000,'127.0.0.1',async()=>{const r=await fetch('http://127.0.0.1:4000/health');console.log(r.status,(await r.json()).status);s.close();process.exit()})"
```

## Phase 1B repeatability check

Same checkout, Node 20.20.2 and installed lockfile dependencies. Executed from slar-crm with temporary process-only settings, Redis disabled, random signing secrets and an unreachable loopback database placeholder for the initial build checks. No environment file changes.

Command | Outcome
---|---
`npm.cmd run build --workspace=shared` | Pass
`node_modules\.bin\prisma.cmd validate --schema=backend/prisma/schema.prisma` | Pass
`node_modules\.bin\tsc.cmd -p backend/tsconfig.json --noEmit` | Pass
`node_modules\.bin\tsc.cmd -p frontend/tsconfig.json --noEmit` | Pass
`npm.cmd test --workspace=backend -- --runInBand --forceExit` | Initial run without TEST_DATABASE_URL reproduced 10 suites and 127 tests passed, 3 suites and 37 tests guarded
`npm.cmd run lint --workspace=backend` | Pass, 16 warnings
`npm.cmd run lint --workspace=frontend` | Fail, 21 errors and 106 warnings
`npm.cmd run build --workspaces --if-present` | Pass for backend, frontend and shared, including Vite production bundling

See 10 for infrastructure and final test disposition. The comparison in 11 uses the retained Phase 1A lint logs. No new diagnostic was found. Existing frontend failures are accepted as baseline for this phase only.

## Final Phase 1B database results

The Phase 1A exclusions above are historical. With TEST_DATABASE_URL and DATABASE_URL scoped to rs_crm_marketing_test, repeated `npm.cmd test --workspace=backend -- --runInBand --forceExit` twice on host Node 22.14.0. Both runs passed 13/13 suites and 164/164 tests with zero failures or skips (51.888 s and 46.244 s). The prior 37 skipped cases in auth.test.ts, campaigns.test.ts and escalation-log.test.ts ran unchanged. The results are repeat runs of the same suite. Jest still uses forceExit. No frontend test script exists. See 10–12 for evidence, exclusions and safe reuse.
