# Konspektor

Version 0.1.0 (initial version)

A VS Code extension that reads a repository's `.konspekt` folder and writes
`.konspekt/konspektor.html`: one self-contained page showing the
project state as an expandable mind map. The page needs no server and no
network, so it also opens straight from disk in a browser.

[konspekt](https://github.com/finos-labs/konspekt) is an open standard for a
portable, human-readable record of a project's state. Konspektor reads its
[v1 serialization](https://github.com/finos-labs/konspekt/blob/main/spec/architecture/SERIALIZATION.md)
and writes nothing inside `.konspekt/instance/`. The page is generated output:
add `.konspekt/konspektor.html` to `.gitignore` rather than committing it.

## What the map shows

- The project at the root, nodes (goals, tasks, …) under it following
  `decomposes` edges, and noteworthy items, artifacts and waypoints under the
  node that `notes`, `produces` or is `marks`-ed by them. Entities with no
  parent are grouped at the root.
- Colour and label by kind (decision, assumption, fact, statement, constraint).
  A dashed outline means `review: proposed`. Superseded items are struck through.
- Selecting a card shows its text, review and status, connections, the
  transition history, and the source excerpt with a check that it still hashes
  to its file name.
- Search, filters by kind and review, pan and zoom, keyboard navigation, and
  links of the form `konspektor.html#<entity-id>`.
- Problems found while reading the instance (unreadable files, edges that point
  nowhere, tampered source excerpts) are listed behind an issues button.

## Commands

| Command | Effect |
| --- | --- |
| `Konspektor: Open Mind Map` | Regenerates the file and shows it in a panel beside the editor. The panel follows the entity file you have open, and "Open file" in the panel opens the entity. While the panel is open it refreshes when files under `.konspekt` change. |
| `Konspektor: Generate konspektor.html` | Writes the file. Nothing is written if the content is unchanged. |
| `Konspektor: Open konspektor.html in Browser` | Regenerates and opens the file in the default browser. |

Settings: `konspektor.autoGenerate` (rewrite on every change, default off) and
`konspektor.embedSources` (include source excerpt text, default on).

## Without VS Code

From this folder (`extensions/konspektor` in the konspekt repository):

    node bin/konspektor.js <repo>               # write the file
    node bin/konspektor.js <repo> --check       # exit 1 if it is missing or stale
    node bin/konspektor.js <repo> --no-sources  # leave source excerpts out

`<repo>` is any path at or below the root of a repository with a `.konspekt`
folder. It defaults to the current directory.

## Develop

From this folder:

    npm test             # node --test, no dependencies to install
    npm run package      # build konspektor-<version>.vsix with vsce

Open this folder as the workspace root in VS Code and press F5, choosing the
"VS Code Extension Development" debugger, to start an Extension Development
Host. Or build the `.vsix` with `npm run package` and install it with
"Extensions: Install from VSIX…". The `.vsix` is a build output and is not
committed.

## Release

Set `version` in `package.json`, merge, then push a matching tag:

    git tag konspektor-v<version> && git push origin konspektor-v<version>

`.github/workflows/konspektor-release.yml` runs the tests, packages
`konspektor-<version>.vsix`, and attaches it to a GitHub release for the tag. If
the repository secret `VSCE_PAT` is set, it also publishes the same package to
the Visual Studio Marketplace under the `publisher` named in `package.json`.

The extension has no runtime dependencies. Front matter is read with a small
parser for the YAML subset the konspekt serialization uses (`src/yaml.js`);
anchors and tags are rejected rather than guessed at. The output is a pure
function of the instance, so regenerating an unchanged instance leaves the file
byte-identical.

## Contribute

Konspektor is maintained in the [Konspekt repository](https://github.com/finos-labs/konspekt/tree/main/extensions/konspektor).
See the repository's [contribution guide](../../CONTRIBUTING.md) before
opening a pull request. In particular, FINOS requires every commit to include
a Developer Certificate of Origin sign-off (`git commit -s`).

## License

Distributed under the [Apache License, Version 2.0](http://www.apache.org/licenses/LICENSE-2.0).

SPDX-License-Identifier: [Apache-2.0](https://spdx.org/licenses/Apache-2.0)
