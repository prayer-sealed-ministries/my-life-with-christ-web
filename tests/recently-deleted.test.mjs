/**
 * Recently deleted, on the website.
 *
 * What is held here is what must not happen: an entry destroyed when somebody
 * was promised thirty days, a deleted entry shown to anybody as live, words
 * typed after a deletion lost with it, or a file the app then refuses.
 *
 * Every string is fictional.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { indexedDB } from 'fake-indexeddb';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { newEntry, entryDraft, clone, protect, unprotect } from '../dist/core.js';
import { daysLeftBeforeSweep, isDeleted, sortIncoming, sweptByNow, visibleDrafts, withRecentlyDeleted } from '../dist/deleted.js';
import { importEnvelopeMetadata } from '../dist/envelope-metadata.js';
import { prepareJournalExport } from '../dist/transfer.js';
import * as db from '../dist/storage.js';

globalThis.indexedDB = indexedDB;

const tmp = new URL('../.test-tmp/recently-deleted/', import.meta.url);
await mkdir(tmp, { recursive: true });
for (const [src, out] of [['lib/entry-kinds.ts', 'entry-kinds.mjs'], ['lib/story.ts', 'story.mjs'], ['export/migrate.ts', 'migrate.mjs']]) {
  const source = await readFile(new URL('../compat/src/' + src, import.meta.url), 'utf8');
  await writeFile(new URL(out, tmp), stripTypeScriptTypes(source).replace("'../lib/entry-kinds'", "'./entry-kinds.mjs'").replace("'../lib/story'", "'./story.mjs'"));
}
const { migrateExport: appImport } = await import(new URL('migrate.mjs', tmp).href);

const NOW = new Date('2026-12-31T12:00:00.000Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const entry = (id, extra = {}) => ({ ...newEntry('reflection'), id, title: `ZZ ${id}`, notes: `Words of ${id}`, createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z', ...extra });
const draftOf = (e, id, updatedAt, notes) => ({ ...entryDraft({ ...e, notes }), id, entryId: e.id, updatedAt });
const ids = (rows) => rows.map((r) => r.id).sort();
const stored = async (id) => (await db.all('entries')).find((e) => e.id === id);
const file = (es, extra = {}) => ({ format: 'journey-export', version: 1, exportedAt: '2026-12-30T09:00:00.000Z', entries: es, ...extra });

beforeEach(async () => {
  const open = await db.openDB();
  await new Promise((resolve, reject) => {
    const t = open.transaction(['entries', 'drafts', 'settings'], 'readwrite');
    for (const name of ['entries', 'drafts', 'settings']) t.objectStore(name).clear();
    t.oncomplete = resolve; t.onabort = () => reject(t.error);
  });
});

test('days left are rounded up, and an unreadable date is never an expired one', () => {
  const left = (deletedAt) => daysLeftBeforeSweep({ deletedAt }, NOW);
  assert.deepEqual([left(daysAgo(0)), left(daysAgo(29.5)), left(daysAgo(30)), left(daysAgo(400)), left('not a date')], [30, 1, 0, 0, 30]);
  const rows = [entry('live'), entry('fresh', { deletedAt: daysAgo(29.5) }), entry('due', { deletedAt: daysAgo(30) }), entry('odd', { deletedAt: 'not a date' })];
  assert.deepEqual(ids(sweptByNow(rows, NOW)), ['due']);
});

test('deleting and undoing change one field on the row as it is stored now', async () => {
  await db.put('entries', entry('a'));
  await db.setDeletedAt(['a', 'never-existed'], daysAgo(0));
  assert.ok(isDeleted(await stored('a')));
  // Another tab saves newer words before Undo is pressed here.
  await db.put('entries', { ...(await stored('a')), notes: 'Newer words' });
  assert.deepEqual(await db.setDeletedAt(['a', 'never-existed'], null), ['a']);
  assert.deepEqual(await stored('a'), entry('a', { notes: 'Newer words', createdAt: '2026-03-01T10:00:00.000Z' }));
  assert.equal(await stored('never-existed'), undefined);
});

test('a saved entry is a live one', async () => {
  const deleted = entry('a', { deletedAt: daysAgo(1) });
  await db.put('entries', deleted);
  await db.saveEntry({ ...deleted, notes: 'Saved again' }, undefined, deleted);
  assert.equal(isDeleted(await stored('a')), false);
});

test('the sweep takes only what is due, and looks again before it does', async () => {
  for (const e of [entry('live'), entry('fresh', { deletedAt: daysAgo(3) }), entry('due', { deletedAt: daysAgo(31) })]) await db.put('entries', e);
  assert.equal(await db.sweepRecentlyDeleted(NOW), 1);
  assert.deepEqual(ids(await db.all('entries')), ['fresh', 'live']);
  assert.equal(await db.destroyDeleted('live'), false, 'a live entry was destroyed');
  // Put back and deleted again since the list was read: its month starts over.
  assert.equal(await db.destroyDeleted('fresh', (row) => sweptByNow([row], NOW).length === 1), false);
  assert.deepEqual(ids(await db.all('entries')), ['fresh', 'live']);
});

test('words written after the deletion outlive the entry; unsaved changes from before go with it', async () => {
  const gone = entry('gone', { deletedAt: daysAgo(31) });
  await db.put('entries', gone);
  await db.put('drafts', draftOf(gone, 'before', daysAgo(32), 'Before'));
  await db.put('drafts', draftOf(gone, 'after', daysAgo(2), 'After'));
  await db.put('drafts', draftOf(entry('other'), 'unrelated', daysAgo(40), 'Unrelated'));
  assert.deepEqual(ids(visibleDrafts(await db.all('drafts'), await db.all('entries'))), ['after', 'unrelated']);

  await db.sweepRecentlyDeleted(NOW);
  const left = await db.all('drafts');
  assert.deepEqual(ids(left), ['after', 'unrelated']);
  assert.equal('entryId' in left.find((d) => d.id === 'after'), false);
  assert.equal(left.find((d) => d.id === 'after').form.notes, 'After');
});

test('an ordinary export holds no deleted word, and a full one is not called partial', () => {
  const out = prepareJournalExport([entry('live')], [], { totalEntries: 1, totalDrafts: 0 });
  assert.equal('recentlyDeleted' in out, false);
  assert.equal('filter' in out, false);
});

test('included, they travel in a list of their own, through both readers, still deleted', async () => {
  const gone = entry('gone', { deletedAt: daysAgo(3) });
  const base = prepareJournalExport([entry('live')], [], { carried: ['gone'] });
  const out = withRecentlyDeleted(base, [gone], [draftOf(gone, 'before', daysAgo(4), 'Before')]);
  assert.deepEqual(ids(out.entries), ['live']);
  assert.deepEqual(out.recentlyDeleted, [gone]);
  assert.deepEqual(importEnvelopeMetadata(out), [], 'kept as metadata it would be republished in every later export');

  const app = appImport(JSON.parse(JSON.stringify(out)));
  assert.deepEqual(ids(app.entries), ['live'], 'the app would show a deleted entry as live');
  assert.deepEqual(app.recentlyDeleted, [gone]);

  const opened = await unprotect(await protect(out, 'fictional password'), 'fictional password');
  const receipt = await db.importJourney(opened);
  assert.deepEqual([receipt.entriesAdded, receipt.recentlyDeletedAdded, receipt.draftsAdded], [1, 1, 1]);
  assert.deepEqual(await stored('gone'), gone);
});

test('no export names an entry it does not hold, so the app can always open it', () => {
  const gone = entry('gone', { deletedAt: daysAgo(3) });
  const late = draftOf(gone, 'after', daysAgo(1), 'After');
  for (const [what, out] of [
    ['deleted entry left out', prepareJournalExport([entry('live')], [late])],
    ['draft chosen without its entry', prepareJournalExport([entry('live')], [late], { totalEntries: 2 })],
  ]) {
    const app = appImport(JSON.parse(JSON.stringify(out)));
    assert.equal(app.drafts.length, 1, what);
    assert.equal(app.drafts[0].form.notes, 'After', what);
    assert.equal('entryId' in out.drafts[0], false, what);
  }
  assert.equal(withRecentlyDeleted(prepareJournalExport([entry('live')], [late], { carried: ['gone'] }), [gone]).drafts[0].entryId, 'gone');
});

test('importing: a file can bring a deleted entry back, and can never take a live one away', async () => {
  const at = daysAgo(3);
  await db.put('entries', entry('returns', { deletedAt: at }));
  await db.put('entries', entry('stays'));
  await db.put('entries', entry('differs', { deletedAt: at, notes: 'My words' }));
  const receipt = await db.importJourney(file(
    [entry('returns'), entry('differs', { notes: 'Their words' })],
    { recentlyDeleted: [entry('stays', { deletedAt: at }), entry('undated')] },
  ));
  const rows = await db.all('entries');
  assert.equal(isDeleted(await stored('returns')), false);
  assert.equal(isDeleted(await stored('stays')), false, 'a file deleted a live entry');
  assert.equal((await stored('differs')).notes, 'My words');
  assert.deepEqual(rows.filter((e) => e._unmigrated?.companionOriginalId === 'differs').map((e) => [e.notes, isDeleted(e)]), [['Their words', false]]);
  assert.equal((await stored('undated')).deletedAt, '2026-12-30T09:00:00.000Z', 'listed as deleted, so it must not arrive live');
  assert.deepEqual([receipt.entriesReturned, receipt.recentlyDeletedAdded, receipt.entryCopies], [1, 1, 1]);
});

test('opening the same file again adds nothing, even when the copy it made was deleted', async () => {
  await db.put('entries', entry('a', { notes: 'Mine' }));
  const theirs = file([entry('a', { notes: 'Theirs' })]);
  await db.importJourney(theirs);
  const copy = (await db.all('entries')).find((e) => e.id !== 'a');
  await db.setDeletedAt([copy.id], daysAgo(1));
  const again = await db.importJourney(theirs);
  assert.equal((await db.all('entries')).length, 2, 'another copy was made');
  assert.equal(again.entriesReturned, 1);
  assert.equal(isDeleted(await stored(copy.id)), false);
});

test('a malformed deleted list is refused whole', async () => {
  for (const bad of [{ recentlyDeleted: {} }, { recentlyDeleted: [{ id: 'x' }] }, { recentlyDeleted: [entry('a')] }]) {
    await assert.rejects(db.importJourney(file([entry('a')], clone(bad))));
  }
  assert.equal((await db.all('entries')).length, 0);
  assert.deepEqual(ids(sortIncoming(file([entry('a', { deletedAt: daysAgo(1) })])).live), [], 'the entry\u2019s own field was ignored');
});
