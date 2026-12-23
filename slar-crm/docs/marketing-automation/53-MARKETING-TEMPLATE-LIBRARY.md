# Marketing template library

Code: backend/src/marketing/services/templates.ts and frontend/src/marketing/Templates.tsx. The library uses MarketingTemplate. Legacy CampaignTemplate records and pages are untouched.

## Contents

| Part | Email | Facebook and Instagram |
|---|---|---|
| Name, language (en, hi), category | Yes | Yes |
| Subject | Required | Not available |
| body | HTML with the tags in report 54 | Caption as plain text, up to 5,000 characters for Facebook and 2,200 for Instagram |
| textBody | Optional. Created from the HTML when empty | Not available |
| ctaText, ctaUrl | Both or neither | Text, optional link |
| hashtags | Not available | Up to 30 |

textBody, call to action and hashtags are stored in the branding JSON column, because the table has a single body column. The variables column is calculated by the server.

Categories: festival greeting, festival discount, promotional offer, company anniversary, national holiday, seasonal solar campaign, solar awareness, consultation invitation and custom. No sample wording is shipped, so no unverified subsidy, saving or warranty claim is introduced.

Media references are not supported. MarketingTemplate has no media relation, and uploads belong to a later phase.

## Versions

Name, channel and language identify a template. An edit adds the next version and archives the previous row, whose content never changes. Only the newest active version can be edited or archived. Any version can be read and duplicated. A duplicate starts at version 1 under a new name, or under the same name in the other language. Archived templates cannot be restored directly; duplicate them.

Campaign content is stored separately in MarketingContent. Template changes never affect it.

## Variables

customerName, companyName, festivalName, eventName, discount, offerCode, validUntil, contactNumber, website and bookingLink, written as {{customerName}}. customerName covers the suggested name variable. Public posts cannot use customerName. Other names and malformed braces are refused when saving and previewing.

## Preview values

Previews use values marked as samples. When an event or offer is selected, its facts come from the scoped records and replace the samples completely. A fact the record lacks, such as an offer code, is reported as missing and shown as [offerCode]. An unverified event date or an offer that is not approved and active shows a warning not to publish. Phase 8 must treat missing values and these warnings as blocking.
