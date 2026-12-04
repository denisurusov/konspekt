```yaml
id: task-konspektor-extension
type: task
title: Land the Konspektor VS Code mind-map extension (PR 124) and make it installable
status: resolved
summary:
  origin: machine
  pinned: false
  updatedAt: 2026-12-04T19:06:10Z
review: accepted
provenance:
  sourceRef: ni:///sha-256;FQAyKp8U8moL16vjFbtas_LPxr7znoX1Ek7EW_BeFDM
  conversationId: konspektor-pr-124
  timestamp: 2026-12-04T19:06:10Z
  confidence: 0.7
createdAt: 2026-12-04T19:06:10Z
updatedAt: 2026-12-04T19:24:58Z
```
# Task: Land the Konspektor VS Code mind-map extension (PR 124) and make it installable

Konspektor, contributed by Jan Rock in PR #124, is a VS Code extension and a
Node CLI under `extensions/konspektor/` that write a konspekt instance as one
self-contained HTML mind map. PR #125 carries #124's three commits unchanged
plus review fixes, docs and release tooling.

**Done when.** #125 is merged to `main` with a merge commit (so #124 closes as
merged); the page is written to `.konspekt/konspektor.html`, outside the
instance, and `setup/init.mjs` adds it to an adopter's `.gitignore`;
`setup/README.md` and the deck (`docs/index.html`, "In your IDE") describe it;
`.github/workflows/konspektor-test.yml` runs its tests and
`.github/workflows/konspektor-release.yml` attaches a `.vsix` to a
`konspektor-v<version>` release.

**Resolved.** #125 merged as `67833dc` (#124 closed as merged); release
`konspektor-v0.1.0` carries `konspektor-0.1.0.vsix`, whose files match `main`.

**Open.** `src/parse.js` and `src/yaml.js` re-implement the reader in
`lib/conformance.mjs`; whether to share one reader is undecided.

Decomposes [[goal-observability]]. Produces [[artifact-konspektor]].
