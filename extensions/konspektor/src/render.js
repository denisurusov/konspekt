// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MEDIA = path.join(__dirname, '..', 'media');

function asset(name) {
  return fs.readFileSync(path.join(MEDIA, name), 'utf8').replace(/\r\n?/g, '\n');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function cspHash(text) {
  return `'sha256-${crypto.createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

// The model as JSON that cannot end its own <script> element.
function embedJson(model) {
  return JSON.stringify(model)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// One self-contained page: no network, no external files. The same bytes work
// from disk in a browser and inside a VS Code webview. Scripts and styles are
// pinned by hash in the content security policy, so nothing an entity's text
// contains can run. The output depends only on the model.
function renderHtml(model) {
  const css = asset('viewer.css');
  const js = asset('viewer.js');
  if (/<\/script/i.test(js) || /<\/style/i.test(css)) {
    throw new Error('viewer assets must not contain a closing script or style tag');
  }
  const csp = [
    "default-src 'none'",
    `script-src ${cspHash(js)}`,
    `style-src ${cspHash(css)}`,
    "img-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="konspektor">
<title>${escapeHtml(model.project.title)} · konspektor</title>
<style>${css}</style>
</head>
<body>
<header class="bar">
  <div class="brand"><span class="mark">konspektor</span><h1 id="title"></h1><span id="stats" class="stats"></span></div>
  <div class="tools">
    <input id="search" type="search" placeholder="Search  /" aria-label="Search entities" autocomplete="off" spellcheck="false">
    <button id="expand" type="button">Expand all</button>
    <button id="collapse" type="button">Collapse</button>
    <button id="fit" type="button">Fit</button>
    <button id="issues" type="button" class="issues" hidden></button>
  </div>
</header>
<div id="filters" class="filters"></div>
<main>
  <section id="canvas" class="canvas" aria-label="Mind map">
    <div id="stage" class="stage"><svg id="links" class="links" aria-hidden="true"></svg><div id="cards" role="tree" aria-label="Project state"></div></div>
    <div class="zoom"><button id="zoom-out" type="button" aria-label="Zoom out">−</button><button id="zoom-in" type="button" aria-label="Zoom in">+</button></div>
  </section>
  <aside id="detail" class="detail" aria-label="Details"></aside>
</main>
<noscript>This page needs JavaScript to draw the map.</noscript>
<script type="application/json" id="konspektor-data">${embedJson(model)}</script>
<script>${js}</script>
</body>
</html>
`;
}

module.exports = { renderHtml, embedJson };
