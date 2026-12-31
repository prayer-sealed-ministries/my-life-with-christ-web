/**
 * Continue this story, on the website: what a file, a save and a draft may do
 * to a link. The rules are the app's.
 *
 * What is held here is that a link survives the journey, that nothing is
 * duplicated by one, that no circle is ever stored, and that no entry is lost
 * or refused because of a link.
 *
 * Every string is fictional.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { indexedDB } from 'fake-indexeddb';
import { newEntry, entryDraft, draftEntry, clone, makeJourney } from '../dist/core.js';
import { CHOICES, buildSharedEntry, renderSharedText } from '../dist/share.js';
import { REFUSED_LINK, followUps, storyLink } from '../dist/story.js';
import * as db from '../dist/storage.js';

globalThis.indexedDB = indexedDB;

const entry = (id, extra = {}) => ({ ...newEntry('reflection'), id, title: `ZZ ${id}`, notes: `Words of ${id}`, date: '2026-03-01', createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z', ...extra });
const file = (entries, extra = {}) => ({ format: 'journey-export', version: 1, exportedAt: '2026-12-30T09:00:00.000Z', entries: clone(entries), ...clone(extra) });
const row = async (id) => (await db.all('entries')).find((e) => e.id === id);
const count = async () => [(await db.all('entries')).length, (await db.all('drafts')).length];
/** The same file twice more: nothing may be added, whatever the first reading did. */
async function readsAsNothingNew(journey) {
  const before = [await db.all('entries'), await db.all('drafts')];
  for (let i = 0; i < 2; i++) await db.importJourney(journey);
  assert.deepEqual([await db.all('entries'), await db.all('drafts')], before);
}

beforeEach(async () => {
  const open = await db.openDB();
  await new Promise((resolve, reject) => {
    const t = open.transaction(['entries', 'drafts', 'settings'], 'readwrite');
    for (const name of ['entries', 'drafts', 'settings']) t.objectStore(name).clear();
    t.oncomplete = resolve; t.onabort = () => reject(t.error);
  });
});

test('links travel in a file, and one entry may have several follow-ups', async () => {
  const story = [entry('a'), entry('b', { continues: 'a' }), entry('c', { continues: 'a', date: '2026-04-01' }), entry('d', { continues: 'b', kind: 'prayer' })];
  const journey = makeJourney(story);
  await db.importJourney(journey);
  assert.deepEqual((await db.all('entries')).map((e) => [e.id, e.continues]), [['a', undefined], ['b', 'a'], ['c', 'a'], ['d', 'b']]);
  assert.deepEqual(followUps(await db.all('entries'), 'a').map((e) => e.id), ['c', 'b']);
  await readsAsNothingNew(journey);
});

test('a link follows an earlier entry that is given a new id, and so does an unfinished one', async () => {
  await db.put('entries', entry('a', { notes: 'My own words here' }));
  const later = entry('b', { continues: 'a' });
  const unfinished = { ...entryDraft(entry('unsaved', { continues: 'a' })), id: 'draft-1' };
  const journey = file([entry('a'), later], { drafts: [unfinished] });
  const receipt = await db.importJourney(journey);
  assert.equal(receipt.entryCopies, 1);
  const copy = (await db.all('entries')).find((e) => e._unmigrated?.companionOriginalId === 'a');
  assert.match(copy.id, /^a~conflict-/);
  assert.equal((await row('b')).continues, copy.id);
  assert.equal((await row('a')).notes, 'My own words here');
  const [draft] = await db.all('drafts');
  assert.equal(draft.form.continues, copy.id);
  assert.equal(draftEntry(draft).continues, copy.id);
  await readsAsNothingNew(journey);
  // A later file names the same version. Its follow-up joins the copy already here.
  await db.importJourney(file([entry('a'), later, entry('c', { continues: 'a' })]));
  assert.equal((await row('c')).continues, copy.id);
  assert.deepEqual(await count(), [4, 1]);
});

test('a follow-up that needs a new id itself keeps its link', async () => {
  await db.importJourney(file([entry('a'), entry('b', { continues: 'a', notes: 'Mine' })]));
  const journey = file([entry('a'), entry('b', { continues: 'a', notes: 'Theirs' })]);
  await db.importJourney(journey);
  assert.deepEqual((await db.all('entries')).filter((e) => e.id !== 'a').map((e) => [e.notes, e.continues]), [['Mine', 'a'], ['Theirs', 'a']]);
  await readsAsNothingNew(journey);
});

test('when copies are not wanted, a follow-up keeps to the entry already here', async () => {
  await db.put('entries', entry('a', { notes: 'Mine' }));
  await db.importJourney(file([entry('a'), entry('b', { continues: 'a' })]), false);
  assert.equal((await row('b')).continues, 'a');
  assert.deepEqual(await count(), [2, 0]);
});

test('a circle in a file keeps every entry and loses one link', async () => {
  const journey = file([entry('a', { continues: 'c' }), entry('b', { continues: 'a' }), entry('c', { continues: 'b' }), entry('self', { continues: 'self' })]);
  const receipt = await db.importJourney(journey);
  assert.equal(receipt.linksRefused, 2);
  assert.deepEqual((await db.all('entries')).map((e) => [e.id, storyLink(e), e._unmigrated?.[REFUSED_LINK]]),
    [['a', 'c', undefined], ['b', 'a', undefined], ['c', undefined, 'b'], ['self', undefined, 'self']]);
  await readsAsNothingNew(journey);
});

test('a circle that closes only once the file is joined to this journal is caught', async () => {
  await db.put('entries', entry('a', { continues: 'b' }));
  const journey = file([entry('b', { continues: 'a' })]);
  const receipt = await db.importJourney(journey);
  assert.equal(receipt.linksRefused, 1);
  assert.equal((await row('a')).continues, 'b');
  assert.equal(storyLink(await row('b')), undefined);
  assert.equal((await row('b')).notes, 'Words of b');
  await readsAsNothingNew(journey);
});

test('a link an older app put aside is back where it is used, and is not a difference', async () => {
  const mine = entry('b', { continues: 'a' });
  const { continues, ...rest } = mine;
  const viaOldApp = { ...rest, _unmigrated: { continues } };
  const draft = { ...entryDraft(entry('unsaved', { continues: 'a' })), id: 'draft-1' };
  const { continues: _form, ...form } = draft.form;
  const draftViaOldApp = { ...draft, form, _unmigrated: { ...draft._unmigrated, form: { continues: 'a' } } };
  await db.importJourney(file([entry('a'), viaOldApp], { drafts: [draftViaOldApp] }));
  assert.deepEqual(await row('b'), mine);
  assert.deepEqual(await db.all('drafts'), [draft]);
  await readsAsNothingNew(file([entry('a'), viaOldApp], { drafts: [draftViaOldApp] }));
  await readsAsNothingNew(file([entry('a'), mine], { drafts: [draft] }));
});

test('a link that is not text refuses nothing', async () => {
  const journey = file([entry('a', { continues: 42 }), entry('b', { continues: null }), entry('c', { continues: '' })]);
  assert.equal((await db.importJourney(journey)).entriesAdded, 3);
  assert.deepEqual((await db.all('entries')).map(storyLink), [undefined, undefined, undefined]);
  await readsAsNothingNew(journey);
});

test('a saved entry can drop its link and is never pointed at another', async () => {
  const saved = entry('b', { continues: 'a' });
  for (const [asked, held] of [['c', 'a'], ['a', 'a'], ['', undefined], [undefined, undefined]]) {
    await db.put('entries', saved);
    const next = { ...clone(saved), notes: 'More', continues: asked };
    if (asked === undefined) delete next.continues;
    await db.saveEntry(next, undefined, saved);
    const now = await row('b');
    assert.equal(now.notes, 'More');
    assert.equal(now.continues, held, `asked for ${asked}`);
    assert.equal('continues' in now, held !== undefined);
  }
  const unlinked = entry('d');
  await db.put('entries', unlinked);
  await db.saveEntry({ ...clone(unlinked), continues: 'b' }, undefined, unlinked);
  assert.equal((await row('d')).continues, undefined);
});

test('a first save keeps its link, unless a file already named it and that closes a circle', async () => {
  await db.put('entries', entry('a'));
  await db.saveEntry(entry('b', { continues: 'a' }), undefined, undefined);
  assert.equal((await row('b')).continues, 'a');
  await db.put('entries', entry('x', { continues: 'new' }));
  await db.saveEntry(entry('new', { continues: 'x' }), undefined, undefined);
  assert.equal(storyLink(await row('new')), undefined);
  assert.equal((await row('new')).notes, 'Words of new');
});

test('unsaved changes made in the app can be saved here, and take nothing off the entry', async () => {
  const saved = entry('b', { continues: 'a', visibility: 'shared', source: { from: 'a fictional import' }, _unmigrated: { kept: 'by another edition' } });
  await db.put('entries', saved);
  // The app writes only the form, and an older app says nothing about the link.
  const draft = { ...entryDraft({ ...saved, notes: 'Words added on the phone' }), id: 'draft-1', entryId: 'b' };
  delete draft._unmigrated; delete draft.form.continues;
  await db.put('drafts', draft);
  const opened = draftEntry(draft, saved);
  assert.equal(opened.notes, 'Words added on the phone');
  await db.saveEntry(opened, 'draft-1', saved, draft);
  assert.deepEqual(await row('b'), { ...saved, notes: 'Words added on the phone' });
  assert.deepEqual(await count(), [1, 0]);
});

test('taking a link off survives as unsaved writing', () => {
  const saved = entry('b', { continues: 'a' });
  const draft = { ...entryDraft({ ...saved, continues: '' }), entryId: 'b' };
  assert.equal(draft.form.continues, '');
  assert.equal(storyLink(draftEntry(draft, saved)), undefined);
  delete draft._unmigrated;
  assert.equal(storyLink(draftEntry(draft, saved)), undefined);
});

test('deleting the earlier entry leaves the link, and importing it back is not a twin', async () => {
  const journey = file([entry('a'), entry('b', { continues: 'a' })]);
  await db.importJourney(journey);
  await db.setDeletedAt(['a', 'b'], '2026-12-30T10:00:00.000Z');
  assert.equal((await row('b')).continues, 'a');
  const receipt = await db.importJourney(journey);
  assert.equal(receipt.entriesReturned, 2);
  assert.deepEqual((await db.all('entries')).map((e) => [e.id, e.continues, e.deletedAt]), [['a', undefined, undefined], ['b', 'a', undefined]]);
});

test('sharing one entry says nothing about the others', () => {
  const text = renderSharedText(buildSharedEntry(entry('b', { continues: 'the-earlier-entry' }), Object.fromEntries(CHOICES.map((c) => [c.key, true]))));
  assert.match(text, /Words of b/);
  assert.doesNotMatch(text, /the-earlier-entry|[Cc]ontinue/);
});
