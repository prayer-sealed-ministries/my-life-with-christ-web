/**
 * What a new entry starts as, and which fields it offers.
 *
 * "Write about this passage" and "Write about [topic]" both started a SERMON,
 * because `newEntry('sermon')` is the default and nobody had told those two
 * routes otherwise. Somebody opening a psalm to write about it was handed a
 * sheet asking for a speaker and a sermon series.
 *
 * The fields follow the same idea: a prayer has no speaker and no series, so
 * offering those boxes on every entry made the sheet longer than the writing.
 * But the rule that matters more is the opposite one — a field holding
 * somebody's words is never hidden, whatever the kind says. Content wins over
 * tidiness, every time, and this file asserts that direction specifically.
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
for (const k of ['window', 'document', 'location', 'FormData', 'Event', 'CustomEvent', 'HTMLElement']) {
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

const SETTLE_MS = 8000;
const $ = (sel) => w.document.querySelector(sel);
async function waitFor(check, what) {
  const end = Date.now() + SETTLE_MS;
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
  } finally {
    observer.disconnect();
  }
}
function input(id, value) {
  const el = w.document.getElementById(id);
  assert.ok(el, 'missing ' + id);
  el.value = value;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
}
function setKind(value) {
  const kind = $('#kind');
  assert.ok(kind, 'no kind control');
  kind.value = value;
  kind.dispatchEvent(new w.Event('change', { bubbles: true }));
}

test('writing about a passage starts as a Bible reading', async () => {
  await go('#write/passage/ruth/ruth-1-1-5');
  assert.equal($('#kind').value, 'reading');
  // And the passage it was started from is on the entry.
  assert.match($('#main').textContent, /Filed under/);
});

test('writing about a topic starts as a Reflection', async () => {
  await go('#write/topic/faith');
  assert.equal($('#kind').value, 'reflection');
});

test('a sermon offers speaker and series; a prayer does not', async () => {
  await go('#write/sermon');
  assert.ok($('#speaker'), 'a sermon should offer a speaker');
  assert.ok($('#sermonSeries'), 'a sermon should offer a series');

  setKind('prayer');
  assert.equal($('#kind').value, 'prayer');
  assert.equal($('#speaker'), null, 'a prayer should not ask for a speaker');
  assert.equal($('#sermonSeries'), null, 'a prayer should not ask for a series');

  // The link field is general — only its label is sermon-specific.
  assert.ok($('#link'), 'the link field belongs to every kind');
});

test('a field with something in it is never hidden, and never wiped', async () => {
  await go('#write/sermon');
  input('speaker', 'Pastor Example');
  input('sermonSeries', 'A Fictional Series');

  setKind('prayer');

  // Still on screen, because they hold words.
  assert.ok($('#speaker'), 'a speaker with content must stay visible');
  assert.ok($('#sermonSeries'), 'a series with content must stay visible');
  assert.equal($('#speaker').value, 'Pastor Example');
  assert.equal($('#sermonSeries').value, 'A Fictional Series');
});

test('changing the kind keeps the passage the entry was started from', async () => {
  await go('#write/passage/ruth/ruth-1-1-5');
  const before = $('.filed-under')?.textContent;
  assert.ok(before, 'the passage was not filed under anything to begin with');

  setKind('prayer');
  assert.equal($('#kind').value, 'prayer');
  assert.equal($('.filed-under')?.textContent, before, 'the passage link was lost');
});

test('changing the kind keeps the topic the entry was started from', async () => {
  await go('#write/topic/faith');
  const chips = () => [...w.document.querySelectorAll('#topic-chips [data-action="remove-topic"]')].map((b) => b.dataset.id);
  const before = chips();
  assert.ok(before.length > 0, 'no topic chip to begin with');

  setKind('letter');
  assert.equal($('#kind').value, 'letter');
  assert.deepEqual(chips(), before, 'the topic was lost');
});

test('writing already typed survives a kind change', async () => {
  await go('#write/reading');
  input('notes', 'ZZKIND fictional notes');
  input('title', 'ZZKIND title');

  setKind('reflection');

  assert.equal($('#notes').value, 'ZZKIND fictional notes');
  assert.equal($('#title').value, 'ZZKIND title');
});

test('a field removed from the form does not erase what the entry already holds', async () => {
  /*
    The safety net under the rule above, exercised directly.

    Conditional rendering keeps a populated field on screen, so the UI never
    reaches this path — which would make the guard in `collectEntry` a piece of
    code no test could fail. So the situation is staged: the field is taken out
    of the form the way a future condition might take it out, and the entry is
    then collected. `FormData` has no value for a field that is not there, and
    writing '' for it would quietly erase a speaker somebody typed.
  */
  await go('#write/sermon');
  input('speaker', 'Pastor Example');
  input('title', 'ZZKIND keeps speaker');

  $('#speaker').closest('.field').remove();
  assert.equal($('#speaker'), null, 'the field was not actually removed');

  // Any input triggers a draft save, which collects the form.
  input('title', 'ZZKIND keeps speaker still');

  const draft = await waitFor(
    async () => (await (await import('../dist/storage.js')).all('drafts'))
      .find((d) => d.form?.title === 'ZZKIND keeps speaker still'),
    'the draft to be written',
  );
  assert.equal(draft.form.speaker, 'Pastor Example', 'the speaker was erased with the field');
});
