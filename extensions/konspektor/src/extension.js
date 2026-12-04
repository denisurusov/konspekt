// Copyright 2026 Jan Rock
// SPDX-License-Identifier: Apache-2.0

'use strict';

const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const { write } = require('./generate');

let panel = null;
let panelDir = null;
let pendingFile = null;

function hasInstance(folder) {
  return (
    folder.uri.scheme === 'file' &&
    fs.existsSync(path.join(folder.uri.fsPath, '.konspekt', 'instance', 'project.md'))
  );
}

// The workspace folder of the active editor if it has an instance, else the
// first folder that does.
function findKonspektDir() {
  const folders = vscode.workspace.workspaceFolders || [];
  const editor = vscode.window.activeTextEditor;
  const own = editor ? vscode.workspace.getWorkspaceFolder(editor.document.uri) : undefined;
  const folder = own && hasInstance(own) ? own : folders.find(hasInstance);
  return folder ? path.join(folder.uri.fsPath, '.konspekt') : null;
}

function options() {
  const config = vscode.workspace.getConfiguration('konspektor');
  return { embedSources: config.get('embedSources', true) };
}

function regenerate(dir, quiet) {
  const konspektDir = dir || findKonspektDir();
  if (!konspektDir) {
    if (!quiet) {
      vscode.window.showWarningMessage('Konspektor: no .konspekt/instance/project.md in this workspace.');
    }
    return null;
  }
  try {
    return { konspektDir, ...write(konspektDir, options()) };
  } catch (err) {
    const text = `Konspektor: ${err instanceof Error ? err.message : String(err)}`;
    if (quiet) vscode.window.setStatusBarMessage(text, 8000);
    else vscode.window.showErrorMessage(text);
    return null;
  }
}

function instanceRelative(konspektDir, fsPath) {
  const rel = path.relative(path.join(konspektDir, 'instance'), fsPath);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

function postSelection(file) {
  if (panel && file) panel.webview.postMessage({ type: 'select', file });
}

function openEntityFile(file) {
  if (!panel || !panelDir || typeof file !== 'string') return;
  const instance = path.join(panelDir, 'instance');
  const target = path.resolve(instance, file);
  if (!target.startsWith(instance + path.sep) || !target.endsWith('.md') || !fs.existsSync(target)) return;
  const column = panel.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
  vscode.window.showTextDocument(vscode.Uri.file(target), { viewColumn: column, preview: true });
}

function showPanel(result) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('konspektor', 'Konspektor', vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [],
    });
    panel.onDidDispose(() => {
      panel = null;
      panelDir = null;
    });
    panel.webview.onDidReceiveMessage((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ready') {
        postSelection(pendingFile);
        pendingFile = null;
      } else if (msg.type === 'open') {
        openEntityFile(msg.file);
      }
    });
  } else {
    panel.reveal(undefined, true);
  }
  panelDir = result.konspektDir;
  panel.title = `${result.model.project.title} · map`;
  if (panel.webview.html !== result.html) {
    panel.webview.html = result.html;
  } else {
    postSelection(pendingFile);
    pendingFile = null;
  }
}

function activate(context) {
  const command = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  command('konspektor.generate', async () => {
    const r = regenerate();
    if (!r) return;
    const issues = r.model.issues.length ? `, ${r.model.issues.length} issue(s)` : '';
    const picked = await vscode.window.showInformationMessage(
      `konspektor.html ${r.changed ? 'written' : 'is up to date'}: ${r.model.entities.length} entities, ${r.model.edges.length} edges${issues}.`,
      'Open Mind Map',
    );
    if (picked) showPanel(r);
  });

  command('konspektor.open', () => {
    const editor = vscode.window.activeTextEditor;
    const r = regenerate();
    if (!r) return;
    pendingFile = editor ? instanceRelative(r.konspektDir, editor.document.uri.fsPath) : null;
    showPanel(r);
  });

  command('konspektor.openInBrowser', () => {
    const r = regenerate();
    if (r) vscode.env.openExternal(vscode.Uri.file(r.outFile));
  });

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (panel && panelDir && editor && editor.document.uri.scheme === 'file') {
        postSelection(instanceRelative(panelDir, editor.document.uri.fsPath));
      }
    }),
  );

  // Only Markdown under .konspekt is watched, so writing konspektor.html never
  // triggers another run.
  const watcher = vscode.workspace.createFileSystemWatcher('**/.konspekt/**/*.md');
  let timer = null;
  const onChange = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const auto = vscode.workspace.getConfiguration('konspektor').get('autoGenerate', false);
      if (!panel && !auto) return;
      const r = regenerate(panelDir, true);
      if (r && panel && panel.webview.html !== r.html) panel.webview.html = r.html;
    }, 500);
  };
  watcher.onDidChange(onChange);
  watcher.onDidCreate(onChange);
  watcher.onDidDelete(onChange);
  context.subscriptions.push(watcher, {
    dispose: () => {
      if (timer) clearTimeout(timer);
    },
  });
}

function deactivate() {
  if (panel) panel.dispose();
}

module.exports = { activate, deactivate };
