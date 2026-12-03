# Independent AlfyAI 3.0 verification

All 54 refresh slices are complete on the local integration branch. Please independently verify commit `24a6ffd79106368cf857af4e4b840da5e08d1fbf` in a separate worktree. The latest handoff documents are on `codex/ui-refresh` under `docs/plans/ui-refresh-2026-12/`.

1. Use Node 22. Set `PLAYWRIGHT_SKIP_BROWSER_GC=1`, run `npm ci`, and use the installed browsers. Do not run `playwright install`.
2. Run `scripts/gates.sh release <fresh-output-directory> --port <unused-base>`. Use disposable local accounts and data.
3. Walk [the 54 acceptance checks](OWNER-REVIEW.md) against the approved mockups at 1440 and 390 px, English and Hungarian, light and dark. Check the narrow Hungarian Board controls with the keyboard visible, menu focus during panel motion, and generated-file History after Knowledge reclassification.
4. Report the exact SHA, gate counts including skips, and any reproducible defects or visual differences. Include steps, viewport, language, theme and evidence for each finding. Keep the verification local.

## Existing evidence

The release gate passed in 15m28s. Typecheck reported zero errors and warnings. Vitest passed 30,508 with 10 skipped. Chromium passed 1,812 with 77 skipped, zero failures and zero flaky cases. The build, chunk limits, migrations, Python, Biome and pinned Fallow checks passed. The local gate logs are in `/private/tmp/alfyai-ui-refresh-release-24a6ffd7/run-CgFEBM`.

The [visual comparison](VISUAL-REVIEW.md) covers 528 app states, 488 reference captures, 320px Hungarian controls and normal and reduced motion. The [sweep report](Z2-SWEEP.md) explains the 187 remaining convention findings. Full slice history is in [PROGRESS.md](PROGRESS.md).

## Scope for review

Existing private-processing choices stay saved. New accounts start with it on. Restore is available for generated file families and preserves the originals. Uploaded files stay single-version. The published Privacy wording remains in place pending the owner's approval of the replacement and confirmation of 30-day production log retention. Real provider revocation and the live OwnTracks recorder were outside local fixture verification. Owner walkthrough and deployment approval remain separate.
