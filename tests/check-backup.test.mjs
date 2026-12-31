/**
 * Check my backup: what it says about a file, and that it changes nothing.
 *
 * The app's own report runs beside this edition's. What must never happen is a
 * damaged, partial or empty file being called good, or a file this page simply
 * cannot open being called damaged. Every string is fictional.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { createRequire } from 'node:module';
import { newEntry, entryDraft, makeJourney } from '../dist/core.js';
import { backupVerdict, describeBackup, unreadableBackup } from '../dist/backup-report.js';

const tmp = new URL('../.test-tmp/check-backup/', import.meta.url);
await mkdir(tmp, { recursive: true });
await writeFile(new URL('app-report.mjs', tmp), stripTypeScriptTypes(await readFile(new URL('../compat/src/export/backup-report.ts', import.meta.url), 'utf8')));
const app = await import(new URL('app-report.mjs', tmp).href);

const entry = (id, extra = {}) => ({ ...newEntry('sermon'), id, title: `ZZ ${id}`, date: '2026-03-01', notes: 'Words', createdAt: `2026-03-01T10:00:00.${id.padStart(3, '0')}Z`, ...extra });
const file = (entries, extra = {}) => ({ format: 'journey-export', version: 1, exportedAt: '2026-12-30T09:00:00.000Z', entries, ...extra });
const deleted = entry('9', { deletedAt: '2026-12-29T09:00:00.000Z' });
const files = {
  whole: file([entry('1'), entry('2', { kind: 'prayer', date: '2026-05-01' }), entry('3', { date: '2025-01-01' })]),
  many: file(Array.from({ length: 8 }, (_, i) => entry(String(i), { kind: i % 3 ? 'reflection' : 'sermon' }))),
  untitled: file([entry('1', { title: ' ' }), entry('2', { title: '' })]),
  drafts: file([entry('1')], { drafts: [entryDraft(entry('5')), entryDraft(entry('6'))] }),
  partial: file([entry('1')], { filter: {} }),
  empty: file([]),
  withDeleted: file([entry('1')], { recentlyDeleted: [deleted] }),
  onlyDeleted: file([], { recentlyDeleted: [deleted] }),
};

test('the report is the app\'s, word for word', () => {
  for (const [name, journey] of Object.entries(files)) for (const source of ['archive', 'json', 'protected']) {
    const theirs = app.describeBackup({ ...journey, source, warnings: [] });
    const ours = describeBackup(journey, source);
    assert.deepEqual(ours, theirs, name);
    assert.equal(backupVerdict(ours), app.backupVerdict(theirs), name);
  }
  for (const cause of [Object.assign(Error('A file does not match its checksum.'), { name: 'ArchiveIntegrityError' }), Error('Not a journal.'), 'odd', undefined]) {
    assert.deepEqual(unreadableBackup(cause), app.unreadableBackup(cause));
  }
});

test('only a whole, undamaged journal is called good', () => {
  const good = 'This backup was read, and nothing is missing or damaged.';
  for (const [name, journey] of Object.entries(files)) assert.equal(backupVerdict(describeBackup(journey)) === good, !['partial', 'empty'].includes(name), name);
  assert.equal(backupVerdict(unreadableBackup(Error('x'))), 'This file could not be read as a backup.');
});

/* The page itself. */
const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, { url: 'https://companion.example/', pretendToBeVisual: true });
const w = dom.window;
for (const k of ['window', 'document', 'location', 'FormData', 'Event', 'CustomEvent', 'HTMLElement', 'MouseEvent']) {
  globalThis[k] = k === 'window' ? w : w[k];
}
globalThis.indexedDB = indexedDB;
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
w.scrollTo = () => {};
w.HTMLElement.prototype.scrollIntoView = () => {};
w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
w.HTMLDialogElement.prototype.close = function () { this.open = false; };
w.qrcode = createRequire(import.meta.url)('qrcode-generator');
URL.createObjectURL = () => 'blob:local-test';
URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () {};

await import('../dist/app.js');
await w.lwcReady;
const db = await import('../dist/storage.js');

const SETTLE = 8000;
const $ = (sel) => w.document.querySelector(sel);

async function waitFor(check, what) {
  const end = Date.now() + SETTLE;
  for (;;) {
    const r = await check();
    if (r) return r;
    if (Date.now() >= end) assert.fail(`Timed out waiting for ${what}`);
    await new Promise((r2) => setTimeout(r2, 10));
  }
}
async function go(hash) {
  let replaced = false;
  const observer = new w.MutationObserver(() => { replaced = true; });
  observer.observe($('#main'), { childList: true });
  try {
    if (w.location.hash === hash) w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    else w.location.hash = hash;
    await waitFor(() => replaced || w.location.hash !== hash, `${hash} to render`);
  } finally { observer.disconnect(); }
}
const input = (id, v) => {
  const el = w.document.getElementById(id);
  assert.ok(el, 'missing ' + id);
  el.value = v;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
};
const save = () => $('#entry-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const entries = () => db.all('entries');
const drafts = () => db.all('drafts');

async function clear() {
  for (const row of await entries()) await db.remove('entries', row.id);
  for (const row of await drafts()) await db.remove('drafts', String(row.id));
}
const { protect } = await import('../dist/core.js');
const choose = (name, bytes, size) => {
  const el = $('#check-file'), data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  Object.defineProperty(el, 'files', { value: [{ name, size: size ?? data.length, arrayBuffer: async () => { await choose.wait?.(name); return data.slice().buffer; } }], configurable: true });
  el.dispatchEvent(new w.Event('change', { bubbles: true }));
};
const said = () => $('#check-result').textContent.replace(/\s+/g, ' ');
const verdict = (text) => waitFor(() => $('#check-verdict')?.textContent === text, text);

beforeEach(async () => { choose.wait = undefined; await clear(); await go('#home'); await go('#check'); });

test('a good file is described, and the journal is exactly as it was', async () => {
  await db.put('entries', entry('mine', { createdAt: '2026-01-01T00:00:00.000Z' }));
  const before = JSON.stringify([await entries(), await drafts(), await db.all('settings')]);
  choose('zz-backup.json', JSON.stringify(files.withDeleted));
  await verdict('This backup was read, and nothing is missing or damaged.');
  assert.match(said(), /zz-backup\.json/);
  assert.match(said(), /Entries1/); assert.match(said(), /Recently deleted1/); assert.match(said(), /ZZ 1/);
  assert.doesNotMatch(said(), /ZZ 9/, 'a deleted entry is counted, not shown');
  assert.equal(JSON.stringify([await entries(), await drafts(), await db.all('settings')]), before);
});

test('a file cut short, or not a journal, is not called good', async () => {
  const whole = JSON.stringify(files.whole);
  choose('cut.json', whole.slice(0, whole.length / 2));
  await verdict('This file could not be read as a backup.');
  assert.match(said(), /not all there/);
  choose('other.json', '{"hello":"world"}');
  await waitFor(() => /other\.json/.test(said()), 'the second answer');
  assert.equal($('#check-verdict').textContent, 'This file could not be read as a backup.');
  assert.doesNotMatch(said(), /Entries0/);
  choose('damaged.zip', new Uint8Array([0x50, 0x4b, 3, 4, ...Array(60).fill(0)]));
  await waitFor(() => /damaged\.zip/.test(said()), 'the third answer');
  assert.match(said(), /Keep the file: a backup that fails this check is usually a copy that did not finish/);
});

test('a file too large for this page is not called damaged', async () => {
  choose('large.zip', 'x', 17 * 1024 * 1024);
  await waitFor(() => /large\.zip/.test(said()), 'the answer');
  assert.match(said(), /does not mean anything is wrong with it/);
  assert.doesNotMatch(said(), /did not finish/);
});

test('a protected file asks for its password, and a wrong one can be tried again', async () => {
  choose('zz.lwc', JSON.stringify(await protect(makeJourney([entry('1')]), 'a fictional password')));
  await waitFor(() => $('#check-unlock'), 'the password box');
  assert.equal(w.document.activeElement, $('#check-password'));
  const submit = (password) => { $('#check-password').value = password; $('#check-unlock').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); };
  submit('wrong');
  await waitFor(() => $('#check-error')?.textContent, 'the refusal');
  assert.match($('#check-error').textContent, /Check the password/);
  submit('a fictional password');
  await verdict('This backup was read, and nothing is missing or damaged.');
  assert.match(said(), /a password-protected transfer/);
});

test('a slow file never answers for one chosen after it, or after the page is left', async () => {
  let release; const held = new Promise((r) => { release = r; });
  choose.wait = (name) => (name === 'slow.json' ? held : undefined);
  choose('slow.json', JSON.stringify(files.empty));
  choose('quick.json', JSON.stringify(files.whole));
  await waitFor(() => /quick\.json/.test(said()), 'the quick answer');
  release(); await new Promise((r) => setTimeout(r, 30));
  assert.match(said(), /quick\.json/);
  await go('#home'); await go('#check');
  assert.match(said(), /Nothing checked yet/);
});
