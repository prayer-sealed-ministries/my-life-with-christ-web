/**
 * One entry, saved twice.
 *
 * Four ways this could happen were measured on 2026-12-31 and none of them
 * does: a double tap on Save, Save pressed while the recovery draft is still
 * being written, a reload in the middle of a save, and the same draft open in
 * two tabs. A fifth does, and it is the one the live journal actually showed.
 *
 * An unfinished draft outlives the sheet it came from. Nothing says so when a
 * fresh sheet is started, so the same sermon gets written again and saved —
 * and then, later, Home's "Continue writing" offers the leftover draft, which
 * saves a second entry carrying the identical words.
 *
 * The guard is deliberately the smallest one that catches every route to that
 * outcome rather than the one route found: a save that would CREATE an entry
 * whose words already exist says so once, and keeps the draft. Pressing Save
 * again saves the copy, because two copies of a sermon is a judgement only the
 * person writing it can make.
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

/** Write a sheet of the given kind and leave it unsaved, as walking away does. */
async function writeSheet(kind, title, notes) {
  await go('#home');
  await go(`#write/${kind}`);
  await waitFor(() => $('#entry-form'), 'the writing sheet');
  input('title', title);
  input(kind === 'prayer' ? 'prayer' : 'notes', notes);
  await waitFor(async () => (await drafts()).some((d) => d.form?.title === title), 'the draft to be written');
}

async function clear() {
  for (const row of await entries()) await db.remove('entries', row.id);
  for (const row of await drafts()) await db.remove('drafts', String(row.id));
}

test('the leftover draft of an entry already saved does not quietly become a second one', async () => {
  await clear();
  // A sheet started and walked away from, as happens when something interrupts.
  await writeSheet('sermon', 'The sower and the seed', 'The seed is the word of God.');
  const leftover = (await drafts())[0];
  assert.ok(leftover, 'the abandoned sheet left no draft, so this test proves nothing');

  // The same sermon written again on a fresh sheet, and saved.
  await writeSheet('sermon', 'The sower and the seed', 'The seed is the word of God.');
  save();
  await waitFor(async () => (await entries()).length === 1, 'the entry to be saved');

  // Home now offers the leftover draft. Continuing it and pressing Save must
  // not add a twin without saying so.
  await go(`#write/draft/${encodeURIComponent(leftover.id)}`);
  await waitFor(() => $('#entry-form'), 'the continued draft');
  save();
  await waitFor(() => /already have an entry with these words/i.test($('#form-error')?.textContent ?? ''), 'the warning');
  assert.equal((await entries()).length, 1, 'a second copy was created without asking');
  assert.equal((await drafts()).length, 1, 'the draft was discarded, so the writing would have been lost');

  // Said once, not forever: pressing Save again keeps the copy deliberately.
  save();
  await waitFor(async () => (await entries()).length === 2, 'the deliberate second copy');
  assert.equal((await drafts()).length, 0, 'the draft outlived the entry it became');
});

test('the warning belongs to the sheet that raised it, not to the next one', async () => {
  await clear();
  await writeSheet('sermon', 'Twice over', 'The same words.');
  save();
  await waitFor(async () => (await entries()).length === 1, 'the first entry');
  await writeSheet('sermon', 'Twice over', 'The same words.');
  save();
  await waitFor(() => /already have an entry/i.test($('#form-error')?.textContent ?? ''), 'the warning');

  // A different sheet entirely must save on its first press.
  await writeSheet('prayer', 'Something else', 'A different prayer.');
  save();
  await waitFor(async () => (await entries()).some((e) => e.kind === 'prayer'), 'the unrelated entry');
  assert.equal((await entries()).length, 2);
});

/*
  Two quick navigations fire two events, and by the time the first is heard the
  address already says where the second went. Acting on both drew the page twice,
  and the second drawing emptied a sheet somebody had begun to type on. It is
  also what made the tests above fail about one run in five on a busy machine.
*/
test('an event for an address already left behind does not redraw the sheet', async () => {
  await clear();
  await writeSheet('sermon', 'Still being written', 'Do not wipe this.');
  const form = $('#entry-form');
  w.dispatchEvent(new w.HashChangeEvent('hashchange', { newURL: 'https://companion.example/#home' }));
  await new Promise((done) => setTimeout(done, 300));
  assert.equal($('#entry-form'), form, 'the sheet was drawn again under the writer');
  assert.equal(w.document.getElementById('notes').value, 'Do not wipe this.');
});

test('an entry whose words differ is never mistaken for a copy', async () => {
  await clear();
  await writeSheet('sermon', 'On patience', 'Waiting is not wasted.');
  save();
  await waitFor(async () => (await entries()).length === 1, 'the first entry');
  await writeSheet('sermon', 'On patience', 'Waiting is not wasted, and it is not idle.');
  save();
  await waitFor(async () => (await entries()).length === 2, 'the second, genuinely different entry');
  assert.equal($('#form-error')?.textContent ?? '', '', 'a different entry was called a copy');
});

test('editing a saved entry and saving it again is not a copy of itself', async () => {
  await clear();
  await writeSheet('sermon', 'Edited later', 'As first written.');
  save();
  const [saved] = await waitFor(async () => { const rows = await entries(); return rows.length === 1 ? rows : null; }, 'the entry');
  await go(`#write/edit/${encodeURIComponent(saved.id)}`);
  await waitFor(() => $('#entry-form'), 'the edit sheet');
  save();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await entries()).length, 1, 'saving an entry again duplicated it');
  assert.equal($('#form-error')?.textContent ?? '', '', 'an entry was warned about against itself');
});
