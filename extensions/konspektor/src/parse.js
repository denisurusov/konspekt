// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

// Konspektor's own reader over a konspekt instance: an independent
// implementation of the serialization (spec/architecture/SERIALIZATION.md),
// like the IntelliJ plugin's InstanceReader.kt (nw-konspektor-independent-reader).
// It cannot import lib/conformance.mjs: this extension is CommonJS, that file is
// an ES module with no published package, and a .vsix carries only this folder.
// Front matter is read by ./yaml.js (the YAML subset the serialization uses).
// The authoritative parser is lib/conformance.mjs (loadInstance); where the two
// disagree, that parser is right.

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseYaml } = require('./yaml');

// Folder name -> the `type` prefix used in edge and transition references.
const COLLECTIONS = {
  nodes: 'node',
  concepts: 'concept',
  noteworthy: 'noteworthy',
  artifacts: 'artifact',
  waypoints: 'waypoint',
};
const ENTITY_TYPES = new Set(Object.values(COLLECTIONS));

// Edge kinds that place an entity under a parent in the map. `marks` runs
// waypoint -> node, so the node is the parent and the edge is read backwards.
const TREE_KINDS = [
  { kind: 'decomposes', parent: 'from' },
  { kind: 'notes', parent: 'from' },
  { kind: 'produces', parent: 'from' },
  { kind: 'marks', parent: 'to' },
];

const HEADING_PREFIX =
  /^(noteworthy|goal|investigation|experiment|topic|task|note|concept|artifact|waypoint|node)\s*:\s*/i;

function splitFrontMatter(text) {
  const m =
    /^﻿?```ya?ml[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*(?:\r?\n|$)/.exec(text) ||
    /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { meta: null, body: text };
  return { meta: parseYaml(m[1]), body: text.slice(m[0].length) };
}

function splitHeading(body) {
  const m = /^\s*#\s+(.+?)\s*#*\s*(?:\r?\n|$)/.exec(body);
  if (!m) return { heading: null, rest: body.trim() };
  return { heading: m[1], rest: body.slice(m[0].length).trim() };
}

function splitRow(line) {
  const cells = [];
  let cur = '';
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let k = 0; k < inner.length; k++) {
    if (inner[k] === '\\' && inner[k + 1] === '|') {
      cur += '|';
      k++;
    } else if (inner[k] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += inner[k];
    }
  }
  cells.push(cur.trim());
  return cells;
}

// The Markdown pipe table in the text, as one object per row keyed by column
// name. Short rows read as empty trailing cells. A konspekt log file holds one
// table, and its rows may be separated by blank lines, comments or prose (the
// konspekt repository's own edges.md groups rows under changeset comments), so
// every later `|` line is a row, as in the reference reader. A repeated header
// and its rule are skipped.
function parseTable(text) {
  const lines = text.split(/\r?\n/);
  const isRow = (line) => line.trim().startsWith('|');
  const isRule = (line) => /^\s*\|[\s:|-]+\|?\s*$/.test(line);
  for (let k = 0; k + 1 < lines.length; k++) {
    if (!isRow(lines[k]) || !isRule(lines[k + 1])) continue;
    const columns = splitRow(lines[k]);
    const rows = [];
    for (let r = k + 2; r < lines.length; r++) {
      if (!isRow(lines[r]) || isRule(lines[r])) continue;
      const cells = splitRow(lines[r]);
      if (cells.length === columns.length && cells.every((c, idx) => c === columns[idx])) continue;
      const row = {};
      columns.forEach((c, idx) => {
        row[c] = cells[idx] === undefined ? '' : cells[idx];
      });
      rows.push(row);
    }
    return { columns, rows };
  }
  return { columns: [], rows: [] };
}

// ni:///sha-256;<base64url> -> lowercase hex of the same digest, or null.
function niToHex(ref) {
  const m = /^ni:\/\/\/sha-256;([A-Za-z0-9_-]{43})$/.exec(String(ref || ''));
  return m ? Buffer.from(m[1], 'base64url').toString('hex') : null;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out.sort();
}

function firstSentence(text, max = 90) {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat === '') return '';
  const end = flat.search(/[.!?](\s|$)/);
  const s = end === -1 ? flat : flat.slice(0, end + 1);
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

function str(v) {
  return v === null || v === undefined ? null : String(v);
}

function readEntity(file, instanceDir, type, issues) {
  const rel = path.relative(instanceDir, file).split(path.sep).join('/');
  const { meta, body } = splitFrontMatter(fs.readFileSync(file, 'utf8'));
  if (!meta) {
    issues.push({ level: 'error', file: rel, message: 'No YAML front matter; file skipped.' });
    return null;
  }
  const stem = path.basename(file, '.md');
  const id = str(meta.id) || stem;
  if (id !== stem) {
    issues.push({ level: 'warn', file: rel, message: `id "${id}" does not match the file name.` });
  }
  const { heading, rest } = splitHeading(body);
  const prov = meta.provenance && typeof meta.provenance === 'object' ? meta.provenance : {};
  const title =
    str(meta.title) ||
    str(meta.label) ||
    str(meta.name) ||
    (heading && heading.replace(HEADING_PREFIX, '')) ||
    firstSentence(rest) ||
    id;
  return {
    ref: `${type}:${id}`,
    type,
    id,
    subtype: type === 'node' ? str(meta.type) : str(meta.subtype),
    kind: str(meta.kind),
    title,
    status: str(meta.status),
    review: str(meta.review),
    confidence: typeof prov.confidence === 'number' ? prov.confidence : null,
    conversationId: str(prov.conversationId),
    occurredAt: str(meta.timestamp),
    sourcedAt: str(prov.timestamp),
    createdAt: str(meta.createdAt),
    updatedAt: str(meta.updatedAt),
    sourceRef: str(prov.sourceRef),
    source: null,
    aliases: Array.isArray(meta.aliases) ? meta.aliases.map(String) : [],
    location: str(meta.location),
    body: rest,
    file: rel,
    supersedes: [],
    supersededBy: [],
  };
}

function readSources(instanceDir, embed, issues) {
  const sources = {};
  const dir = path.join(instanceDir, 'sources', 'sha-256');
  for (const file of walk(dir)) {
    const hex = path.basename(file, '.md');
    const bytes = fs.readFileSync(file);
    const verified = crypto.createHash('sha256').update(bytes).digest('hex') === hex;
    const rel = path.relative(instanceDir, file).split(path.sep).join('/');
    if (!verified) {
      issues.push({ level: 'error', file: rel, message: 'Source excerpt does not hash to its file name.' });
    }
    sources[hex] = { file: rel, verified, text: embed ? bytes.toString('utf8') : null };
  }
  return sources;
}

function buildTree(project, entities, edges, issues) {
  const byRef = new Map(entities.map((e) => [e.ref, e]));
  const parentOf = new Map();
  const childrenOf = new Map();
  const isAncestor = (maybeAncestor, ref) => {
    for (let at = ref; at; at = parentOf.get(at)) if (at === maybeAncestor) return true;
    return false;
  };
  for (const { kind, parent } of TREE_KINDS) {
    for (const edge of edges) {
      if (edge.kind !== kind || edge.review === 'rejected') continue;
      const p = parent === 'from' ? edge.from : edge.to;
      const c = parent === 'from' ? edge.to : edge.from;
      if (!byRef.has(p) || !byRef.has(c) || parentOf.has(c)) continue;
      if (isAncestor(c, p)) {
        issues.push({ level: 'warn', file: 'edges/edges.md', message: `Edge ${edge.id} would make a cycle; not used for the map.` });
        continue;
      }
      parentOf.set(c, p);
      if (!childrenOf.has(p)) childrenOf.set(p, []);
      childrenOf.get(p).push(c);
    }
  }
  const subtree = (ref) => ({ ref, children: (childrenOf.get(ref) || []).map(subtree) });
  const byAge = (a, b) =>
    (a.createdAt || '').localeCompare(b.createdAt || '') ||
    a.id.localeCompare(b.id, undefined, { numeric: true });
  const loose = entities.filter((e) => !parentOf.has(e.ref)).sort(byAge);
  const children = loose.filter((e) => e.type === 'node').map((e) => subtree(e.ref));
  const groups = [
    ['concept', 'Concepts'],
    ['waypoint', 'Unattached waypoints'],
    ['noteworthy', 'Unattached noteworthy'],
    ['artifact', 'Unattached artifacts'],
  ];
  for (const [type, title] of groups) {
    const members = loose.filter((e) => e.type === type);
    if (members.length) {
      children.push({ group: `group:${type}`, title, children: members.map((e) => subtree(e.ref)) });
    }
  }
  return { ref: `project:${project.id}`, children };
}

function loadInstance(konspektDir, options = {}) {
  const embedSources = options.embedSources !== false;
  const instanceDir = path.join(konspektDir, 'instance');
  const projectFile = path.join(instanceDir, 'project.md');
  if (!fs.existsSync(projectFile)) {
    throw new Error(`No konspekt instance at ${instanceDir} (project.md is missing).`);
  }
  const issues = [];

  const pm = splitFrontMatter(fs.readFileSync(projectFile, 'utf8'));
  const pmeta = pm.meta || {};
  const phead = splitHeading(pm.body);
  const projectId = str(pmeta.id) || 'project';
  const project = {
    ref: `project:${projectId}`,
    id: projectId,
    title: phead.heading || projectId,
    goal: str(pmeta.goal) ? String(pmeta.goal).trim() : null,
    body: phead.rest,
    binding: str(pmeta.binding),
    basis: str(pmeta.basis),
    personas: Array.isArray(pmeta.personas) ? pmeta.personas.map(String) : [],
    createdAt: str(pmeta.createdAt),
    updatedAt: str(pmeta.updatedAt),
    file: 'project.md',
  };

  const entities = [];
  const seen = new Map();
  for (const [folder, type] of Object.entries(COLLECTIONS)) {
    for (const file of walk(path.join(instanceDir, folder))) {
      let entity;
      try {
        entity = readEntity(file, instanceDir, type, issues);
      } catch (err) {
        const rel = path.relative(instanceDir, file).split(path.sep).join('/');
        issues.push({ level: 'error', file: rel, message: `Front matter not readable: ${err.message}` });
        continue;
      }
      if (!entity) continue;
      if (seen.has(entity.ref)) {
        issues.push({ level: 'error', file: entity.file, message: `Duplicate of ${seen.get(entity.ref)}; skipped.` });
        continue;
      }
      seen.set(entity.ref, entity.file);
      entities.push(entity);
    }
  }
  const byRef = new Map(entities.map((e) => [e.ref, e]));

  const sources = readSources(instanceDir, embedSources, issues);
  for (const e of entities) {
    if (!e.sourceRef) continue;
    const hex = niToHex(e.sourceRef);
    if (hex && sources[hex]) e.source = hex;
    else if (hex) issues.push({ level: 'warn', file: e.file, message: 'Source excerpt named by sourceRef is not in sources/.' });
  }

  const readTable = (rel) => {
    const file = path.join(instanceDir, rel);
    if (!fs.existsSync(file)) return { meta: {}, rows: [] };
    const fm = splitFrontMatter(fs.readFileSync(file, 'utf8'));
    return { meta: fm.meta || {}, rows: parseTable(fm.body).rows };
  };

  const resolves = (ref) => {
    const type = ref.slice(0, ref.indexOf(':'));
    return !ENTITY_TYPES.has(type) || byRef.has(ref);
  };

  const edgeTable = readTable('edges/edges.md');
  const edges = [];
  for (const row of edgeTable.rows) {
    if (!row.id || !row.kind) continue;
    const edge = {
      id: row.id,
      kind: row.kind,
      from: row.from,
      to: row.to,
      weight: row.weight === '' || row.weight === undefined ? null : Number(row.weight),
      review: row.review || str(edgeTable.meta.review),
    };
    for (const end of [edge.from, edge.to]) {
      if (!resolves(end)) {
        issues.push({ level: 'warn', file: 'edges/edges.md', message: `Edge ${edge.id} points at ${end}, which does not exist.` });
      }
    }
    edges.push(edge);
  }
  for (const edge of edges) {
    if (edge.kind !== 'supersedes' || edge.review === 'rejected') continue;
    const newer = byRef.get(edge.from);
    const older = byRef.get(edge.to);
    if (!newer || !older) continue;
    newer.supersedes.push(older.ref);
    older.supersededBy.push(newer.ref);
  }

  const transitions = readTable('transitions/transitions.md').rows.map((row) => ({
    ref: row.ref,
    field: row.field,
    from: row.from,
    to: row.to,
    timestamp: row.timestamp,
    source: niToHex(row.source),
    by: row.by || '',
  }));
  const checkpoints = readTable('checkpoints/checkpoints.md').rows.map((row) => ({
    timestamp: row.timestamp,
    entity: row.entity,
    source: niToHex(row.source),
    venue: row.venue || '',
    model: row.model || '',
    by: row.by || '',
  }));

  const stamps = [project.updatedAt];
  for (const e of entities) stamps.push(e.updatedAt, e.createdAt);
  for (const t of transitions) stamps.push(t.timestamp);
  const asOf = stamps.filter(Boolean).sort().pop() || null;

  const tree = buildTree(project, entities, edges, issues);
  return { schema: 1, asOf, project, entities, edges, transitions, checkpoints, sources, tree, issues };
}

module.exports = { loadInstance, splitFrontMatter, parseTable, niToHex };
