#!/usr/bin/env node
// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { write, isCurrent } = require('../src/generate');

const USAGE = `Usage: konspektor [path] [--check] [--no-sources]

Writes .konspekt/instance/konspektor.html for the konspekt instance at or above
[path] (default: the current directory).

  --check       write nothing; exit 1 if konspektor.html is missing or stale
  --no-sources  leave source excerpts out of the page
`;

function findKonspektDir(start) {
  let dir = path.resolve(start);
  if (path.basename(dir) === '.konspekt') return dir;
  for (;;) {
    const candidate = path.join(dir, '.konspekt');
    if (fs.existsSync(path.join(candidate, 'instance', 'project.md'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const positional = argv.filter((a) => !a.startsWith('--'));
  for (const flag of flags) {
    if (!['--check', '--no-sources', '--help'].includes(flag)) {
      process.stderr.write(`Unknown option ${flag}\n\n${USAGE}`);
      return 2;
    }
  }
  if (flags.has('--help') || positional.length > 1) {
    process.stdout.write(USAGE);
    return flags.has('--help') ? 0 : 2;
  }
  const konspektDir = findKonspektDir(positional[0] || process.cwd());
  if (!konspektDir) {
    process.stderr.write('No .konspekt/instance/project.md found at or above that path.\n');
    return 2;
  }
  const options = { embedSources: !flags.has('--no-sources') };
  if (flags.has('--check')) {
    const ok = isCurrent(konspektDir, options);
    process.stdout.write(ok ? 'konspektor.html is current.\n' : 'konspektor.html is missing or stale.\n');
    return ok ? 0 : 1;
  }
  const r = write(konspektDir, options);
  process.stdout.write(
    `${r.changed ? 'Wrote' : 'Unchanged'} ${r.outFile}\n` +
      `${r.model.entities.length} entities, ${r.model.edges.length} edges, ${r.model.issues.length} issue(s)\n`,
  );
  for (const issue of r.model.issues) {
    process.stdout.write(`  ${issue.level}: ${issue.file ? `${issue.file}: ` : ''}${issue.message}\n`);
  }
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 2;
}
