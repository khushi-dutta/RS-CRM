# Discount and approval API

Prefix /api/marketing. All calls require a valid CRM bearer identity and exactly one authorized scopeId query parameter. POST and PATCH use JSON. Responses use the existing success/data envelope.

| Method and suffix | Operation |
|---|---|
| GET /discounts | Paginated list (20 per page). Optional page, search, status, validity (current/future/expired), projectCategory, location, eventId |
| POST /discounts | Offer payload, 201 draft |
| GET /discounts/:id | Offer, effectiveStatus, latest approval and associated event |
| PATCH /discounts/:id | revision, updatedAt, offer. Unsubmitted draft only |
| POST /discounts/:id/replace | revision, updatedAt, offer. New draft row, 201 |
| POST /discounts/:id/submit | revision, updatedAt |
| POST /discounts/:id/archive | revision, updatedAt |
| POST /discounts/preview | offer and customer |
| POST /discounts/:id/preview | customer only, evaluates stored status and approval |
| GET /discounts/metrics | active and pending counts |
| GET /approvals | page and optional status, scoped results |
| POST /approvals/submit | target (promotion, campaign, content), targetId, revision, updatedAt |
| GET /approvals/:id | Submitted target, revision, actor, timestamps, decision and review capability |
| POST /approvals/:id/decision | revision, action (approve/reject), comments (required for rejection) |

Offer keys are name, description, code, discountType (FIXED or PERCENTAGE), discountValue, currency, maxDiscount, minOrder, minCapacityKw, maxCapacityKw, projectCategories, locations, startsAt, expiresAt, terms and eventId. Money and capacity are decimal strings, timestamps use explicit offsets, nullable optional fields default to null. projectCategories accepts RESIDENTIAL and COMMERCIAL, locations are normalized exact strings. Arrays may be empty to indicate unrestricted eligibility.

Customer preview takes price, currency, optional capacityKw, projectCategory and location. Returns original, discount, final, currency, reasons, validNow and eligible. Calculation preview for a draft always reports eligible=false. Scope, status, creator, reviewer and revision are server-controlled. Read [44](44-DISCOUNT-CALCULATION-AND-ELIGIBILITY.md) and [45](45-MARKETING-APPROVAL-WORKFLOW.md).

400 invalid input, 403 role/scope/self-review denial, 404 missing or foreign record, 409 duplicate code, immutable or stale version, invalid transition or concurrency conflict, 503 disabled. The API has no delete action.
