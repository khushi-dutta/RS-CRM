# Phase 4 frontend architecture

The project retains React Router, Zustand authentication, the shared Axios client, TanStack Query, Zod, i18next, Lucide and the existing UI components. There is no new runtime, package or backend change.

| Under frontend/src | Responsibility |
|---|---|
| App.tsx | Lazy import and two protected child routes |
| layouts/AppShell.tsx | Append authorized navigation after existing groups |
| marketing/api.ts | Typed response validation, access query, provisioning and history requests |
| marketing/navigation.tsx | Navigation hook and shared page registry |
| marketing/Marketing.tsx | Route guard, shared workspace, overview, settings, scope selector and placeholders |
| marketing/History.tsx | Read-only table, phone rows, recent activity and filters |
| i18n/locales/en.json and hi.json | Matching marketing keys in the existing translation resources |

The shell does not wait for marketing. Eligible identities fetch capabilities and only proceed to me and scopes when enabled and authorized. The lazy page shares this access query. The server remains authoritative. Audit requests use separate keys. API requests have a ten-second timeout, query cancellation signals and no automatic query retries. Access is refreshed on mount, focus and a 60-second interval while active.

The existing client handles token renewal and session termination. Marketing failures render local translated states and hide unauthorized navigation. There are no provider clients or environment controls in this module. See 27–30 for the page behavior and verification.
