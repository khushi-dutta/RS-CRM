# Discount calculation and eligibility

Use Prisma Decimal with precision 40 for price arithmetic and currency amounts rounded half-up to two places. Allowed input matches numeric(18,2) and numeric(12,3) capacity. Positive fixed/percentage discounts, percentage at most 100, positive optional cap, ordered capacity bounds and a strictly increasing validity period are validated. A discount never exceeds original price or an applicable cap.

| Test input | Discount | Final |
|---|---:|---:|
| ₹300,000, fixed ₹10,000 | ₹10,000 | ₹290,000 |
| ₹300,000, 5% | ₹15,000 | ₹285,000 |
| ₹300,000, 5%, cap ₹10,000 | ₹10,000 | ₹290,000 |

Eligibility requires matching currency, minimum order, supplied capacity if bounded, selected project category and normalized exact location. The validity interval is inclusive at the start and exclusive at expiry. A stored offer also needs approved status and a distinct active reviewer and submitter for the exact revision. Preview arithmetic may be displayed even when an offer is ineligible. It never writes quotation, invoice, payment or customer values. The UI uses IST midnight for entered dates and formats currency to two decimal places.

Event associations require a same-scope non-archived event and overlap with an actual occurrence in the event timezone. The calendar occurrence helper supports annual projection. Linked validity windows are limited to 366 calendar days. Phase 5's event lock and linked-record mutation guard protect associations. Archive or retain old offers rather than silently deleting them. Movable festivals continue to require manual yearly verification.
