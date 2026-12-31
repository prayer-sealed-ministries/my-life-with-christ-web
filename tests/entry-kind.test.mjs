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
function click(selector) {
  const el = $(selector);
  assert.ok(el, 'missing ' + selector);
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
}
const text = (selector) => $(selector)?.textContent ?? '';
function setKind(value) {
  const kind = $('#kind');
  assert.ok(kind, 'no kind control');
  kind.value = value;
  kind.dispatchEvent(new w.Event('change', { bubbles: true }));
}


/* The topic list waits behind "Add topic" since 2026-12-31. */
async function openAboutTopic(){
 if($('#topic-choice'))return;
 if(!$('[data-action="about-topic"]'))return;
 click('[data-action="about-topic"]');
 await waitFor(()=>$('#topic-choice'),'the topic list');
}

test('writing about a passage starts as a Reflection', async () => {
  // It used to start a Bible reading. That kind is no longer one a reader can
  // choose, and starting a new entry as a kind the chooser does not offer is
  // the contradiction this change exists to remove — a passage entry is a
  // reflection on a passage.
  await go('#write/passage/ruth/ruth-1-1-5');
  assert.equal($('#kind').value, 'reflection');
  // And the passage it was started from is on the entry.
  // The passage shows as a tag beside "Add passage" now — the owner's rule of
  // 2026-12-31 — rather than as a sentence under a field that is always open.
  assert.match($('#main').textContent, /Ruth 1:1-5/);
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

  // The link waits behind "Add more" on a prayer, with everything else that
  // is not the one box and a few facts. It is not taken away.
  assert.equal($('#link'), null, 'a prayer leads with the link field');
  assert.ok($('[data-action="write-expand"]'), 'a prayer offers no way to add more');

  click('[data-action="write-expand"]');
  await waitFor(() => $('#link'), 'the link after Add more');
  assert.ok($('#speaker'), 'Add more did not bring back the speaker');
  // One button, not a field-by-field reveal.
  assert.equal($('[data-action="write-expand"]').textContent.trim(), 'Fewer fields');
});

test('the Main Scripture hint does not point at a hidden field', async () => {
  /*
   * It said "Other passages go under Reference notes, below your notes" on
   * every kind. On a prayer and a reflection, Reference notes is behind "Add
   * more" and the notes box is not on the sheet at all — so the sentence sent
   * a reader looking for two things that were not there.
   *
   * The hint follows the sheet now: it names Reference notes when Reference
   * notes is on screen, and "Add more" when it is not.
   */
  const hintFor = (id) => {
    const field = w.document.querySelector(`#${id}`)?.closest('.field');
    return field?.querySelector('.small-note, .hint, p')?.textContent ?? '';
  };

  /*
    Main Scripture lives inside the "Add passage" picker since 2026-12-31, so
    the hint under it can no longer point at Reference notes or at "Add more":
    by the time a reader can read it they have already asked for the picker.
    It says what the field takes, and the picker's own button is underneath.
  */
  await go('#write/prayer');
  assert.equal(w.document.querySelector('#mainScripture'), null, 'the field is on the sheet');
  click('[data-action="about-passage"]');
  await waitFor(() => $('#mainScripture'), 'the passage picker');
  const hint = hintFor('mainScripture');
  assert.match(hint, /By reference/, 'the hint does not say what the field takes');
  assert.doesNotMatch(hint, /Reference notes/, 'the hint names a hidden field');
  assert.ok($('[data-action="pick-passage"]'), 'the picker lost its browse button');
});

test('a prayer leads with the prayer box, and the cursor is in it', async () => {
  await go('#write/prayer');
  const boxes = [...w.document.querySelectorAll('#entry-form textarea')].map((t) => t.id);
  // One box, and it is the one they came for.
  assert.deepEqual(boxes, ['prayer']);
  assert.equal(w.document.activeElement?.id, 'prayer', 'the cursor is not in the prayer box');

  // And the fields a prayer does keep.
  for (const id of ['kind', 'date', 'title', 'forDescendants'])
    assert.ok(w.document.getElementById(id), 'a prayer lost ' + id);
  assert.ok($('#topic-chips'), 'a prayer has no topics');
  assert.match($('label[for="prayer"]')?.textContent || '', /My prayer/);
  // Helper text that fits the kind.
  assert.ok(!text('#entry-form').includes('What was taught'), 'a prayer is asked what was taught');
});

test('a reflection leads with the reflection box', async () => {
  await go('#write/reflection');
  const boxes = [...w.document.querySelectorAll('#entry-form textarea')].map((t) => t.id);
  assert.deepEqual(boxes, ['reflection']);
  assert.equal(w.document.activeElement?.id, 'reflection');
});

test('sermon notes keep every field', async () => {
  await go('#write/sermon');
  for (const id of ['speaker', 'sermonSeries', 'link', 'tags', 'notes', 'reflection', 'prayer'])
    assert.ok(w.document.getElementById(id), 'a sermon lost ' + id);
  assert.equal($('[data-action="write-expand"]'), null, 'a sermon was given an Add more button');
  assert.ok($('#topic-chips'), 'a sermon has no topics');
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
  // The passage shows as a tag in the "What this entry is about" row since
  // 2026-12-31, rather than as a "Filed under" sentence under a field.
  const chips = () => [...w.document.querySelectorAll('#topic-chips .chip')].map((c) => c.textContent.trim());
  const before = chips();
  assert.ok(before.length, 'the passage was not filed under anything to begin with');

  setKind('prayer');
  assert.equal($('#kind').value, 'prayer');
  assert.deepEqual(chips(), before, 'the passage was lost');
});

test('changing the kind keeps the topic the entry was started from', async () => {
  await go('#write/topic/faith');
  const chips = () => [...w.document.querySelectorAll('#topic-chips [data-action="remove-topic"]')].map((b) => b.dataset.id);
  const before = chips();
  assert.ok(before.length > 0, 'no topic chip to begin with');

  // An OFFERED kind. This used to pick 'letter', which is no longer on the
  // menu — the claim here is that a kind change keeps the topic, not that any
  // particular kind is choosable.
  setKind('prayer');
  assert.equal($('#kind').value, 'prayer');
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

test('tags and reference notes are not wiped by a sheet that does not carry them', async () => {
  /*
    The same staged situation as the test below, for the two fields that had no
    guard at all.

    It has to be staged for the same reason: a field holding words always
    shows, so the UI never reaches this path. `tags` read its value unguarded,
    so the first sheet that did not carry the box wrote an empty list over
    somebody's tags; the reference rows were rebuilt from the DOM on every
    collect, so a sheet without that section replaced every reference note with
    nothing. Neither could happen while every field was on every kind, and both
    were one condition away from happening — which is now.
  */
  await go('#write/sermon');
  input('title', 'ZZHIDDEN keeps what it holds');
  input('tags', 'grace, patience');

  click('[data-action="add-reference"]');
  const row = await waitFor(() => $('[data-reference-row]'), 'a reference row');
  row.querySelector('input').value = 'Romans 8:28';
  row.querySelector('input').dispatchEvent(new w.Event('input', { bubbles: true }));

  // Taken out of the form the way a condition would take them out.
  $('#tags').closest('.field').remove();
  $('#reference-list').closest('section').remove();
  assert.equal($('#tags'), null, 'the tags field was not actually removed');
  assert.equal($('[data-reference-row]'), null, 'the reference rows were not actually removed');

  // Any input collects the form, which is where the erasure happened.
  input('title', 'ZZHIDDEN keeps what it holds, still');

  const draft = await waitFor(
    async () => (await (await import('../dist/storage.js')).all('drafts'))
      .find((d) => d.form?.title === 'ZZHIDDEN keeps what it holds, still'),
    'the draft',
  );
  // The draft stores the typed string, which is what the box carried.
  assert.match(draft.form.tagsText ?? '', /grace/, 'a sheet without the box wiped the tags');
  assert.match(draft.form.tagsText ?? '', /patience/);
  assert.ok(
    JSON.stringify(draft.form).includes('Romans 8:28'),
    'a sheet without the section wiped the reference note',
  );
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

/*
 * Three kinds on the menu, and nothing lost by shortening it.
 *
 * The same decision the app made, and the two editions must agree because one
 * journal is written in both. Bible reading and Letter are retired as CHOICES
 * only: a journal that round-trips still comes back as what it was, and an
 * entry that IS one keeps saying so — including in this very chooser, because
 * a <select> whose value matches no option shows the FIRST one, which would
 * put "Sermon" on the screen above somebody's Bible reading.
 */
test('the chooser offers a sermon, a prayer and a reflection — and nothing else', async () => {
  await go('#write/sermon');
  const offered = [...$('#kind').options].map((o) => o.value);
  assert.ok(offered.length >= 3, 'the chooser rendered nothing');
  assert.deepEqual(offered, ['sermon', 'prayer', 'reflection']);
});

test('an entry that is already a Bible reading still says so', async () => {
  // The old route still opens, which is half the promise: a bookmarked link
  // to #write/reading is one somebody may still have.
  await go('#write/reading');
  assert.equal($('#kind').value, 'reading', 'the kind fell back to the first option');
  const offered = [...$('#kind').options].map((o) => o.value);
  assert.ok(offered.includes('reading'), 'a reading cannot say what it is');
  assert.deepEqual(offered, ['sermon', 'reading', 'prayer', 'reflection'],
    'the retired kind was appended rather than kept in canonical order');
});

test('a retired kind is still a real kind, so an archive round-trips', async () => {
  const { KINDS, kindChoices } = await import('../dist/core.js');
  for (const kind of ['reading', 'letter']) {
    assert.ok(Object.hasOwn(KINDS, kind), `${kind} stopped existing`);
    assert.ok(kindChoices(kind).includes(kind), `${kind} is unreachable for an entry that is one`);
  }
  assert.deepEqual(kindChoices(), ['sermon', 'prayer', 'reflection']);
  assert.deepEqual(kindChoices('prayer'), ['sermon', 'prayer', 'reflection']);
});

test('My Journal still offers a tab for a kind the write menu no longer does', async () => {
  // Filtering is not choosing. Somebody with Bible readings must still be able
  // to ask for them, and a fixed list of the three offered kinds would hide a
  // whole kind of writing behind "All".
  await go('#journal');
  const tabs = [...w.document.querySelectorAll('[data-action="journal-tab"]')];
  assert.ok(tabs.length >= 2, 'the journal rendered no tabs');
  const names = tabs.map((t) => t.dataset.tab);
  assert.ok(names.includes('all'), 'no All tab');
  assert.ok(names.includes('drafts'), 'no Drafts tab');
  // Every tab says how many it holds, so the count is not something a reader
  // has to work out by scrolling.
  for (const tab of tabs) assert.match(tab.textContent, /\(\d+\)$/, tab.dataset.tab);
});
