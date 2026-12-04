```yaml
id: artifact-konspektor
name: Konspektor VS Code extension
kind: code
location: extensions/konspektor/
review: accepted
provenance:
  sourceRef: ni:///sha-256;FQAyKp8U8moL16vjFbtas_LPxr7znoX1Ek7EW_BeFDM
  conversationId: konspektor-pr-124
  timestamp: 2026-12-04T19:06:10Z
  confidence: 0.7
createdAt: 2026-12-04T19:06:10Z
updatedAt: 2026-12-04T19:06:10Z
```
# Artifact: Konspektor VS Code extension

A VS Code extension and Node CLI, at `extensions/konspektor/`, contributed by
Jan Rock. It reads `.konspekt/instance/` and writes `.konspekt/konspektor.html`:
one self-contained page that shows the instance as an expandable mind map, with
search, filters by kind and review, transition history, and source excerpts
checked against their hashes. Read-only; no runtime dependencies.

Produced by [[task-konspektor-extension]].
