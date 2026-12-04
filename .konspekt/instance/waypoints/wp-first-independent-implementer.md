```yaml
id: wp-first-independent-implementer
kind: milestone
timestamp: 2026-12-04T19:10:26Z
review: accepted
provenance:
  sourceRef: ni:///sha-256;nZstvZ_TYal9rT4QwhRAmp0VCE6uHzSpILLJJAuumUs
  conversationId: konspektor-pr-124
  timestamp: 2026-12-04T19:50:36Z
  confidence: 0.5
createdAt: 2026-12-04T19:50:36Z
updatedAt: 2026-12-04T19:50:36Z
```
# Waypoint: first implementation against the format by an independent party

Konspektor, a VS Code extension and CLI written by Jan Rock, reads a konspekt
instance with its own implementation of the serialization
([[nw-konspektor-independent-reader]]). It landed on `main` when PR #124 closed
as merged on 2026-12-04, through #125 (`67833dc`). It is the first
implementation against the format by someone other than the project's
maintainer; the IntelliJ plugin's reader is a second implementation by the
same author.

Scope: a reader, not a writer of the format.

Marks [[task-second-implementer]].
