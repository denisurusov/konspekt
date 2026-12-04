// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');

const { parseYaml } = require('../src/yaml');
const { loadInstance, parseTable, niToHex } = require('../src/parse');
const { renderHtml } = require('../src/render');
const { write, isCurrent } = require('../src/generate');

function entity(yaml, body) {
  return `\`\`\`yaml\n${yaml.trim()}\n\`\`\`\n${body}\n`;
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'konspektor-'));
  const inst = path.join(root, '.konspekt', 'instance');
  const put = (rel, text) => {
    const file = path.join(inst, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const excerpt = '# Source excerpt\n\nowner: use Besu.\n\n    make chain\n';
  const hex = crypto.createHash('sha256').update(excerpt).digest('hex');
  const ni = `ni:///sha-256;${Buffer.from(hex, 'hex').toString('base64url')}`;
  put(`sources/sha-256/${hex}.md`, excerpt);
  put(`sources/sha-256/${'0'.repeat(64)}.md`, 'tampered');
  put(
    'project.md',
    entity(
      `id: project-demo\ngoal: >-\n  Build the thing\n  and measure it.\nbinding: required\n# personas: []\nlocators:\n  allow: []`,
      '# demo\n\nSeed summary.',
    ),
  );
  put(
    'nodes/goal/goal-a.md',
    entity(`id: goal-a\ntype: goal\ntitle: Stage A\nstatus: resolved\nreview: proposed\ncreatedAt: 2026-01-01T00:00:00Z`, '# Goal: Stage A\n\nFirst.'),
  );
  put(
    'nodes/task/task-b.md',
    entity(`id: task-b\ntype: task\ntitle: Task B\nstatus: open\nreview: accepted\ncreatedAt: 2026-01-02T00:00:00Z`, 'Second.'),
  );
  put(
    'noteworthy/nw-old.md',
    entity(`id: nw-old\nkind: decision\nreview: accepted\nprovenance:\n  sourceRef: ${ni}\n  confidence: 0.9\n  conversationId: c1`, '# Noteworthy: Use MPI\n\nOld choice.'),
  );
  put(
    'noteworthy/nw-new.md',
    entity(`id: nw-new\nkind: decision\nreview: proposed`, '# Noteworthy: Use Temporal </script><script>alert(1)</script>\n\nSee `nw-old`.'),
  );
  put('noteworthy/nw-loose.md', entity(`id: nw-loose\nkind: fact\nreview: accepted`, 'A fact with no heading. And more.'));
  put('noteworthy/broken.md', 'no front matter here');
  put(
    'edges/edges.md',
    entity(
      'review: accepted',
      [
        '# Edges',
        '',
        '| id | kind | from | to | weight | review |',
        '|----|------|------|----|--------|--------|',
        '| e1 | decomposes | node:goal-a | node:task-b |  |  |',
        '| e2 | notes | node:task-b | noteworthy:nw-old |  |  |',
        '| e3 | notes | node:goal-a | noteworthy:nw-new |  | proposed |',
        '| e4 | supersedes | noteworthy:nw-new | noteworthy:nw-old |  |  |',
        '| e5 | notes | node:goal-a | noteworthy:nw-missing |  |  |',
        '| e6 | decomposes | node:task-b | node:goal-a |  |  |',
      ].join('\n'),
    ),
  );
  put(
    'transitions/transitions.md',
    ['# Transitions', '', '| ref | field | from | to | timestamp | source | by |', '|--|--|--|--|--|--|--|', `| noteworthy:nw-old | review |  | accepted | 2026-01-03T00:00:00Z | ${ni} |  |`].join('\n'),
  );
  return { root, konspektDir: path.join(root, '.konspekt'), inst, hex, ni };
}

test('yaml: the constructs konspekt front matter uses', () => {
  const y = parseYaml(
    [
      'id: goal-x',
      'goal: >-',
      '  Line one',
      '  line two.',
      'summary:',
      '  origin: machine',
      '  pinned: false',
      '  updatedAt: 2026-11-26T13:55:00Z',
      '# personas: []',
      'provenance:',
      '  sourceRef: ni:///sha-256;QGqQirrvOceEccE7R_nKJNdfx2kjCdUIdXAez_edK90',
      '  confidence: 0.9',
      'locators:',
      '  allow: []',
      'aliases: [a, "b, c"]',
      'steps:',
      '  - one',
      '  - name: two',
      '    done: true',
      'note: "quoted: value" # trailing',
    ].join('\n'),
  );
  assert.equal(y.goal, 'Line one line two.');
  assert.deepEqual(y.summary, { origin: 'machine', pinned: false, updatedAt: '2026-11-26T13:55:00Z' });
  assert.equal(y.provenance.sourceRef, 'ni:///sha-256;QGqQirrvOceEccE7R_nKJNdfx2kjCdUIdXAez_edK90');
  assert.equal(y.provenance.confidence, 0.9);
  assert.deepEqual(y.locators, { allow: [] });
  assert.deepEqual(y.aliases, ['a', 'b, c']);
  assert.deepEqual(y.steps, ['one', { name: 'two', done: true }]);
  assert.equal(y.note, 'quoted: value');
  assert.equal(y.personas, undefined);
});

test('yaml: unsupported constructs fail loudly', () => {
  assert.throws(() => parseYaml('a: &anchor 1'));
  assert.throws(() => parseYaml('just some words'));
});

test('table: escaped pipes and short rows', () => {
  const t = parseTable('intro\n\n| a | b | c |\n|---|---|---|\n| 1 | x \\| y |\n| 2 | z | w |\n\nafter');
  assert.deepEqual(t.rows, [
    { a: '1', b: 'x | y', c: '' },
    { a: '2', b: 'z', c: 'w' },
  ]);
});

test('table: rows continue past blank lines, comments and a repeated header', () => {
  const t = parseTable(
    [
      '| id | kind |',
      '|----|------|',
      '| e1 | notes |',
      '',
      '<!-- === second changeset === -->',
      '| e2 | marks |',
      '',
      'Prose between rows.',
      '',
      '| id | kind |',
      '|----|------|',
      '| e3 | decomposes |',
    ].join('\n'),
  );
  assert.deepEqual(t.columns, ['id', 'kind']);
  assert.deepEqual(t.rows, [
    { id: 'e1', kind: 'notes' },
    { id: 'e2', kind: 'marks' },
    { id: 'e3', kind: 'decomposes' },
  ]);
});

test('ni references map to the hex file name', () => {
  const hex = crypto.createHash('sha256').update('x').digest('hex');
  assert.equal(niToHex(`ni:///sha-256;${Buffer.from(hex, 'hex').toString('base64url')}`), hex);
  assert.equal(niToHex('ni:///sha-256;short'), null);
  assert.equal(niToHex(''), null);
});

test('instance: entities, titles, sources and edges', () => {
  const fx = fixture();
  const m = loadInstance(fx.konspektDir);
  assert.equal(m.project.id, 'project-demo');
  assert.equal(m.project.title, 'demo');
  assert.equal(m.project.goal, 'Build the thing and measure it.');
  const get = (ref) => m.entities.find((e) => e.ref === ref);
  assert.equal(get('node:goal-a').title, 'Stage A');
  assert.equal(get('node:goal-a').subtype, 'goal');
  assert.equal(get('node:goal-a').body, 'First.');
  assert.equal(get('node:task-b').file, 'nodes/task/task-b.md');
  assert.equal(get('noteworthy:nw-old').title, 'Use MPI');
  assert.equal(get('noteworthy:nw-old').source, fx.hex);
  assert.equal(get('noteworthy:nw-old').confidence, 0.9);
  assert.equal(get('noteworthy:nw-loose').title, 'A fact with no heading.');
  assert.deepEqual(get('noteworthy:nw-old').supersededBy, ['noteworthy:nw-new']);
  assert.deepEqual(get('noteworthy:nw-new').supersedes, ['noteworthy:nw-old']);
  assert.equal(m.sources[fx.hex].verified, true);
  assert.equal(m.sources['0'.repeat(64)].verified, false);
  assert.equal(m.edges.find((e) => e.id === 'e3').review, 'proposed');
  assert.equal(m.edges.find((e) => e.id === 'e1').review, 'accepted');
  assert.equal(m.transitions[0].source, fx.hex);
  assert.equal(m.asOf, '2026-01-03T00:00:00Z');
});

test('instance: the tree follows decomposes and notes, and never loops', () => {
  const m = loadInstance(fixture().konspektDir);
  assert.deepEqual(m.tree, {
    ref: 'project:project-demo',
    children: [
      {
        ref: 'node:goal-a',
        children: [
          { ref: 'node:task-b', children: [{ ref: 'noteworthy:nw-old', children: [] }] },
          { ref: 'noteworthy:nw-new', children: [] },
        ],
      },
      { group: 'group:noteworthy', title: 'Unattached noteworthy', children: [{ ref: 'noteworthy:nw-loose', children: [] }] },
    ],
  });
});

test('instance: problems are reported, not dropped silently', () => {
  const m = loadInstance(fixture().konspektDir);
  const text = m.issues.map((i) => `${i.file}: ${i.message}`).join('\n');
  assert.match(text, /noteworthy\/broken\.md: No YAML front matter/);
  assert.match(text, /Edge e5 points at noteworthy:nw-missing/);
  assert.match(text, /Edge e6 would make a cycle/);
  assert.match(text, /0{64}\.md: Source excerpt does not hash/);
  assert.equal(m.issues.length, 4);
});

test('instance: sources can be left out', () => {
  const fx = fixture();
  const m = loadInstance(fx.konspektDir, { embedSources: false });
  assert.equal(m.sources[fx.hex].text, null);
  assert.equal(m.sources[fx.hex].verified, true);
});

test('missing instance is an error', () => {
  assert.throws(() => loadInstance(path.join(os.tmpdir(), 'konspektor-nope', '.konspekt')), /project\.md is missing/);
});

test('render: self-contained, deterministic, and entity text cannot run', () => {
  const m = loadInstance(fixture().konspektDir);
  const html = renderHtml(m);
  assert.equal(html, renderHtml(m));
  assert.equal(html.match(/<script/g).length, 2);
  assert.ok(!html.includes('alert(1)</script>'));
  assert.ok(!/(src|href)=/.test(html.slice(0, html.indexOf('<script>'))));

  const data = /<script type="application\/json" id="konspektor-data">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.deepEqual(JSON.parse(data), JSON.parse(JSON.stringify(m)));

  const code = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.ok(csp.includes(`script-src ${hash(code)}`));
  assert.ok(csp.includes(`style-src ${hash(style)}`));
  assert.ok(csp.includes("default-src 'none'"));
});

test('write: only touches the file when the content changed', () => {
  const fx = fixture();
  assert.equal(isCurrent(fx.konspektDir), false);
  const first = write(fx.konspektDir);
  assert.equal(first.changed, true);
  assert.equal(first.outFile, path.join(fx.konspektDir, 'konspektor.html'));
  assert.equal(write(fx.konspektDir).changed, false);
  assert.equal(isCurrent(fx.konspektDir), true);
  fs.appendFileSync(path.join(fx.inst, 'noteworthy', 'nw-loose.md'), '\nMore.\n');
  assert.equal(isCurrent(fx.konspektDir), false);
  assert.equal(write(fx.konspektDir).changed, true);
});

test('extension: commands generate the file and drive the panel', async () => {
  const fx = fixture();
  const commands = new Map();
  const messages = [];
  const panels = [];
  const opened = [];
  let onActiveEditor = null;
  const vscode = {
    ViewColumn: { One: 1, Two: 2, Beside: -2 },
    Uri: { file: (p) => ({ scheme: 'file', fsPath: p }) },
    workspace: {
      workspaceFolders: [{ uri: { scheme: 'file', fsPath: fx.root } }],
      getWorkspaceFolder: () => undefined,
      getConfiguration: () => ({ get: (_k, d) => d }),
      createFileSystemWatcher: () => ({ onDidChange() {}, onDidCreate() {}, onDidDelete() {}, dispose() {} }),
    },
    window: {
      activeTextEditor: { document: { uri: { scheme: 'file', fsPath: path.join(fx.inst, 'noteworthy', 'nw-old.md') } } },
      showInformationMessage: async (text) => {
        messages.push(text);
        return undefined;
      },
      showWarningMessage: (text) => messages.push(text),
      showErrorMessage: (text) => messages.push(text),
      setStatusBarMessage: () => {},
      showTextDocument: (uri, opts) => opened.push({ uri, opts }),
      onDidChangeActiveTextEditor: (fn) => {
        onActiveEditor = fn;
        return { dispose() {} };
      },
      createWebviewPanel: (_type, title, column) => {
        const p = {
          title,
          viewColumn: column === -2 ? 2 : column,
          posted: [],
          webview: { html: '', postMessage: (m) => p.posted.push(m), onDidReceiveMessage: (fn) => (p.receive = fn) },
          onDidDispose: () => {},
          reveal: () => {},
          dispose: () => {},
        };
        panels.push(p);
        return p;
      },
    },
    commands: { registerCommand: (id, fn) => (commands.set(id, fn), { dispose() {} }) },
    env: { openExternal: (uri) => opened.push({ external: uri }) },
  };
  const load = Module._load;
  Module._load = (request, ...rest) => (request === 'vscode' ? vscode : load(request, ...rest));
  let extension;
  try {
    extension = require('../src/extension');
  } finally {
    Module._load = load;
  }
  const context = { subscriptions: [] };
  extension.activate(context);
  assert.deepEqual([...commands.keys()].sort(), ['konspektor.generate', 'konspektor.open', 'konspektor.openInBrowser']);

  await commands.get('konspektor.generate')();
  const out = path.join(fx.konspektDir, 'konspektor.html');
  assert.ok(fs.existsSync(out));
  assert.match(messages[0], /written: 5 entities, 6 edges, 4 issue\(s\)/);

  commands.get('konspektor.open')();
  assert.equal(panels.length, 1);
  assert.equal(panels[0].webview.html, fs.readFileSync(out, 'utf8'));
  assert.equal(panels[0].title, 'demo · map');
  panels[0].receive({ type: 'ready' });
  assert.deepEqual(panels[0].posted, [{ type: 'select', file: 'noteworthy/nw-old.md' }]);

  panels[0].receive({ type: 'open', file: 'nodes/goal/goal-a.md' });
  assert.equal(opened[0].uri.fsPath, path.join(fx.inst, 'nodes', 'goal', 'goal-a.md'));
  assert.equal(opened[0].opts.viewColumn, 1);
  panels[0].receive({ type: 'open', file: '../../../etc/passwd.md' });
  panels[0].receive({ type: 'open', file: 'konspektor.html' });
  assert.equal(opened.length, 1);

  onActiveEditor({ document: { uri: { scheme: 'file', fsPath: path.join(fx.inst, 'nodes', 'task', 'task-b.md') } } });
  onActiveEditor({ document: { uri: { scheme: 'file', fsPath: path.join(fx.root, 'README.md') } } });
  assert.deepEqual(panels[0].posted[1], { type: 'select', file: 'nodes/task/task-b.md' });
  assert.equal(panels[0].posted.length, 2);

  vscode.workspace.workspaceFolders = [];
  commands.get('konspektor.openInBrowser')();
  assert.match(messages.at(-1), /no \.konspekt\/instance\/project\.md/);
});
