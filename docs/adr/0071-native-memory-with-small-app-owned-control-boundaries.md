# ADR-0071: Native Memory with small app-owned control boundaries

Status: Accepted for implementation; deployment and real-user migration are not authorized by this ADR.

The old profile-memory extraction/consolidation system was inconsistent. Comparative synthetic evaluation favored native Hindsight; rebuilding extraction around it lost that advantage. The replacement therefore pins upstream Hindsight to `9fb28dbd724dc1ce4da7cb4c49008e601db76c5f` and keeps native extraction/consolidation. This supersedes ADR-0045's local-only prohibition for the replacement; legacy storage remains for gated rollback/migration.

AlfyAI owns authenticated opaque tenant routing, personal/project scope, source revisions and revocation intent, deliberately requested edit/remove transformations, the existing job engine, and an atomic published read snapshot. It does not add another extractor, nightly truth reconciler, semantic index or background scheduler. Personal memory is available everywhere; project memory remains project-only. Only an explicit minimal project summary may cross that boundary.

A small supported native TenantExtension verifies versioned server-generated HMAC credentials and uses native tenant migrations. A supported HTTP extension attests the observed engine checkout and schema binding and provides bounded inference transport. This is app-owned auth/routing/load control, not an engine fork. One native process/replica is required. Native fan-out and app curation go through the same transport admission point; foreground work is observed through content-free leases in existing SQLite. Unknown activity defaults to one request, healthy explicit idle allows six. Partial tracking failures can weaken downshift visibility, never the hard six-request background bound; chat is not failed by tracking errors. No universal cap on all app/model traffic is claimed.

The operational cost is a private PostgreSQL/native service, two narrow native extensions and paired secret/image/database lifecycle. The setup and rotation boundary is [deploy/hindsight/README.md](../../deploy/hindsight/README.md). Native service identity, tenant isolation, integrated edit/remove/replay, publication, failures, local model load and restore must pass independently; source-smoke success does not imply full acceptance. Real-user migration is separately authorized and preserves opt-outs. No destructive legacy schema cleanup is part of this implementation.

## Note, 2026-12-27: Hindsight only

The owner decided that Hindsight becomes the only Memory, in three releases ([plan](../superpowers/plans/2026-12-27-memory-native-only-plan.md)). This changes what is written above as follows.

- **New accounts start on Hindsight**, in the write that creates them. `HINDSIGHT_NEW_ACCOUNTS_ENABLED=false` remains as an emergency pause.
- **The app's own worker serves every account**, with a lane for each: its own turn, pause and sign of life. One service per account was rejected, because each had to be pinned to a release and stopped at every deploy, and a new account would have needed someone to install one. Memory still runs one job at a time.
- **A bank repairs itself.** A chat whose facts reached Hindsight but could not be published used to block its whole bank until an operator stepped in. It is now tried once more and then taken out of Hindsight, so the account's other chats go on, and it is kept for an administrator to retry. This stays within the boundary above: a coordinator on the job engine's tick, no scheduler and no truth reconciler of its own.
- **Administrators see and act on every account's Memory** by counts, times and code words, never by what it says.
- **One account starts over empty** instead of being moved: the one the permanent tester rule keeps out of every migration.

Release 1 (this note) removes nothing. The old extraction and consolidation, their settings and the migration tools go in Release 2, and their tables in Release 3, which cannot be undone except from a backup. The rollback this ADR keeps legacy storage for ends there. Each production step still needs the owner's own go-ahead.

The engine pinned above has moved since: the current pin is `HINDSIGHT_ENGINE_COMMIT` in `src/lib/server/services/memory-profile/contracts.ts`.
