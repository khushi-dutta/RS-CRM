# Backend architecture

The only executable change outside backend/src/marketing is an import and a mount in backend/src/index.ts after solar projects and before the global error handler. Existing middleware, rate limits, authentication, Prisma client and HttpError remain shared. No startup hook provisions data or registers jobs.

| Path under marketing | Responsibility |
|---|---|
| config/feature-flags.ts | Read process settings per call |
| routes/index.ts | Authenticate, disable caching, validate inputs and response projections, dispatch five handlers |
| validation/common.ts | Strict Zod schemas for IDs, enums, dates, offsets, IANA zones, normalized email, bounded text/search, currency format and unsigned decimal strings |
| services/access.ts | Resolve trusted actor, permissions and owner in a transaction |
| services/audit.ts | Provision scope and project its audit history |
| services/consent.ts and services/approval-guard.ts | Internal eligibility and revision checks |
| utils/errors.ts | Translate failures without exposing database internals |
| __tests__/configuration.test.ts and __tests__/api-foundation.test.ts | Configuration, validation, HTTP, policy and database tests |

PostgreSQL retains the Phase 2 ownership keys, composite references, uniqueness and integrity triggers detailed in 13–15. These constrain writes but cannot decide whether a caller may see a row. Services authorize reads and writes, check current consent and validate review freshness. No migration or dependency changed.

Future handlers must enter through authorized(), validate owner and target, use ctx.tx throughout, select explicit fields and validate output. Disable via the main flag or restore the previous application while retaining all tables. See 24 for the original-client exercise.
