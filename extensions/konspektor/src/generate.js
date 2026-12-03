// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadInstance } = require('./parse');
const { renderHtml } = require('./render');

const OUTPUT_NAME = 'konspektor.html';

function outputFile(konspektDir) {
  return path.join(konspektDir, 'instance', OUTPUT_NAME);
}

function build(konspektDir, options = {}) {
  const model = loadInstance(konspektDir, options);
  return { model, html: renderHtml(model), outFile: outputFile(konspektDir) };
}

// Writes only when the bytes differ, so an unchanged instance leaves the file
// and its modification time alone.
function write(konspektDir, options = {}) {
  const result = build(konspektDir, options);
  const current = fs.existsSync(result.outFile) ? fs.readFileSync(result.outFile, 'utf8') : null;
  const changed = current !== result.html;
  if (changed) fs.writeFileSync(result.outFile, result.html);
  return { ...result, changed };
}

function isCurrent(konspektDir, options = {}) {
  const result = build(konspektDir, options);
  return fs.existsSync(result.outFile) && fs.readFileSync(result.outFile, 'utf8') === result.html;
}

module.exports = { build, write, isCurrent, outputFile, OUTPUT_NAME };
