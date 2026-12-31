/**
 * Story links, in both editions at once.
 *
 * One journal is written in two places. If the editions disagreed about which
 * link closes a circle, the same file would say one thing on a phone and
 * another here. So the app's own rules and its own importer run beside this
 * edition's. Every string is fictional.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { indexedDB } from 'fake-indexeddb';
import { newEntry, entryDraft, clone, makeJourney } from '../dist/core.js';
import * as here from '../dist/story.js';
import * as db from '../dist/storage.js';

globalThis.indexedDB = indexedDB;

const tmp = new URL('../.test-tmp/story-parity/', import.meta.url);
await mkdir(tmp, { recursive: true });
for (const [src, out] of [['lib/entry-kinds.ts', 'entry-kinds.mjs'], ['lib/story.ts', 'story.mjs'], ['export/migrate.ts', 'migrate.mjs']]) {
  const source = await readFile(new URL('../compat/src/' + src, import.meta.url), 'utf8');
  await writeFile(new URL(out, tmp), stripTypeScriptTypes(source).replace("'../lib/entry-kinds'", "'./entry-kinds.mjs'").replace("'../lib/story'", "'./story.mjs'"));
}
const app = await import(new URL('story.mjs', tmp).href);
const { migrateExport } = await import(new URL('migrate.mjs', tmp).href);

const entry = (id, extra = {}) => ({ ...newEntry('reflection'), id, title: `ZZ ${id}`, notes: `Words of ${id}`, date: '2026-03-01', createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z', ...extra });
const wire = (value) => JSON.parse(JSON.stringify(value));

test('both editions refuse the same links, in every way four entries can point at each other', () => {
  const ids = ['a', 'b', 'c', 'd'], targets = [undefined, ...ids];
  let compared = 0, refused = 0;
  for (let n = 0; n < targets.length ** ids.length; n++) {
    const all = ids.map((id, i) => { const earlier = targets[Math.floor(n / targets.length ** i) % targets.length]; return entry(id, earlier ? { continues: earlier } : {}); });
    for (const split of [0, 2]) {
      const theirs = app.withoutLoops(all.slice(split), all.slice(0, split));
      const ours = here.withoutLoops(all.slice(split), all.slice(0, split));
      assert.deepEqual(ours, theirs, JSON.stringify(all.map((e) => [e.id, e.continues])));
      compared++; refused += theirs.refused.length;
    }
  }
  assert.equal(compared, 1250);
  assert.ok(refused > 300, `only ${refused} links were refused, so the comparison barely tested anything`);
});

test('a link is read and set the same way, wherever an older app left it', () => {
  for (const e of [entry('a'), entry('a', { continues: 'b' }), entry('a', { continues: '' }), entry('a', { _unmigrated: { continues: 'b' } }), entry('a', { _unmigrated: { continues: 'b', other: 1 } }), entry('a', { continues: 'c', _unmigrated: { continues: 'b' } }), entry('a', { _unmigrated: { continues: 7 } })]) {
    assert.equal(here.storyLink(e), app.storyLink(e));
    for (const to of [null, 'z']) assert.deepEqual(here.withStoryLink(e, to), app.withStoryLink(e, to));
  }
});

test('a story goes from here to the app and back with nothing changed and nothing added', async () => {
  const first = entry('first'), later = entry('later', { continues: 'first' }), third = entry('third', { continues: 'first' }), elsewhere = entry('elsewhere', { continues: 'not-in-this-file' });
  const gone = entry('gone', { continues: 'later', deletedAt: '2026-12-30T09:00:00.000Z' });
  const draft = { ...entryDraft(entry('unsaved', { continues: 'third' })), id: 'draft-1' };
  const journey = { ...makeJourney([first, later, third, elsewhere], [draft]), recentlyDeleted: [gone] };
  await db.importJourney(clone(journey));

  const read = migrateExport(wire(journey));
  assert.deepEqual(read.warnings, []);
  assert.deepEqual(read.entries.map((e) => [e.id, e.continues]), [['first', undefined], ['later', 'first'], ['third', 'first'], ['elsewhere', 'not-in-this-file']]);
  assert.equal(read.drafts[0].form.continues, 'third');
  assert.equal(read.recentlyDeleted[0].continues, 'later');

  const before = [await db.all('entries'), await db.all('drafts')];
  assert.equal(before[0].length, 5);
  await db.importJourney(wire({ ...journey, entries: read.entries, drafts: read.drafts, recentlyDeleted: read.recentlyDeleted }));
  assert.deepEqual([await db.all('entries'), await db.all('drafts')], before);
});
