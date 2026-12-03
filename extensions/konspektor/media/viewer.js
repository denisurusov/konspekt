// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

(() => {
  'use strict';

  const model = JSON.parse(document.getElementById('konspektor-data').textContent);
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  const $ = (id) => document.getElementById(id);
  const canvas = $('canvas');
  const stage = $('stage');
  const cardsEl = $('cards');
  const linksEl = $('links');
  const detail = $('detail');
  const search = $('search');
  const SVG = 'http://www.w3.org/2000/svg';
  const COL_GAP = 52;
  const ROW_GAP = 8;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- helpers

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    }
    return el;
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function fmtTime(s) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(s || '');
    if (!m) return s || '';
    return `${m[1]} ${m[2]}${m[3] === 'Z' ? ' UTC' : m[3] ? ` ${m[3]}` : ''}`;
  }

  function applyTheme() {
    const c = document.body.classList;
    const light = c.contains('vscode-light') || c.contains('vscode-high-contrast-light');
    const dark = c.contains('vscode-dark') || c.contains('vscode-high-contrast');
    const useDark = light ? false : dark ? true : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = useDark ? 'dark' : 'light';
  }
  applyTheme();
  new MutationObserver(applyTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  // ------------------------------------------------------------------ model

  const byRef = new Map(model.entities.map((e) => [e.ref, e]));
  const byId = new Map(model.entities.map((e) => [e.id, e]));
  const byFile = new Map(model.entities.map((e) => [e.file, e]));
  const nodes = [];
  const nodeByKey = new Map();

  function toneOf(n) {
    if (!n.parent) return 'project';
    if (!n.entity) return 'group';
    if (n.entity.type === 'noteworthy') return n.entity.kind || 'statement';
    return n.entity.type;
  }

  function kickerOf(n) {
    if (!n.parent) return 'project';
    const e = n.entity;
    if (!e) return 'group';
    const parts = [];
    if (e.type === 'node') parts.push(e.subtype || 'node');
    else if (e.type === 'noteworthy') parts.push(e.kind || 'noteworthy');
    else parts.push(e.type, e.kind);
    parts.push(e.status);
    return parts.filter(Boolean).join(' · ');
  }

  function build(t, parent) {
    const entity = (t.ref && byRef.get(t.ref)) || null;
    const n = {
      key: t.ref || t.group,
      entity,
      parent,
      depth: parent ? parent.depth + 1 : 0,
      title: entity ? entity.title : parent ? t.title : model.project.title,
      children: [],
      kids: [],
      count: 0,
      x: 0, y: 0, tx: 0, ty: 0, fx: 0, fy: 0, w: 0, h: 0, block: 0, kidsH: 0,
      shown: false, placed: false, fresh: false, pass: true, hit: false, hitBelow: false, show: true,
      el: null, twist: null, path: null,
    };
    n.text = entity
      ? `${entity.title}\n${entity.id}\n${entity.body}`.toLowerCase()
      : n.title.toLowerCase();
    nodes.push(n);
    nodeByKey.set(n.key, n);
    n.children = (t.children || []).map((c) => build(c, n));
    return n;
  }
  const root = build(model.tree, null);

  // ------------------------------------------------------------------ state

  const stateKey = `konspektor:${model.project.id}`;
  function loadState() {
    try {
      const s = vscode ? vscode.getState() : JSON.parse(localStorage.getItem(stateKey));
      return s && typeof s === 'object' ? s : {};
    } catch {
      return {};
    }
  }
  const saved = loadState();
  const expanded = new Set(Array.isArray(saved.expanded) ? saved.expanded : [root.key]);
  const off = {
    kind: new Set(Array.isArray(saved.offKind) ? saved.offKind : []),
    review: new Set(Array.isArray(saved.offReview) ? saved.offReview : []),
  };
  let hideSuperseded = saved.hideSuperseded === true;
  let query = '';
  let selected = nodeByKey.get(saved.selected) || root;
  let showIssues = false;
  const view = { x: 0, y: 0, k: 1 };
  const origin = { x: 0, y: 0 };

  let saveTimer = 0;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const s = {
        expanded: [...expanded],
        offKind: [...off.kind],
        offReview: [...off.review],
        hideSuperseded,
        selected: selected.key,
        view: { x: view.x, y: view.y, k: view.k },
      };
      try {
        if (vscode) vscode.setState(s);
        else localStorage.setItem(stateKey, JSON.stringify(s));
      } catch {
        /* storage is a convenience; the page works without it */
      }
    }, 150);
  }

  // ------------------------------------------------------------- visibility

  function passes(n) {
    const e = n.entity;
    if (!e) return true;
    if (e.review && off.review.has(e.review)) return false;
    if (e.type === 'noteworthy' && off.kind.has(e.kind || 'statement')) return false;
    if (hideSuperseded && e.supersededBy.length) return false;
    return true;
  }

  function mark(n) {
    let below = 0;
    let hitBelow = false;
    for (const c of n.children) {
      mark(c);
      if (c.show) below++;
      if (c.hit || c.hitBelow) hitBelow = true;
    }
    n.pass = passes(n);
    n.hit = query !== '' && n.pass && n.text.includes(query);
    n.hitBelow = hitBelow;
    n.show = !n.parent || (n.entity ? n.pass || below > 0 : below > 0);
    n.count = below;
  }

  // A node the reader opened shows all its children. A node opened only because
  // a search hit lies below it shows just the branches that lead to hits.
  function kidsOf(n) {
    if (expanded.has(n.key)) return n.children.filter((c) => c.show);
    if (query !== '' && n.hitBelow) return n.children.filter((c) => c.show && (c.hit || c.hitBelow));
    return [];
  }

  // ----------------------------------------------------------------- layout

  function measure(n) {
    n.kids = kidsOf(n);
    let sum = 0;
    for (const c of n.kids) sum += measure(c);
    if (n.kids.length) sum += ROW_GAP * (n.kids.length - 1);
    n.kidsH = sum;
    n.block = Math.max(n.h, sum);
    return n.block;
  }

  function place(n, x, top) {
    n.shown = true;
    n.tx = x;
    n.ty = top + (n.block - n.h) / 2;
    let y = top + (n.block - n.kidsH) / 2;
    for (const c of n.kids) {
      place(c, x + n.w + COL_GAP, y);
      y += c.block + ROW_GAP;
    }
  }

  function linkPath(p, c) {
    const x1 = p.x + p.w;
    const y1 = p.y + p.h / 2;
    const x2 = c.x;
    const y2 = c.y + c.h / 2;
    const mx = (x1 + x2) / 2;
    return `M${x1.toFixed(1)},${y1.toFixed(1)}C${mx.toFixed(1)},${y1.toFixed(1)} ${mx.toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }

  let raf = 0;
  let settle = 0;
  function frame(t) {
    const e = 1 - Math.pow(1 - t, 3);
    for (const n of nodes) {
      if (!n.shown) continue;
      n.x = n.fx + (n.tx - n.fx) * e;
      n.y = n.fy + (n.ty - n.fy) * e;
      n.el.style.transform = `translate(${n.x.toFixed(1)}px,${n.y.toFixed(1)}px)`;
      if (n.fresh) n.el.style.opacity = t < 1 ? String(e) : '';
    }
    for (const n of nodes) {
      if (n.shown && n.path) n.path.setAttribute('d', linkPath(n.parent, n));
    }
    if (t >= 1) for (const n of nodes) n.fresh = false;
  }

  // Animation frames stop while a tab or webview is hidden, so a timer always
  // settles the cards on their final positions.
  function tween(animate) {
    cancelAnimationFrame(raf);
    clearTimeout(settle);
    const duration = animate && !reduceMotion ? 220 : 0;
    if (!duration) {
      frame(1);
      return;
    }
    const start = performance.now();
    const step = () => {
      const t = clamp((performance.now() - start) / duration, 0, 1);
      frame(t);
      if (t < 1) raf = requestAnimationFrame(step);
      else clearTimeout(settle);
    };
    settle = setTimeout(() => {
      cancelAnimationFrame(raf);
      frame(1);
    }, duration + 80);
    step();
  }

  // Recomputes which cards are on the map and where. The anchor card keeps its
  // place on screen, so opening a branch never moves the card under the pointer.
  function relayout(anchor, animate = true) {
    mark(root);
    const candidates = [];
    for (const c of [anchor, selected]) {
      for (let p = c; p; p = p.parent) if (p.placed) candidates.push({ n: p, x: p.tx, y: p.ty });
    }
    for (const n of nodes) n.shown = false;
    measure(root);
    place(root, origin.x, origin.y);
    const keep = candidates.find((c) => c.n.shown);
    if (keep) {
      const dx = keep.x - keep.n.tx;
      const dy = keep.y - keep.n.ty;
      if (dx || dy) {
        origin.x += dx;
        origin.y += dy;
        for (const n of nodes) {
          if (n.shown) {
            n.tx += dx;
            n.ty += dy;
          }
        }
      }
    }
    for (const n of nodes) {
      if (!n.shown) continue;
      if (!n.placed) {
        let from = n.parent;
        while (from && !from.placed) from = from.parent;
        n.x = from ? from.x : n.tx;
        n.y = from ? from.y + (from.h - n.h) / 2 : n.ty;
        n.fresh = Boolean(from);
      }
      n.fx = n.x;
      n.fy = n.y;
    }
    for (const n of nodes) {
      n.placed = n.shown;
      n.el.hidden = !n.shown;
      if (n.path) n.path.style.display = n.shown ? '' : 'none';
      decorate(n);
    }
    if (!selected.shown) {
      let up = selected;
      while (!up.shown && up.parent) up = up.parent;
      select(up, { quiet: true });
    }
    tween(animate);
    saveSoon();
  }

  function decorate(n) {
    const open = expanded.has(n.key);
    n.el.classList.toggle('dim', !n.pass || (query !== '' && !n.hit));
    n.el.classList.toggle('hit', n.hit);
    n.twist.hidden = n.count === 0;
    n.twist.textContent = open ? '−' : String(n.count);
    n.twist.setAttribute('aria-label', open ? 'Collapse' : `Expand, ${n.count} below`);
    if (n.count) n.el.setAttribute('aria-expanded', String(open));
    else n.el.removeAttribute('aria-expanded');
  }

  // ------------------------------------------------------------------- view

  function applyView() {
    stage.style.transform = `translate(${view.x.toFixed(1)}px,${view.y.toFixed(1)}px) scale(${view.k.toFixed(4)})`;
    saveSoon();
  }

  function zoomAt(cx, cy, factor) {
    const k = clamp(view.k * factor, 0.15, 2.5);
    const r = k / view.k;
    view.x = cx - (cx - view.x) * r;
    view.y = cy - (cy - view.y) * r;
    view.k = k;
    applyView();
  }

  function fit() {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of nodes) {
      if (!n.shown) continue;
      x0 = Math.min(x0, n.tx);
      y0 = Math.min(y0, n.ty);
      x1 = Math.max(x1, n.tx + n.w);
      y1 = Math.max(y1, n.ty + n.h);
    }
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const pad = 28;
    const bw = Math.max(1, x1 - x0);
    const bh = Math.max(1, y1 - y0);
    view.k = clamp(Math.min((W - 2 * pad) / bw, (H - 2 * pad) / bh), 0.15, 1);
    view.x = (W - bw * view.k) / 2 - x0 * view.k;
    view.y = (H - bh * view.k) / 2 - y0 * view.k;
    applyView();
  }

  function reveal(n) {
    const m = 24;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const l = n.tx * view.k + view.x;
    const t = n.ty * view.k + view.y;
    const r = l + n.w * view.k;
    const b = t + n.h * view.k;
    if (l < m) view.x += m - l;
    else if (r > W - m) view.x -= r - (W - m);
    if (t < m) view.y += m - t;
    else if (b > H - m) view.y -= b - (H - m);
    applyView();
  }

  // ---------------------------------------------------------------- actions

  function select(n, opts = {}) {
    selected.el.setAttribute('aria-selected', 'false');
    selected.el.tabIndex = -1;
    selected = n;
    n.el.setAttribute('aria-selected', 'true');
    n.el.tabIndex = 0;
    showIssues = false;
    renderDetail();
    if (opts.focus) n.el.focus({ preventScroll: true });
    if (opts.reveal) reveal(n);
    if (!opts.quiet && !vscode) {
      try {
        history.replaceState(null, '', n.entity ? `#${encodeURIComponent(n.entity.id)}` : location.pathname + location.search);
      } catch {
        /* file: pages in some browsers refuse history changes */
      }
    }
    saveSoon();
  }

  function toggle(n) {
    if (!n.count) return;
    if (expanded.has(n.key)) expanded.delete(n.key);
    else expanded.add(n.key);
    relayout(n);
  }

  function clearFilters() {
    off.kind.clear();
    off.review.clear();
    hideSuperseded = false;
    query = '';
    search.value = '';
    renderFilters();
  }

  function jump(ref, focus = true, animate = true) {
    const n = nodeByKey.get(ref);
    if (!n) return;
    for (let p = n.parent; p; p = p.parent) expanded.add(p.key);
    mark(root);
    let visible = true;
    for (let p = n; p; p = p.parent) visible = visible && p.show;
    if (!visible) clearFilters();
    relayout(null, animate);
    select(n, { focus, reveal: true });
  }

  // ---------------------------------------------------------------- details

  const PHRASES = {
    supersedes: ['supersedes', 'superseded by'],
    notes: ['notes', 'noted on'],
    decomposes: ['decomposes into', 'part of'],
    mentions: ['mentions', 'mentioned by'],
    produces: ['produces', 'produced by'],
    marks: ['marks', 'marked by'],
    relates: ['relates to', 'relates to'],
    links: ['linked to', 'linked to'],
  };

  function jumpLink(ref) {
    const e = byRef.get(ref);
    if (!e) return h('span', { class: 'mono', text: ref });
    return h('button', { class: 'jump', type: 'button', text: e.title, onclick: () => jump(ref) });
  }

  function inline(text) {
    const out = [];
    const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
    let last = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m.index > last) out.push(text.slice(last, m.index));
      if (m[1] !== undefined) {
        const target = byId.get(m[1]);
        const code = h('code', { text: m[1] });
        out.push(target ? h('button', { class: 'jump', type: 'button', onclick: () => jump(target.ref) }, code) : code);
      } else if (m[2] !== undefined) {
        out.push(h('strong', { text: m[2] }));
      } else {
        out.push(h('a', { href: m[4], target: '_blank', rel: 'noopener noreferrer', text: m[3] }));
      }
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  // Enough Markdown for konspekt bodies and source excerpts: paragraphs,
  // headings, lists, fenced and indented code, inline code, bold and links.
  // Everything is built as DOM text nodes, so entity text is never parsed as HTML.
  function markdown(src) {
    const box = h('div', { class: 'prose' });
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const listItem = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim() === '') {
        i++;
      } else if (/^\s*```/.test(line)) {
        const buf = [];
        for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) buf.push(lines[i]);
        i++;
        box.append(h('pre', null, h('code', { text: buf.join('\n') })));
      } else if (/^(?: {4}|\t)/.test(line)) {
        const buf = [];
        while (i < lines.length && (/^(?: {4}|\t)/.test(lines[i]) || lines[i].trim() === '')) {
          buf.push(lines[i].replace(/^(?: {4}|\t)/, ''));
          i++;
        }
        while (buf.length && buf[buf.length - 1].trim() === '') buf.pop();
        box.append(h('pre', null, h('code', { text: buf.join('\n') })));
      } else if (/^#{1,6}\s+/.test(line)) {
        box.append(h('h4', null, inline(line.replace(/^#{1,6}\s+/, '').replace(/\s+#+\s*$/, ''))));
        i++;
      } else if (/^\s*\|/.test(line)) {
        const buf = [];
        for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) buf.push(lines[i]);
        box.append(h('pre', null, h('code', { text: buf.join('\n') })));
      } else if (listItem.test(line)) {
        const list = h(/^\s*\d/.test(line) ? 'ol' : 'ul');
        while (i < lines.length && listItem.test(lines[i])) {
          let item = listItem.exec(lines[i])[1];
          for (i++; i < lines.length && /^\s+\S/.test(lines[i]) && !listItem.test(lines[i]); i++) {
            item += ` ${lines[i].trim()}`;
          }
          list.append(h('li', null, inline(item)));
        }
        box.append(list);
      } else {
        const buf = [];
        while (
          i < lines.length &&
          lines[i].trim() !== '' &&
          !/^\s*```/.test(lines[i]) &&
          !/^#{1,6}\s+/.test(lines[i]) &&
          !(buf.length && listItem.test(lines[i]))
        ) {
          buf.push(lines[i].trim());
          i++;
        }
        box.append(h('p', null, inline(buf.join(' '))));
      }
    }
    return box;
  }

  function fileControl(file) {
    if (vscode) {
      return h('button', { class: 'jump', type: 'button', text: 'Open file', onclick: () => vscode.postMessage({ type: 'open', file }) });
    }
    return h('a', { href: file.split('/').map(encodeURIComponent).join('/'), text: file });
  }

  function facts(pairs) {
    const dl = h('dl', { class: 'facts' });
    for (const [k, v] of pairs) {
      if (v === null || v === undefined || v === '') continue;
      dl.append(h('dt', { text: k }), h('dd', null, v));
    }
    return dl;
  }

  function sourceBlock(hex) {
    const src = model.sources[hex];
    if (!src) return null;
    return h(
      'details',
      { class: 'source' },
      h('summary', null, 'Source excerpt ', h('span', { class: `pill ${src.verified ? 'verified' : 'unverified'}`, text: src.verified ? 'hash verified' : 'hash mismatch' })),
      src.text === null ? h('p', { class: 'empty', text: `Not embedded. See ${src.file}.` }) : markdown(src.text),
    );
  }

  function crumbs(n) {
    const trail = [];
    for (let p = n.parent; p; p = p.parent) trail.unshift(p);
    const out = [];
    for (const p of trail) {
      out.push(h('button', { class: 'jump', type: 'button', text: p.title, onclick: () => jump(p.key) }), ' › ');
    }
    out.pop();
    return h('p', { class: 'sub' }, out);
  }

  function entityView(n) {
    const e = n.entity;
    const out = [
      crumbs(n),
      h('span', { class: 'kicker', 'data-tone': toneOf(n), text: kickerOf(n) }),
      h('h2', { text: e.title }),
      h('div', { class: 'idline' }, h('span', { class: 'mono', text: e.id }), fileControl(e.file)),
    ];
    if (e.supersededBy.length) {
      out.push(h('div', { class: 'note' }, 'Superseded by ', e.supersededBy.map((r, k) => [k ? ', ' : '', jumpLink(r)])));
    }
    const pills = h('div', { class: 'pills' });
    if (e.review) pills.append(h('span', { class: `pill ${e.review}`, text: e.review }));
    if (e.status) pills.append(h('span', { class: 'pill', text: e.status }));
    if (e.confidence !== null) pills.append(h('span', { class: 'pill', text: `confidence ${e.confidence}` }));
    if (pills.childNodes.length) out.push(pills);
    if (e.body) out.push(markdown(e.body));
    else out.push(h('p', { class: 'empty', text: 'No text.' }));
    if (e.aliases.length) out.push(facts([['Aliases', e.aliases.join(', ')]]));
    if (e.location) out.push(facts([['Location', e.location]]));

    const childKeys = new Set(n.children.map((c) => c.key));
    const rows = [];
    for (const edge of model.edges) {
      const outgoing = edge.from === e.ref;
      if (!outgoing && edge.to !== e.ref) continue;
      const other = outgoing ? edge.to : edge.from;
      if (childKeys.has(other) || (n.parent && n.parent.key === other)) continue;
      const phrase = (PHRASES[edge.kind] || [edge.kind, `${edge.kind} from`])[outgoing ? 0 : 1];
      rows.push(h('li', null, `${phrase} `, jumpLink(other), h('span', { class: 'sub', text: [edge.id, edge.review].filter(Boolean).join(' · ') })));
    }
    if (rows.length) out.push(h('h3', { text: 'Connections' }), h('ul', { class: 'rows' }, rows));

    const log = model.transitions.filter((t) => t.ref === e.ref);
    if (log.length) {
      out.push(
        h('h3', { text: 'History' }),
        h('ul', { class: 'rows' }, log.map((t) =>
          h('li', null, t.from ? `${t.field}: ${t.from} → ${t.to}` : `${t.field} set to ${t.to}`,
            h('span', { class: 'sub', text: [fmtTime(t.timestamp), t.by].filter(Boolean).join(' · ') })))),
      );
    }

    out.push(
      h('h3', { text: 'Provenance' }),
      facts([
        ['Conversation', e.conversationId],
        ['Happened', fmtTime(e.occurredAt)],
        ['Source time', fmtTime(e.sourcedAt)],
        ['Created', fmtTime(e.createdAt)],
        ['Updated', e.updatedAt !== e.createdAt ? fmtTime(e.updatedAt) : ''],
      ]),
    );
    if (e.source) out.push(sourceBlock(e.source));
    else if (!e.sourceRef) out.push(h('p', { class: 'empty', text: 'No source reference.' }));
    return out;
  }

  function tally(items, keyOf) {
    const counts = new Map();
    for (const it of items) {
      const k = keyOf(it);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }

  function projectView() {
    const p = model.project;
    const types = tally(model.entities, (e) => e.type);
    const reviews = tally(model.entities, (e) => e.review);
    const out = [h('span', { class: 'kicker', text: 'project' }), h('h2', { text: p.title }), h('div', { class: 'idline' }, h('span', { class: 'mono', text: p.id }), fileControl(p.file))];
    if (p.goal) out.push(h('div', { class: 'prose' }, h('p', { text: p.goal })));
    out.push(
      h('h3', { text: 'State' }),
      facts([
        ...[...types].map(([k, v]) => [k, String(v)]),
        ['edges', String(model.edges.length)],
        ...[...reviews].map(([k, v]) => [k, String(v)]),
        ['as of', fmtTime(model.asOf)],
        ['binding', p.binding],
        ['basis', p.basis],
        ['personas', p.personas.join(', ')],
      ]),
    );
    if (model.checkpoints.length) {
      out.push(
        h('h3', { text: 'Checkpoints' }),
        h('ul', { class: 'rows' }, model.checkpoints.map((c) => {
          const e = byId.get(c.entity);
          return h('li', null, e ? jumpLink(e.ref) : c.entity, h('span', { class: 'sub', text: [fmtTime(c.timestamp), c.venue, c.model, c.by].filter(Boolean).join(' · ') }));
        })),
      );
    }
    out.push(
      h('h3', { text: 'Using the map' }),
      h('p', { class: 'empty', text: 'Click a card to read it; click its counter to open the branch. Drag to pan, pinch or Ctrl+scroll to zoom. Arrow keys move between cards, Enter opens, / searches.' }),
    );
    return out;
  }

  function groupView(n) {
    return [crumbs(n), h('span', { class: 'kicker', text: 'group' }), h('h2', { text: n.title }), h('p', { class: 'empty', text: `${n.children.length} entities with no parent in the graph.` })];
  }

  function issuesView() {
    return [
      h('span', { class: 'kicker', text: 'instance check' }),
      h('h2', { text: `${model.issues.length} issue${model.issues.length === 1 ? '' : 's'}` }),
      h('ul', { class: 'rows' }, model.issues.map((it) => h('li', null, it.message, h('span', { class: 'sub', text: [it.level, it.file].filter(Boolean).join(' · ') })))),
    ];
  }

  function renderDetail() {
    const content = showIssues ? issuesView() : selected.entity ? entityView(selected) : selected.parent ? groupView(selected) : projectView();
    detail.replaceChildren(...content.flat(Infinity).filter(Boolean));
    detail.scrollTop = 0;
  }

  // ---------------------------------------------------------------- filters

  function chip(label, count, pressed, swatch, onToggle) {
    return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed), onclick: onToggle }, swatch, label, h('span', { class: 'n', text: String(count) }));
  }

  function renderFilters() {
    const groups = [];
    const kinds = tally(model.entities.filter((e) => e.type === 'noteworthy'), (e) => e.kind || 'statement');
    if (kinds.size) {
      groups.push(h('div', { class: 'filter-group' }, h('span', { class: 'filter-name', text: 'Kind' }),
        [...kinds].map(([k, c]) => chip(k, c, !off.kind.has(k), h('span', { class: 'swatch', 'data-tone': k }), () => flip(off.kind, k)))));
    }
    const reviews = tally(model.entities, (e) => e.review);
    if (reviews.size) {
      groups.push(h('div', { class: 'filter-group' }, h('span', { class: 'filter-name', text: 'Review' }),
        [...reviews].map(([k, c]) => chip(k, c, !off.review.has(k), h('span', { class: `swatch box ${k}` }), () => flip(off.review, k)))));
    }
    const superseded = model.entities.filter((e) => e.supersededBy.length).length;
    if (superseded) {
      groups.push(h('div', { class: 'filter-group' }, h('span', { class: 'filter-name', text: 'Also' }),
        chip('superseded', superseded, !hideSuperseded, null, () => {
          hideSuperseded = !hideSuperseded;
          renderFilters();
          relayout(null);
        })));
    }
    $('filters').replaceChildren(...groups);
  }

  function flip(set, key) {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    renderFilters();
    relayout(null);
  }

  // ------------------------------------------------------------------ setup

  function makeCard(n) {
    const e = n.entity;
    n.twist = h('button', { class: 'twist', type: 'button', tabindex: '-1' });
    n.el = h(
      'div',
      {
        class: `card${e && e.supersededBy.length ? ' superseded' : ''}`,
        role: 'treeitem',
        tabindex: '-1',
        'aria-selected': 'false',
        'aria-level': String(n.depth + 1),
        'data-tone': toneOf(n),
        'data-review': e ? e.review : null,
        title: n.title,
      },
      h('div', null, h('span', { class: 'kicker', text: kickerOf(n) }), h('span', { class: 'label', text: n.title })),
      n.twist,
    );
    n.el.konspektor = n;
    cardsEl.append(n.el);
    if (n.parent) {
      n.path = document.createElementNS(SVG, 'path');
      linksEl.append(n.path);
    }
  }

  const cardOf = (target) => {
    const el = target instanceof Element ? target.closest('.card') : null;
    return el ? el.konspektor : null;
  };

  function start() {
    $('title').textContent = model.project.title;
    $('stats').textContent = [`${model.entities.length} entities`, `${model.edges.length} edges`, model.asOf ? `as of ${fmtTime(model.asOf)}` : ''].filter(Boolean).join(' · ');
    if (model.issues.length) {
      const b = $('issues');
      b.hidden = false;
      b.textContent = `${model.issues.length} issue${model.issues.length === 1 ? '' : 's'}`;
      b.addEventListener('click', () => {
        showIssues = !showIssues;
        renderDetail();
      });
    }
    for (const n of nodes) makeCard(n);
    for (const n of nodes) {
      n.w = n.el.offsetWidth;
      n.h = n.el.offsetHeight;
    }
    renderFilters();
    relayout(null, false);
    const v = saved.view;
    if (v && [v.x, v.y, v.k].every(Number.isFinite)) {
      Object.assign(view, { x: v.x, y: v.y, k: clamp(v.k, 0.15, 2.5) });
      applyView();
    } else {
      fit();
    }
    select(selected, { quiet: true });
    fromHash(false);
    if (vscode) vscode.postMessage({ type: 'ready' });
  }

  function fromHash(animate) {
    let id = '';
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    const e = byId.get(id);
    if (e) jump(e.ref, false, animate);
  }

  let drag = null;
  let dragged = false;
  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || (ev.target instanceof Element && ev.target.closest('.zoom'))) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y, moved: false };
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      canvas.setPointerCapture(ev.pointerId);
      canvas.classList.add('panning');
    }
    view.x = drag.vx + dx;
    view.y = drag.vy + dy;
    applyView();
  });
  const endDrag = () => {
    if (!drag) return;
    dragged = drag.moved;
    drag = null;
    canvas.classList.remove('panning');
    setTimeout(() => {
      dragged = false;
    }, 0);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const unit = ev.deltaMode === 1 ? 16 : 1;
      if (ev.ctrlKey || ev.metaKey) {
        const r = canvas.getBoundingClientRect();
        zoomAt(ev.clientX - r.left, ev.clientY - r.top, Math.exp(-ev.deltaY * unit * 0.01));
      } else {
        view.x -= ev.deltaX * unit;
        view.y -= ev.deltaY * unit;
        applyView();
      }
    },
    { passive: false },
  );

  cardsEl.addEventListener('click', (ev) => {
    const n = cardOf(ev.target);
    if (!n || dragged) return;
    if (ev.target instanceof Element && ev.target.closest('.twist')) {
      select(n, { focus: true });
      toggle(n);
    } else {
      select(n, { focus: true });
    }
  });
  cardsEl.addEventListener('dblclick', (ev) => {
    const n = cardOf(ev.target);
    if (n && !(ev.target instanceof Element && ev.target.closest('.twist'))) toggle(n);
  });
  cardsEl.addEventListener('keydown', (ev) => {
    const n = selected;
    const go = (m) => m && select(m, { focus: true, reveal: true });
    let handled = true;
    if (ev.key === 'ArrowRight') {
      if (n.count && !n.kids.length) toggle(n);
      else go(n.kids[0]);
    } else if (ev.key === 'ArrowLeft') {
      if (expanded.has(n.key) && n.kids.length) toggle(n);
      else go(n.parent);
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const column = nodes.filter((m) => m.shown && m.depth === n.depth).sort((a, b) => a.ty - b.ty);
      go(column[column.indexOf(n) + (ev.key === 'ArrowDown' ? 1 : -1)]);
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      toggle(n);
    } else if (ev.key === 'Home') {
      go(root);
    } else {
      handled = false;
    }
    if (handled) ev.preventDefault();
  });

  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    relayout(null);
  });
  search.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      search.value = '';
      query = '';
      relayout(null);
      selected.el.focus({ preventScroll: true });
    } else if (ev.key === 'Enter') {
      const first = nodes.find((n) => n.shown && n.hit);
      if (first) select(first, { focus: true, reveal: true });
    }
  });
  document.addEventListener('keydown', (ev) => {
    const typing = ev.target instanceof HTMLInputElement;
    if (ev.key === '/' && !typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      search.focus();
      search.select();
    }
  });

  $('expand').addEventListener('click', () => {
    for (const n of nodes) if (n.children.length) expanded.add(n.key);
    relayout(root);
  });
  $('collapse').addEventListener('click', () => {
    expanded.clear();
    expanded.add(root.key);
    relayout(root, false);
    fit();
  });
  $('fit').addEventListener('click', fit);
  const zoomButton = (factor) => () => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor);
  $('zoom-in').addEventListener('click', zoomButton(1.25));
  $('zoom-out').addEventListener('click', zoomButton(0.8));

  window.addEventListener('hashchange', () => fromHash(true));
  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m && m.type === 'select' && typeof m.file === 'string') {
      const e = byFile.get(m.file);
      if (e && selected.entity !== e) jump(e.ref, false);
    }
  });

  // A webview can be created while its tab is not laid out yet; card sizes are
  // only measurable once the canvas has a width.
  if (canvas.clientWidth > 0) {
    start();
  } else {
    const ro = new ResizeObserver(() => {
      if (canvas.clientWidth > 0) {
        ro.disconnect();
        start();
      }
    });
    ro.observe(canvas);
  }
})();
