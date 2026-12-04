```yaml
id: task-konspektor-marketplace-janrock
type: task
title: Publish Konspektor to the Visual Studio Marketplace under Jan Rock's publisher
status: open
summary:
  origin: machine
  pinned: false
  updatedAt: 2026-12-04T20:07:04Z
review: proposed
provenance:
  sourceRef: ni:///sha-256;hdGs0_RUv4lomf-JPWFldqkbwWbngxOJwRlqptu-mi4
  conversationId: konspektor-pr-124
  timestamp: 2026-12-04T20:07:04Z
  confidence: 0.8
createdAt: 2026-12-04T20:07:04Z
updatedAt: 2026-12-04T20:07:04Z
```
# Task: Publish Konspektor to the Visual Studio Marketplace under Jan Rock's publisher

**Owner:** Jan Rock (`janrockdev`), author of Konspektor. Not a declared
principal of this instance; the human maintainer accepts and resolves.

Konspektor is released to GitHub (`konspektor-v0.1.0`, `.vsix` asset) but not to
the Marketplace. `extensions/konspektor/package.json` names `"publisher": "janrock"`,
and `.github/workflows/konspektor-release.yml` runs `vsce publish` on a
`konspektor-v<version>` tag only when the repository secret `VSCE_PAT` is set.
On 2026-12-04, `marketplace.visualstudio.com/publishers/janrock` returned 404.

Steps:
1. Jan creates the Marketplace publisher `janrock`, or names the publisher ID
   he already uses; if it differs, `publisher` in `package.json` changes to it.
2. Jan creates an Azure DevOps personal access token with the Marketplace
   "Manage" scope. A repository admin stores it as the `VSCE_PAT` secret on
   `finos-labs/konspekt`. The token is never posted in an issue or pull request.
3. Bump `version` in `package.json`, merge, and push the matching
   `konspektor-v<version>` tag.

**Done when.** The release run for that tag completes the "Publish to the Visual
Studio Marketplace" step, and the extension is listed on the Marketplace under
the publisher in `package.json`.

Moving the listing to the `FINOS` publisher (used by Legend and CALM Canvas) is
not part of this task.

Decomposes [[goal-observability]]. Follows [[task-konspektor-extension]].
