/**
 * A picked passage keeps its name, and its filing.
 *
 * Picking "The Seventh Day — Genesis 2:1-3" kept only "Genesis 2:1-3". The
 * heading vanished at the moment of choosing, and the entry was not filed
 * under the passage at all: no "Filed under" line, and it never appeared on
 * that passage's own page. "Write about this passage" and the picker produced
 * different entries from the same choice.
 *
 * The heading is NOT stored. It belongs to the Scripture divisions, which ship
 * with the site, so it is looked up from the entry's anchor every time it is
 * shown. The saved entry and the export are byte-for-byte what they were.
 *
 * The rule that needs the most care is the opposite one: a filing follows its
 * reference. Type something else over it and the old heading must go with it.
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
const { PRIVATE_BY_DEFAULT, buildSharedEntry, renderSharedText } = await import('../dist/share.js');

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
const click = (sel) => { const el = $(sel); assert.ok(el, 'missing ' + sel); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
const input = (id, v) => { const el = w.document.getElementById(id); assert.ok(el, 'missing ' + id); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const choose = (sel, v) => { const el = $(sel); assert.ok(el, 'missing ' + sel); el.value = v; el.dispatchEvent(new w.Event('change', { bubbles: true })); };

/** Pick the first passage of Genesis that actually carries a heading. */
async function pickTitledGenesisPassage() {
  const sections = await S.loadSections();
  const segments = sections.segmentsForBook('genesis');
  const titled = segments.find((seg) => {
    const reference = S.refToString(S.segmentRef(seg, 'genesis'));
    const t = S.segmentTitle(seg);
    return t && t !== reference;
  });
  assert.ok(titled, 'no titled passage in Genesis');

  (await openAboutPassage(), click('[data-action="pick-passage"][data-target="mainScripture"]'));
  await waitFor(() => $('#picker-book'), 'the picker');
  choose('#picker-book', 'genesis');
  await waitFor(() => $('#picker-passage')?.options.length > 1, 'Genesis passages');
  choose('#picker-passage', titled.id);
  click('#picker-use');

  const reference = S.refToString(S.segmentRef(titled, 'genesis'));
  return { segment: titled, reference, heading: `${S.segmentTitle(titled)} — ${reference}` };
}


/*
  Open the "Add passage" picker, where Main Scripture lives.

  The owner's rule of 2026-12-31 put it behind a button so the writing box is
  on the first screen. What is inside it did not change.
*/
async function openAboutPassage(){
 if($('#mainScripture'))return;
 if(!$('[data-action="about-passage"]'))return;
 click('[data-action="about-passage"]');
 await waitFor(()=>$('#mainScripture'),'the passage picker');
}

test('the box holds the reference; the heading shows under it', async () => {
  await go('#write/sermon');
  const { reference, heading } = await pickTitledGenesisPassage();

  await openAboutPassage();

  assert.equal($('#mainScripture').value, reference, 'the box should hold only the reference');
  assert.match($('#main').textContent, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('a picked passage is filed exactly like "Write about this passage"', async () => {
  await go('#write/sermon');
  const { segment } = await pickTitledGenesisPassage();
  const picked = $('.chip.passage-heading')?.textContent;
  assert.ok(picked, 'no "Filed under" line after picking');

  // The same passage, reached the other way.
  await go(`#write/passage/genesis/${encodeURIComponent(segment.id)}`);
  const viaRoute = $('.chip.passage-heading')?.textContent;
  assert.equal(picked, viaRoute, 'the two routes file the entry differently');
});

test('clearing the box clears the filing too', async () => {
  await go('#write/sermon');
  await pickTitledGenesisPassage();
  input('title', 'ZZTITLE clearing');
  await openAboutPassage();
  input('mainScripture', '');

  /*
    Wait for the draft that reflects the EDIT, not merely one with this title.

    Every keystroke queues a save, so "a draft with this title" can be the one
    written before the reference box was touched. Under load that is the one
    found, and the assertion then describes a draft that was never going to
    say anything else.
  */
  const draft = await waitFor(
    async () =>
      (await db.all('drafts')).find(
        (d) =>
          d.form?.title === 'ZZTITLE clearing' &&
          (d.form.scriptureRefs ?? []).join('') === '',
      ),
    'the draft with the reference cleared',
  );
  const anchors = (draft.form.anchors || []).filter((a) => a?.kind === 'scripture');
  assert.deepEqual(anchors, [], 'the filing survived an emptied reference');
});

test('typing over it drops the old filing', async () => {
  await go('#write/sermon');
  await pickTitledGenesisPassage();
  input('title', 'ZZTITLE retyped');
  await openAboutPassage();
  input('mainScripture', 'Romans 8:28-30');

  const draft = await waitFor(
    async () =>
      (await db.all('drafts')).find(
        (d) =>
          d.form?.title === 'ZZTITLE retyped' &&
          JSON.stringify(d.form.scriptureRefs ?? []).includes('Romans 8:28-30'),
      ),
    'the draft with the new reference',
  );
  const anchors = (draft.form.anchors || []).filter((a) => a?.kind === 'scripture');
  assert.deepEqual(anchors, [], 'the old passage stayed filed under a different reference');
});

test('the heading survives save and reopen, and reaches a readable copy', async () => {
  await go('#write/sermon');
  const { heading, reference } = await pickTitledGenesisPassage();
  input('title', 'ZZTITLE round trip');
  input('notes', 'ZZTITLE notes');

  $('#entry-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  const saved = await waitFor(
    async () => (await db.all('entries')).find((e) => e.title === 'ZZTITLE round trip'),
    'the saved entry',
  );

  // Reopened for editing.
  await go(`#write/edit/${saved.id}`);
  await openAboutPassage();
  assert.equal($('#mainScripture').value, reference);
  assert.match($('#main').textContent, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  // The entry's own page.
  await go(`#entry/${saved.id}`);
  assert.match($('#main').textContent, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  // A readable copy.
  const sections = await S.loadSections();
  const anchor = (saved.anchors || []).find((a) => a?.kind === 'scripture');
  assert.ok(anchor, 'the saved entry carries no passage anchor');
  const copy = renderSharedText(buildSharedEntry(saved, PRIVATE_BY_DEFAULT, { heading }));
  assert.ok(copy.includes(heading), 'the shared page lost the passage heading');

  // And nothing about the saved shape changed: the heading is nowhere in it.
  assert.ok(!JSON.stringify(saved).includes(' — '), 'the heading was stored on the entry');
});

test('the entry appears on that passage’s own page', async () => {
  await go('#write/sermon');
  const { segment } = await pickTitledGenesisPassage();
  input('title', 'ZZTITLE on the passage page');
  input('notes', 'ZZTITLE notes for the passage page');
  $('#entry-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(
    async () => (await db.all('entries')).find((e) => e.title === 'ZZTITLE on the passage page'),
    'the saved entry',
  );

  await go(`#bible/genesis/${encodeURIComponent(segment.id)}`);
  assert.match($('#main').textContent, /ZZTITLE on the passage page/);
});
