/**
 * My Journal on the companion: tabs, counts, search, sort, delete and undo.
 *
 * The same decisions the app made, because one journal is written in both and
 * a reader who learns one should not have to learn the other. What is tested
 * hardest here is what must NOT happen: nothing is deleted without a second
 * tap, an undo puts back the entry rather than a copy of it, and a count
 * describes the list on screen rather than the whole journal.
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
const all = (sel) => [...w.document.querySelectorAll(sel)];
const text = (sel) => $(sel)?.textContent ?? '';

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

const tab = (name) => all('[data-action="journal-tab"]').find((t) => t.dataset.tab === name);
async function chooseTab(name) {
  const el = tab(name);
  assert.ok(el, `no ${name} tab`);
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await waitFor(() => tab(name)?.getAttribute('aria-pressed') === 'true', `the ${name} tab`);
}
async function seed(rows) {
  const made = [];
  for (const row of rows) {
    const entry = {
      id: 'fictional-' + Math.random().toString(36).slice(2),
      kind: row.kind, title: row.title, date: row.date ?? '2026-10-11',
      place: '', speaker: '', sermonSeries: '', anchors: [], scriptureRefs: [],
      notes: row.notes ?? '', reflection: '', prayer: '', links: [], tags: [],
      forDescendants: false, visibility: 'private',
      createdAt: '2026-10-11T00:00:00.000Z', updatedAt: '2026-10-11T00:00:00.000Z',
    };
    await db.put('entries', entry);
    made.push(entry);
  }
  return made;
}
/**
 * Open My Journal in a known state.
 *
 * The tab and the search box are module state that outlives a test, so a file
 * whose tests each assume "All, nothing typed" has to say so rather than hope.
 */
async function openJournal() {
  await go('#journal');
  const box = w.document.getElementById('search');
  if (box && box.value) { input('search', ''); }
  // Selecting is module state too, and a test that left it on hides the
  // control the next one reaches for.
  if ($('[data-action="cancel-confirm"]')) {
    click('[data-action="cancel-confirm"]');
    await waitFor(() => !$('[data-action="cancel-confirm"]'), 'the confirm to close');
  }
  if ($('[data-action="stop-selecting"]')) {
    click('[data-action="stop-selecting"]');
    await waitFor(() => $('[data-action="journal-menu"]'), 'selecting to end');
  }
  if ($('[data-action="dismiss-undo"]')) {
    click('[data-action="dismiss-undo"]');
    await waitFor(() => !$('[data-action="dismiss-undo"]'), 'the undo offer to clear');
  }
  if (tab('all') && tab('all').getAttribute('aria-pressed') !== 'true') await chooseTab('all');
}

async function clearAll() {
  for (const e of await db.all('entries')) await db.remove('entries', e.id);
  for (const d of await db.all('drafts')) await db.remove('drafts', d.id);
}

/*
  Selecting starts behind the ⋯ menu.

  It was a row of its own under the filters; the owner’s rule of 2026-12-31
  moved it so that two entries fit on a phone without scrolling.
*/
async function startSelecting() {
  click('[data-action="journal-menu"]');
  await waitFor(() => $('[data-action="start-selecting"]'), 'the small menu');
  click('[data-action="start-selecting"]');
}

test('it is called My Journal, and says what it holds', async () => {
  await clearAll();
  await seed([{ kind: 'sermon', title: 'ZZJ One' }, { kind: 'prayer', title: 'ZZJ Two' }]);
  await openJournal();

  assert.match(text('h1'), /^My Journal$/);
  assert.equal(text('#search-status'), '2 saved entries in your journal.');
});

test('a tab per kind written, plus All and Drafts, each with its count', async () => {
  await clearAll();
  await seed([
    { kind: 'sermon', title: 'ZZJ S1' }, { kind: 'sermon', title: 'ZZJ S2' },
    { kind: 'reflection', title: 'ZZJ R1' },
  ]);
  await openJournal();

  const labels = all('[data-action="journal-tab"]').map((t) => t.textContent.trim());
  assert.deepEqual(labels, ['All (3)', 'Sermon Notes (2)', 'Reflections (1)', 'Drafts (0)']);
});

test('a kind the write menu no longer offers still gets a tab', async () => {
  // Filtering is not choosing: somebody with Bible readings must still be able
  // to ask for them.
  await clearAll();
  await seed([{ kind: 'reading', title: 'ZZJ An older reading' }]);
  await openJournal();
  assert.ok(tab('reading'), 'no Bible readings tab');
  assert.match(tab('reading').textContent, /Bible readings \(1\)/);
});

test('choosing a tab narrows the list and says which is chosen', async () => {
  await clearAll();
  await seed([{ kind: 'sermon', title: 'ZZJ Sermon' }, { kind: 'prayer', title: 'ZZJ Prayer' }]);
  await openJournal();

  await chooseTab('prayer');
  assert.ok(text('#journal-results').includes('ZZJ Prayer'));
  assert.ok(!text('#journal-results').includes('ZZJ Sermon'));
  assert.equal(tab('all').getAttribute('aria-pressed'), 'false');
});

test('search narrows inside the tab, and the count follows the list', async () => {
  await clearAll();
  await seed([
    { kind: 'sermon', title: 'ZZJ Prodigal', notes: 'He ran to meet him.' },
    { kind: 'sermon', title: 'ZZJ Shepherd', notes: 'He left the ninety-nine.' },
  ]);
  await openJournal();

  input('search', 'ninety-nine');
  assert.ok(text('#journal-results').includes('ZZJ Shepherd'));
  assert.ok(!text('#journal-results').includes('ZZJ Prodigal'));
  // The count describes what is on screen, not the whole journal.
  assert.equal(text('#search-status'), 'Showing 1 of 2 saved entries.');
  input('search', '');
});

test('sort changes the order without changing what is shown', async () => {
  await clearAll();
  await seed([
    { kind: 'sermon', title: 'ZZJ Alpha', date: '2024-01-01' },
    { kind: 'sermon', title: 'ZZJ Omega', date: '2026-01-01' },
  ]);
  await openJournal();

  // The card is one link now, titled by its own `strong`: the owner's rule of
  // 2026-12-31 put two entries on a phone's first screen, which a 250px card
  // with two buttons in it could not do.
  const titles = () =>
    all('#journal-results .entry-card strong').map((h) => h.textContent.trim());
  assert.deepEqual(titles(), ['ZZJ Omega', 'ZZJ Alpha']);

  const sort = w.document.getElementById('journal-sort');
  sort.value = 'oldest';
  sort.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.deepEqual(titles(), ['ZZJ Alpha', 'ZZJ Omega']);

  sort.value = 'newest';
  sort.dispatchEvent(new w.Event('change', { bubbles: true }));
});

test('nothing matching is not nothing written', async () => {
  await clearAll();
  await seed([{ kind: 'sermon', title: 'ZZJ Only' }]);
  await openJournal();
  input('search', 'zzznothingmatchesthis');

  assert.match(text('#journal-results'), /Nothing here matches/);
  assert.match(text('#journal-results'), /None of your 1 entry matches those words/);
  assert.ok(!text('#journal-results').includes('room for your first entry'));
  click('[data-action="show-everything"]');
  await waitFor(() => text('#journal-results').includes('ZZJ Only'), 'everything back');
});

test('deleting asks first, and keeps everything if the answer is no', async () => {
  await clearAll();
  const [one] = await seed([{ kind: 'sermon', title: 'ZZJ Keep me' }, { kind: 'prayer', title: 'ZZJ And me' }]);
  await openJournal();

  await startSelecting();
  await waitFor(() => $('[data-action="toggle-entry"]'), 'the checkboxes');
  click(`[data-action="toggle-entry"][data-id="${one.id}"]`);
  await waitFor(() => $('[data-action="ask-delete"]')?.textContent.includes('(1)'), 'the count');

  click('[data-action="ask-delete"]');
  await waitFor(() => $('[data-action="confirm-delete"]'), 'the confirm');
  click('[data-action="cancel-confirm"]');
  await waitFor(() => $('[data-action="ask-delete"]'), 'back to selecting');

  assert.equal((await db.all('entries')).length, 2);
});

test('deleting removes what was ticked, and an undo puts the entry back', async () => {
  await clearAll();
  const [one, two] = await seed([{ kind: 'sermon', title: 'ZZJ Goes' }, { kind: 'prayer', title: 'ZZJ Stays' }]);
  await openJournal();

  await startSelecting();
  await waitFor(() => $('[data-action="toggle-entry"]'), 'the checkboxes');
  click(`[data-action="toggle-entry"][data-id="${one.id}"]`);
  await waitFor(() => $('[data-action="ask-delete"]')?.textContent.includes('(1)'), 'the count');
  click('[data-action="ask-delete"]');
  await waitFor(() => $('[data-action="confirm-delete"]'), 'the confirm');
  click('[data-action="confirm-delete"]');

  await waitFor(async () => (await db.all('entries')).length === 1, 'the delete');
  assert.equal((await db.all('entries'))[0].id, two.id);
  await waitFor(() => text('#main').includes('1 entry deleted.'), 'the undo offer');
  assert.match(text('#main'), /until you reload or close this page/);

  click('[data-action="undo-delete"]');
  await waitFor(async () => (await db.all('entries')).length === 2, 'the undo');

  // The entry, not a copy of it: same id, same timestamps, same everything.
  const back = (await db.all('entries')).find((e) => e.id === one.id);
  assert.deepEqual(back, one);
  // Offered once — a button still on screen would offer work already undone.
  await waitFor(() => !$('[data-action="undo-delete"]'), 'the offer to go');
});

test('the undo can be dismissed, and then the entry stays gone', async () => {
  await clearAll();
  const [one] = await seed([{ kind: 'sermon', title: 'ZZJ Gone for good' }]);
  await openJournal();

  await startSelecting();
  await waitFor(() => $('[data-action="toggle-entry"]'), 'the checkboxes');
  click(`[data-action="toggle-entry"][data-id="${one.id}"]`);
  await waitFor(() => $('[data-action="ask-delete"]')?.textContent.includes('(1)'), 'the count');
  click('[data-action="ask-delete"]');
  await waitFor(() => $('[data-action="confirm-delete"]'), 'the confirm');
  click('[data-action="confirm-delete"]');
  await waitFor(() => $('[data-action="dismiss-undo"]'), 'the undo offer');

  click('[data-action="dismiss-undo"]');
  await waitFor(() => !$('[data-action="undo-delete"]'), 'the offer to go');
  assert.equal((await db.all('entries')).length, 0);
});

test('every New entry button opens the choice, not a sermon', async () => {
  await clearAll();
  await openJournal();
  for (const link of all('a.btn.primary')) {
    if (!/New entry/.test(link.textContent)) continue;
    assert.equal(link.getAttribute('href'), '#write', 'a New entry button still points at a kind');
  }

  await go('#write');
  assert.match(text('h1'), /^Write$/);
  const choices = all('.start-card').map((c) => c.getAttribute('href'));
  assert.deepEqual(choices, ['#write/sermon', '#write/reflection', '#write/prayer']);
  // And the editor is not open: this is a choice, not a blank sermon.
  assert.equal($('#entry-form'), null, '#write opened an editor instead of the choice');
});
