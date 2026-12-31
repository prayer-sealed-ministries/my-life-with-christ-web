/**
 * Continue this story, as somebody meets it: the button, the two links, and
 * what is said when the earlier entry is not there.
 *
 * Every string is fictional.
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
const make = async (id, extra = {}) => { const e = { ...newEntry('sermon'), id, title: `ZZ ${id}`, notes: `Words of ${id}`, date: '2026-03-01', ...extra }; await db.put('entries', e); return e; };
const stored = async (id) => (await entries()).find((e) => e.id === id);
const box = () => $('#story-links')?.textContent.replace(/\s+/g, ' ').trim();
const toggle = () => $('[data-action="toggle-story"]');
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));

test('a saved entry is continued by a new one, and each links to the other', async () => {
  await clear();
  await make('first');
  await go('#entry/first');
  assert.equal(box(), undefined, 'an entry with no story should say nothing about one');
  const start = [...w.document.querySelectorAll('#main a')].find((a) => a.textContent === 'Continue this story');
  await go(start.getAttribute('href'));
  await waitFor(() => $('#entry-form'), 'the new sheet');
  assert.match(box(), /^Continues ZZ first, /);
  assert.equal($('#kind').value, 'reflection', 'a sermon is followed by a reflection, which the sheet can change');
  input('title', 'ZZ second');
  input('reflection', 'What came of it');
  await waitFor(async () => (await drafts())[0]?.form.continues === 'first', 'the draft to hold the link');
  save();
  const second = await waitFor(async () => (await entries()).find((e) => e.title === 'ZZ second'), 'the entry to be saved');
  assert.equal(second.continues, 'first');
  assert.equal('continues' in (await stored('first')), false, 'the earlier entry is not changed');
  await go('#entry/' + second.id);
  assert.equal($('#story-links a').getAttribute('href'), '#entry/first');
  await make('third', { continues: 'first', date: '2026-05-01' });
  await go('#entry/first');
  assert.deepEqual([...w.document.querySelectorAll('#story-links li a')].map((a) => a.textContent).sort(), ['ZZ second', 'ZZ third']);
});

test('an earlier entry that is deleted or missing is said to be, without its title', async () => {
  await clear();
  await make('first'); await make('second', { continues: 'first' });
  await db.setDeletedAt(['first'], new Date().toISOString());
  await go('#entry/second');
  assert.match(box(), /^Continues an entry that was deleted\. It is in Recently deleted, and this link works again if you put it back\.$/);
  assert.doesNotMatch($('#main').textContent, /ZZ first/);
  await db.setDeletedAt(['first'], null);
  await go('#entry/second');
  assert.match(box(), /^Continues ZZ first, /);
  await db.setDeletedAt(['first'], new Date().toISOString());
  await db.destroyDeleted('first');
  await go('#entry/second');
  assert.equal(box(), 'Continues an earlier entry that is no longer in this journal.');
  assert.equal((await stored('second')).continues, 'first', 'it may still come back in a file');
});

test('an address naming a deleted entry does not start a page that continues it', async () => {
  await clear();
  await make('first', { deletedAt: new Date().toISOString() });
  await go('#write/continue/first');
  assert.equal($('#entry-form'), null);
  assert.match($('#main h1').textContent, /deleted/);
});

test('a link can be taken off, kept after all, and is gone only once saved', async () => {
  await clear();
  await make('first'); await make('second', { continues: 'first' });
  await go('#write/edit/second');
  await waitFor(() => $('#entry-form'), 'the sheet');
  input('notes', 'Words of second, and more');
  toggle().focus();
  click(toggle());
  assert.match(box(), /^Once you save, this no longer continues ZZ first/);
  assert.equal(w.document.activeElement, toggle(), 'the button changes its words and keeps the focus');
  assert.equal(toggle().textContent, 'Keep the link');
  await waitFor(async () => (await drafts())[0]?.form.continues === '', 'the draft to say it was taken off');
  assert.equal((await stored('second')).continues, 'first');
  // Walk away and come back: the choice is still there, and can still be undone.
  await go('#home');
  await go('#write/edit/second');
  await waitFor(() => $('#entry-form'), 'the sheet again');
  assert.match(box(), /^Once you save, this no longer continues ZZ first/);
  assert.equal($('#notes').value, 'Words of second, and more');
  click(toggle());
  assert.match(box(), /^Continues ZZ first/);
  await waitFor(async () => (await drafts())[0]?.form.continues === 'first', 'the draft to hold it again');
  click(toggle());
  save();
  await waitFor(async () => (await drafts()).length === 0, 'the save');
  const saved = await stored('second');
  assert.equal('continues' in saved, false);
  assert.equal(saved.notes, 'Words of second, and more');
});

test('changing the kind re-draws the sheet and keeps the link', async () => {
  await clear();
  await make('first');
  await go('#write/continue/first');
  await waitFor(() => $('#entry-form'), 'the sheet');
  $('#kind').value = 'prayer';
  $('#kind').dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.match(box(), /^Continues ZZ first/);
  input('prayer', 'Thank you');
  save();
  const saved = await waitFor(async () => (await entries()).find((e) => e.prayer === 'Thank you'), 'the save');
  assert.deepEqual([saved.kind, saved.continues], ['prayer', 'first']);
});
