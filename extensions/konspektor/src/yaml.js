// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

'use strict';

// The YAML subset konspekt front matter uses: block maps and sequences nested by
// indentation, flow sequences and maps on one line, plain and quoted scalars,
// and `|` / `>` block scalars. Anchors, tags and multi-document streams are not
// supported and raise an error rather than being read wrongly.

function parseYaml(text) {
  const lines = text.split(/\r?\n/).map((raw) => ({
    indent: raw.length - raw.trimStart().length,
    text: raw.trim(),
    raw,
  }));
  let i = 0;

  const skipBlank = () => {
    while (i < lines.length && (lines[i].text === '' || lines[i].text.startsWith('#'))) i++;
  };
  const isItem = (line) => /^-(\s|$)/.test(line.text);

  function block(minIndent) {
    skipBlank();
    if (i >= lines.length || lines[i].indent < minIndent) return null;
    return isItem(lines[i]) ? sequence(lines[i].indent) : mapping(lines[i].indent);
  }

  function mapping(indent) {
    const out = {};
    for (;;) {
      skipBlank();
      if (i >= lines.length || lines[i].indent !== indent || isItem(lines[i])) break;
      const m = /^(.+?):(?:\s+(.*))?$/.exec(lines[i].text);
      if (!m) throw new Error(`line ${i + 1}: expected "key: value", got "${lines[i].text}"`);
      i++;
      out[String(scalar(m[1]))] = value(m[2], indent);
    }
    return out;
  }

  function sequence(indent) {
    const out = [];
    for (;;) {
      skipBlank();
      if (i >= lines.length || lines[i].indent !== indent || !isItem(lines[i])) break;
      const rest = lines[i].text.slice(1).trim();
      if (rest === '') {
        i++;
        out.push(block(indent + 1));
      } else if (!/^["'[{]/.test(rest) && /^.+?:(\s|$)/.test(rest)) {
        const inner = lines[i].raw.indexOf(rest, indent + 1);
        lines[i] = { indent: inner, text: rest, raw: lines[i].raw };
        out.push(mapping(inner));
      } else {
        i++;
        out.push(scalar(rest));
      }
    }
    return out;
  }

  function value(rest, indent) {
    const head = rest === undefined ? '' : stripComment(rest);
    if (head === '') {
      skipBlank();
      if (i >= lines.length) return null;
      if (lines[i].indent > indent) return block(indent + 1);
      if (lines[i].indent === indent && isItem(lines[i])) return sequence(indent);
      return null;
    }
    const bs = /^([|>])([+-]?)\d*$/.exec(head);
    if (bs) return blockScalar(bs[1], bs[2], indent);
    return scalar(rest);
  }

  function blockScalar(style, chomp, indent) {
    const body = [];
    let inner = null;
    while (i < lines.length) {
      const line = lines[i];
      if (line.text !== '' && line.indent <= indent) break;
      if (line.text !== '' && inner === null) inner = line.indent;
      body.push(line.text === '' ? '' : line.raw.slice(inner === null ? line.indent : inner));
      i++;
    }
    while (body.length && body[body.length - 1] === '') body.pop();
    let out;
    if (style === '|') {
      out = body.join('\n');
    } else {
      out = '';
      for (let k = 0; k < body.length; k++) {
        if (k === 0) out = body[k];
        else if (body[k] === '') out += '\n';
        else out += (out.endsWith('\n') ? '' : ' ') + body[k];
      }
    }
    return chomp === '-' ? out : out + '\n';
  }

  const result = block(0);
  skipBlank();
  if (i < lines.length) throw new Error(`line ${i + 1}: unexpected "${lines[i].text}"`);
  return result === null ? {} : result;
}

function stripComment(s) {
  const t = s.trim();
  if (t.startsWith('#')) return '';
  if (/^["']/.test(t)) return t;
  const at = t.search(/\s#/);
  return at === -1 ? t : t.slice(0, at).trim();
}

function splitFlow(inner) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ']' || ch === '}') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim() !== '') parts.push(cur);
  return parts.map((p) => p.trim());
}

function scalar(input) {
  let s = input.trim();
  const dq = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(s);
  if (dq) {
    try {
      return JSON.parse(`"${dq[1]}"`);
    } catch {
      return dq[1];
    }
  }
  const sq = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(s);
  if (sq) return sq[1].replace(/''/g, "'");
  s = stripComment(s);
  if (/^[&*!]/.test(s)) throw new Error(`unsupported YAML construct "${s}"`);
  if (s.startsWith('[') && s.endsWith(']')) return splitFlow(s.slice(1, -1)).map(scalar);
  if (s.startsWith('{') && s.endsWith('}')) {
    const out = {};
    for (const part of splitFlow(s.slice(1, -1))) {
      const m = /^(.+?):\s*(.*)$/.exec(part);
      if (!m) throw new Error(`unsupported flow mapping entry "${part}"`);
      out[String(scalar(m[1]))] = scalar(m[2]);
    }
    return out;
  }
  if (s === '' || s === '~' || s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

module.exports = { parseYaml };
