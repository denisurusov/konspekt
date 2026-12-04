```yaml
id: task-actions-node24
type: task
title: Move GitHub Actions to Node 24 action runtimes
status: resolved
summary:
  origin: machine
  pinned: false
  updatedAt: 2026-12-04T19:46:58Z
review: accepted
provenance:
  sourceRef: ni:///sha-256;22bE4By8afoRxtRFTBlpUABK5WtGLrjvoVxZabl47Po
  conversationId: konspektor-pr-124
  timestamp: 2026-12-04T19:26:57Z
  confidence: 0.6
createdAt: 2026-12-04T19:26:57Z
updatedAt: 2026-12-04T19:46:58Z
```
# Task: Move GitHub Actions to Node 24 action runtimes

The `konspektor-release` run on 2026-12-04 (run 47406092976) warned that
`actions/checkout@v4` and `actions/setup-node@v4` target Node.js 20 and are
forced to run on Node.js 24.

Upgrade both actions to `@v7` (`checkout` v7.0.1, `setup-node` v7.2.0, both
`runs.using: node24`), and move the Node version the workflows' scripts run on
(`node-version`) from `"20"` to `"24"`:

- in the workflows under `.github/workflows/`;
- in the installed templates under `setup/components/` (conformance, notify),
  then re-run `node setup/init.mjs --add conformance --force` and
  `--add notify --force`, and check with `node setup/init.mjs --check`.

**Done when.** No `@v4` reference to either action remains, no workflow or
template sets `node-version: "20"`, the setup kit's drift check passes,
`node test/setup-init.test.mjs` passes, and the next run of each workflow has
no Node 20 deprecation annotation.

Decomposes [[goal-adoption]].

**Resolved.** `7bb3a5b` moved six workflows and three setup-kit templates to
`actions/checkout@v7`, `actions/setup-node@v7` and `node-version: "24"`.
Conformance, binding audit, review units, notify, `konspektor tests` and a
`konspektor release` dry run (run 47410413079, enabled by `workflow_dispatch`)
all ran with no Node 20 annotation.
