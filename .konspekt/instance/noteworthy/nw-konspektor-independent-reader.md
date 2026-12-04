```yaml
id: nw-konspektor-independent-reader
kind: decision
review: accepted
provenance:
  sourceRef: ni:///sha-256;nZstvZ_TYal9rT4QwhRAmp0VCE6uHzSpILLJJAuumUs
  conversationId: konspektor-pr-124
  timestamp: 2026-12-04T19:50:36Z
  confidence: 0.8
createdAt: 2026-12-04T19:50:36Z
updatedAt: 2026-12-04T19:50:36Z
```
# Konspektor keeps its own instance reader, as the IntelliJ plugin does

Konspektor reads the instance with its own reader (`extensions/konspektor/src/parse.js`
and `src/yaml.js`), an independent implementation of the serialization, as the
IntelliJ plugin does with `InstanceReader.kt`. `lib/conformance.mjs` remains the
authoritative parser. No automated comparison of the two readers' output is
required; the reader's own tests cover its behaviour.

The extension cannot import `lib/conformance.mjs`: the extension is CommonJS,
`lib/conformance.mjs` is an ES module with no published package, and a `.vsix`
carries only `extensions/konspektor/`.

Noted by [[task-konspektor-extension]].
