/**
 * Choosing a passage instead of remembering its reference.
 *
 * The app has had a picker since the beginning: choose a book, see all of its
 * passages, pick one. The companion's write page had a bare text box, so
 * somebody who knew the message was about the woman at the well had to
 * remember that it is John 4:1-26.
 *
 * The rule that shapes every test here is the one about not losing writing.
 * The picker is allowed to fill a field in when — and only when — somebody
 * chooses a passage. Opening it, browsing it and cancelling it must leave a
 * half-typed reference exactly as it was, because the alternative is a tool
 * that quietly overwrites what a person wrote.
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
const db = await import('../dist/storage.js');
const S = await import('../dist/scripture.js');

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
  } finally {
    observer.disconnect();
  }
}
function click(sel) {
  const el = $(sel);
  assert.ok(el, 'missing ' + sel);
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function input(id, value) {
  const el = w.document.getElementById(id);
  assert.ok(el, 'missing ' + id);
  el.value = value;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
}
function choose(sel, value) {
  const el = $(sel);
  assert.ok(el, 'missing ' + sel);
  el.value = value;
  el.dispatchEvent(new w.Event('change', { bubbles: true }));
}
/** Open the picker for a field and wait for a book's passages to arrive. */
/*
  Open the "Add passage" picker first, where the Main Scripture field lives.

  The owner's rule of 2026-12-31 put it behind a button so that the box a
  reader came to type in is on the first screen. Everything inside it — the
  typed reference, the browse-by-book dialog — is unchanged, which is what
  these tests are about.
*/
async function openAboutPassage() {
  if ($('#mainScripture')) return;
  const opener = $('[data-action="about-passage"]');
  if (!opener) return;
  click('[data-action="about-passage"]');
  await waitFor(() => $('#mainScripture'), 'the passage picker');
}

async function pickFrom(buttonSel, bookId) {
  if (buttonSel.includes('mainScripture')) await openAboutPassage();
  click(buttonSel);
  await waitFor(() => $('#picker-book'), 'the picker to open');
  choose('#picker-book', bookId);
  await waitFor(() => $('#picker-passage')?.options.length > 1, `${bookId} passages to load`);
}

test('the picker offers every passage of a book, in the Bible page’s own wording', async () => {
  await go('#write/sermon');
  await pickFrom('[data-action="pick-passage"][data-target="mainScripture"]', 'john');

  const sections = await S.loadSections();
  const segments = sections.segmentsForBook('john');
  // Every passage, gaps included — the same list the Bible page shows.
  assert.equal($('#picker-passage').options.length - 1, segments.length);

  const labels = [...$('#picker-passage').options].slice(1).map((o) => o.textContent);
  const first = segments[0];
  const reference = S.refToString(S.segmentRef(first, 'john'));
  const title = S.segmentTitle(first);
  assert.equal(labels[0], title && title !== reference ? `${title} — ${reference}` : reference);
});

test('picking a passage fills the reference in', async () => {
  await go('#write/sermon');
  await pickFrom('[data-action="pick-passage"][data-target="mainScripture"]', 'john');

  const id = [...$('#picker-passage').options][1].value;
  choose('#picker-passage', id);
  click('#picker-use');

  const sections = await S.loadSections();
  const segment = sections.segmentsForBook('john').find((x) => x.id === id);
  assert.equal($('#mainScripture').value, S.refToString(S.segmentRef(segment, 'john')));
});

test('opening and cancelling never touches what was typed', async () => {
  await go('#write/sermon');
  await openAboutPassage();
  input('mainScripture', 'Romans 8:28-30');

  await pickFrom('[data-action="pick-passage"][data-target="mainScripture"]', 'psalms');
  // Browse around, then leave without choosing.
  choose('#picker-passage', [...$('#picker-passage').options][1].value);
  click('[data-dialog="cancel"]');

  assert.equal($('#mainScripture').value, 'Romans 8:28-30', 'cancelling overwrote a typed reference');
});

test('a typed range the headings do not cover still saves', async () => {
  await go('#write/sermon');
  input('title', 'ZZPICK typed range');
  await openAboutPassage();
  input('mainScripture', 'Romans 8:28-30');
  input('notes', 'ZZPICK notes');

  /*
    Wait for the draft to hold the thing being asserted, not merely to exist.

    Each keystroke queues a save, so "a draft with this title" can be the one
    written after the title and before the reference — which under load is
    exactly what was found, and the assertion then failed on an empty
    `scriptureRefs` that was never going to be anything else.
  */
  const draft = await waitFor(
    async () =>
      (await db.all('drafts')).find(
        (d) =>
          d.form?.title === 'ZZPICK typed range' &&
          JSON.stringify(d.form.scriptureRefs ?? []).includes('Romans 8:28-30'),
      ),
    'the draft to carry the typed range',
  );
  assert.match(JSON.stringify(draft.form.scriptureRefs ?? draft.form), /Romans 8:28-30/);
});

test('the picker works for a reference note too', async () => {
  await go('#write/sermon');
  click('[data-action="add-reference"]');
  await waitFor(() => $('#ref-0-reference'), 'a reference row');

  await pickFrom('[data-action="pick-passage"][data-target="ref-0-reference"]', 'obadiah');
  const id = [...$('#picker-passage').options][1].value;
  choose('#picker-passage', id);
  click('#picker-use');

  const sections = await S.loadSections();
  const segment = sections.segmentsForBook('obadiah').find((x) => x.id === id);
  assert.equal($('#ref-0-reference').value, S.refToString(S.segmentRef(segment, 'obadiah')));
});

test('the longest book and the shortest both list completely', async () => {
  const sections = await S.loadSections();
  for (const [bookId, least] of [['psalms', 150], ['obadiah', 1]]) {
    await go('#write/sermon');
    await pickFrom('[data-action="pick-passage"][data-target="mainScripture"]', bookId);
    const offered = $('#picker-passage').options.length - 1;
    const actual = sections.segmentsForBook(bookId).length;
    assert.equal(offered, actual, `${bookId} offered ${offered} of ${actual}`);
    assert.ok(actual >= least, `${bookId} has only ${actual} passages`);
    click('[data-dialog="cancel"]');
  }
});

test('a picked passage survives save, reopen and export', async () => {
  await go('#write/sermon');
  input('title', 'ZZPICK round trip');
  input('notes', 'ZZPICK notes for the round trip');

  await pickFrom('[data-action="pick-passage"][data-target="mainScripture"]', 'ruth');
  const id = [...$('#picker-passage').options][1].value;
  choose('#picker-passage', id);
  click('#picker-use');
  const expected = $('#mainScripture').value;
  assert.ok(expected, 'nothing was filled in');

  $('#entry-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  const saved = await waitFor(
    async () => (await db.all('entries')).find((e) => e.title === 'ZZPICK round trip'),
    'the saved entry',
  );

  // Reopen it.
  await go(`#write/edit/${saved.id}`);
  assert.equal($('#mainScripture').value, expected, 'the reference did not come back');

  // And it is in the entry's own data, which is what an export carries.
  assert.match(JSON.stringify(saved), new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('a picked passage arrives intact in the native app', async () => {
  /*
    The last leg, through the app's own importer rather than a description of
    it. A reference that survives the companion but changes shape on the way
    into the app is a reference somebody loses, and the whole point of picking
    from the Bible's own divisions is that both sides mean the same passage.
  */
  const { stripTypeScriptTypes } = await import('node:module');
  const { readFile: read, writeFile, mkdir } = await import('node:fs/promises');
  const tmp = new URL('../.test-tmp/picker/', import.meta.url);
  await mkdir(tmp, { recursive: true });
  for (const [src, out] of [['lib/entry-kinds.ts', 'entry-kinds.mjs'], ['lib/story.ts', 'story.mjs'], ['export/migrate.ts', 'migrate.mjs']]) {
    const source = await read(new URL('../compat/src/' + src, import.meta.url), 'utf8');
    await writeFile(new URL(out, tmp), stripTypeScriptTypes(source).replace("'../lib/entry-kinds'", "'./entry-kinds.mjs'").replace("'../lib/story'", "'./story.mjs'"));
  }
  const { migrateExport: appImport } = await import(new URL('migrate.mjs', tmp).href);

  await go('#write/sermon');
  input('title', 'ZZPICK into the app');
  input('notes', 'ZZPICK notes');
  await pickFrom('[data-action="pick-passage"][data-target="mainScripture"]', 'john');
  const id = [...$('#picker-passage').options][1].value;
  choose('#picker-passage', id);
  click('#picker-use');
  const expected = $('#mainScripture').value;

  $('#entry-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  const saved = await waitFor(
    async () => (await db.all('entries')).find((e) => e.title === 'ZZPICK into the app'),
    'the saved entry',
  );

  // Through a file, the way a transfer really travels.
  const { makeJourney } = await import('../dist/core.js');
  const wire = JSON.parse(JSON.stringify(makeJourney([saved], [], true)));
  const intoApp = appImport(wire);

  const landed = intoApp.entries.find((e) => e.title === 'ZZPICK into the app');
  assert.ok(landed, 'the entry did not arrive in the app');
  assert.match(JSON.stringify(landed), new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    `the app did not receive ${expected}`);
});
