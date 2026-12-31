/**
 * The share dialog: what is ticked, what is shown, and what leaves.
 *
 * Whatever the button, what leaves is the text in the preview. Every string is
 * fictional.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { indexedDB } from 'fake-indexeddb';
import { createRequire } from 'node:module';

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


const { newEntry } = await import('../dist/core.js');
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const tick = (id, on = true) => { const el = $(id); el.checked = on; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const make = async (extra = {}) => { const e = { ...newEntry('sermon'), title: 'ZZ Shared', date: '2026-03-01', notes: 'NOTES', reflection: 'REFLECTION', prayer: 'PRAYER', sourceMaterial: { body: 'PROVIDED', filename: 'f.txt', format: 'txt', importedAt: '2026-03-01T10:00:00.000Z' }, ...extra }; await db.put('entries', e); return e; };
const open = async (e) => { await go('#entry/' + e.id); click($('[data-action="share-entry"]')); return () => $('#share-preview').textContent; };
const give = (name, value) => Object.defineProperty(w.navigator, name, { value, configurable: true });

test('private writing starts unticked every time, and nothing is remembered', async () => {
  await clear();
  const e = await make();
  let preview = await open(e);
  assert.deepEqual([...w.document.querySelectorAll('[data-choice]')].filter((c) => !c.checked).map((c) => c.id), ['share-reflection', 'share-prayer', 'share-provided']);
  assert.match(preview(), /NOTES/);
  assert.doesNotMatch(preview(), /REFLECTION|PRAYER|PROVIDED/);
  tick('#share-prayer');
  assert.match(preview(), /PRAYER/);
  assert.doesNotMatch(preview(), /REFLECTION|PROVIDED/);
  click($('[data-dialog="cancel"]'));
  preview = await open(e);
  assert.doesNotMatch(preview(), /PRAYER/);
  assert.match($('#dialog-body').textContent, /cannot be taken back/);
  click($('[data-dialog="cancel"]'));
});

test('a switch with nothing behind it is off limits, and an empty page cannot be sent', async () => {
  await clear();
  const preview = await open(await make({ reflection: '', prayer: ' ', sourceMaterial: undefined }));
  assert.equal($('#share-reflection').disabled && $('#share-prayer').disabled && $('#share-provided').disabled, true);
  assert.equal($('#share-notes').disabled, false);
  tick('#share-notes', false);
  assert.equal(preview(), 'Nothing selected yet.');
  for (const id of ['#share-text', '#share-print', '#share-download']) assert.equal($(id).disabled, true, id);
  click($('[data-dialog="cancel"]'));
});

test('the share sheet and the clipboard are given exactly the preview', async () => {
  await clear();
  const e = await make(), sent = [];
  give('share', async (data) => { sent.push(data.text); });
  let preview = await open(e), shown = preview();
  assert.equal($('#share-text').textContent, 'Share as text');
  click($('#share-text'));
  await waitFor(() => sent.length === 1 && !$('#dialog').open, 'the share');
  assert.equal(sent[0], shown);
  give('share', undefined);
  give('clipboard', { writeText: async (text) => { sent.push(text); } });
  preview = await open(e); shown = preview();
  assert.equal($('#share-text').textContent, 'Copy text');
  click($('#share-text'));
  await waitFor(() => sent.length === 2 && !$('#dialog').open, 'the copy');
  assert.equal(sent[1], shown);
});

test('dismissing the share sheet says nothing, and a failure says nothing left', async () => {
  await clear();
  const e = await make();
  let answer = new w.DOMException('dismissed', 'AbortError'), asked = 0;
  give('share', async () => { asked++; throw answer; });
  await open(e);
  click($('#share-text'));
  await waitFor(() => asked === 1, 'the sheet');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal($('#share-error').textContent, '');
  assert.equal($('#dialog').open, true);
  answer = new Error('refused');
  click($('#share-text'));
  await waitFor(() => /Nothing has left this browser/.test($('#share-error').textContent), 'the explanation');
  give('share', undefined);
  click($('[data-dialog="cancel"]'));
});

test('several entries are shared under one set of choices', async () => {
  await clear();
  await make({ title: 'ZZ One' }); await make({ title: 'ZZ Two', prayer: 'SECOND PRAYER' });
  await go('#transfer');
  click($('[data-action="export-readable"]'));
  const text = () => $('#share-preview').textContent;
  assert.match(text(), /ZZ One/); assert.match(text(), /ZZ Two/);
  assert.doesNotMatch(text(), /PRAYER/);
  assert.match($('#dialog h2').textContent, /2 entries/);
  click($('[data-dialog="cancel"]'));
});
