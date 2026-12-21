# Recovery runbook

Baseline main is 1ee5f84a4ee7f4613524a96f41750d981acd22cf. Check git status --short and git rev-parse main before switching. With a clean tree and unchanged main, git switch main returns to baseline. If main has advanced use git switch --detach 1ee5f84a4ee7f4613524a96f41750d981acd22cf. Preserve the feature branch. If dirty, stop and isolate changes. Phase 1 needs no database recovery.

For later releases trigger containment on cross-tenant visibility, duplicate sends, unexpected writes, failed health or legacy regression. Disable master and channels, force dry run, stop marketing producers and consumers, quarantine only their jobs and revoke provider access if needed. Preserve evidence and reconcile in-flight provider IDs. Published or sent content cannot be assumed reversible.

Restore the last compatible application artifact with flags off. Leave new tables dormant, preserve suppression and audit history, never flush shared Redis. Verify health, login, tenant boundaries, matrix totals, original cron and zero outbound activity. Compare database snapshots. Escalate data discrepancies for reviewed recovery on a separate restore. Resume only after reconciliation, regression signoff and explicit approval.
