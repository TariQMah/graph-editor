# Graph Editor Agent Instructions

This repository contains reusable graph document utilities and React primitives for node graph editors.

## Editor UX authority

- React workbenches and interactive examples apply the current shared `ui` conventions from `moritzbrantner/coding-agent-conventions`, especially `UI-008`, `UI-012`, and `UI-013`.
- `GraphCanvas` and its narrow interaction primitives own generic graph selection, marquee, pan/zoom, node dragging, rewiring, and connection gestures. Consumers may add domain semantics but must not independently reimplement the same physical interaction.
- Keep the graph workspace dominant. Property panels and command surfaces are contextual complements to direct canvas work, not replacements for selecting and manipulating graph objects.
- Fix generic interaction defects in the owning graph primitive and protect browser-dependent hit geometry, selection bounds, pointer capture, and viewport behavior with focused browser evidence.

## Domain vocabulary

Use `README.md`'s graph vocabulary for persistent entities versus transient connections, selections and viewport state. Read only the relevant architecture/tests for the affected behavior.

## Conventions

- `conventions.json` selects the applicable `moritzbrantner/coding-agent-conventions` modules; `.conventions/` and `conventions.lock.json` are the installed managed snapshot of them (read `.conventions/index.md`). Agents read the snapshot instead of fetching the live convention repository at task time.
- Per the shared `REPO-018`, the snapshot is a cache of the current authority, not a frozen policy revision. Refresh it with `coding-tooling conventions update` (preview with `coding-tooling conventions diff`) and commit the result; repair the repository or add a narrow exception below when current policy exposes an incompatibility.
- Never edit `.conventions/` by hand. `bun run check:conventions` (part of `verify` and CI) fails when the selection, the lock, or any managed file disagree.

## Repository-local convention exceptions

Each exception is deliberate and narrow; remove it once the repository conforms.

- `TS-003`, `TS-007`, `TS-008` and the other oxlint/oxfmt companion fragments (`TS-005`, `TS-006`, `REACT-004`, `VITEST-002`) are not yet composed into the repository-owned `.oxlintrc.json` or oxfmt configuration. `bun run lint` and `bun run format:check` enforce only the repository configuration. Adopting the fragments is one mechanical whole-repository change (curly braces, nested ternaries, import sorting across most source files) and belongs in its own PR, not mixed into feature work.
- `VITEST-001`: unit and integration tests keep the plain `*.test.ts(x)` suffix and share the single `bun run test` Vitest script. Browser tests are already separated as `*.e2e.spec.ts` (`bun run test:e2e`, Playwright) and benchmarks as `*.bench.ts` (`bun run bench`).
- `REPO-021`: besides the canonical `validate.yml` and `pages.yml` callers, `performance.yml` and `source-validation.yml` remain separate files. Both are `workflow_call` lanes that `validate.yml` invokes, kept as files so the performance and editor-core source lanes can also be dispatched manually.
- Package distribution: consumers currently pin graph-editor by Git revision, and the npm registry still serves the last release (`0.2.0`). Per `DEP-002`, version bumps, release notes headings and registry publication stay in a dedicated release change; `bun run check:package` keeps package metadata, export map, build entries, smoke coverage and the `RELEASE_NOTES.md` version consistent in the meantime.

## Public delivery

- The GitHub Pages playground is built by `bun run verify:pages` in `validate.yml`'s `pages-artifact` job on every pull request and `main` push. `pages.yml` runs only after `Validate` succeeds on `main`, reuses that exact source-bound artifact through the shared `build-artifact.yml`/`deploy-pages.yml` workflows, and deploys it without rebuilding. Keep the `pages-artifact` inputs identical in both files.
- Package export and metadata changes update `package.json` `exports`, the tsup entry list in `scripts.build`, and `scripts/smoke-package-exports.ts` together.
