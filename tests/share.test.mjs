/**
 * Sharing here is sharing in the app.
 *
 * The app's own `entry-document.ts` runs beside this edition's, over the same
 * entries and every combination of switches, and both must say the same thing.
 * The defaults are held separately and by name: a reflection, a prayer and a
 * church's handout never leave unless they were ticked for that one share.
 *
 * Every string is fictional.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { newEntry, withScripture } from '../dist/core.js';
import { CHOICES, PRIVATE_BY_DEFAULT, buildSharedEntry, emptyChoices, renderSharedText, scriptureReferences } from '../dist/share.js';

const tmp = new URL('../.test-tmp/share/', import.meta.url);
await mkdir(tmp, { recursive: true });
const source = await readFile(new URL('../compat/src/share/entry-document.ts', import.meta.url), 'utf8');
const website = (file) => JSON.stringify(new URL('../dist/' + file, import.meta.url).href);
await writeFile(new URL('app-share.mjs', tmp), stripTypeScriptTypes(source)
  // The app's rules, given this edition's book names and reference formatter. Both are generated from the app's.
  .replace(/import \{ refToString \} from '[^']+';/, `import { refToString } from ${website('scripture.js')};`)
  .replace(/import \{ BOOK_NAMES \} from '[^']+';/, `import { books } from ${website('scripture.js')}; const BOOK_NAMES = Object.fromEntries(books.map((b) => [b.id, b.name]));`)
  .replace(/import \{ formatDay \} from '[^']+';/, "const formatDay = (iso) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso + 'T12:00:00'));")
  .replace(/import \{ ENTRY_KIND_LABELS \} from '[^']+';/, `import { KINDS as ENTRY_KIND_LABELS } from ${website('core.js')};`));
const app = await import(new URL('app-share.mjs', tmp).href);

const full = () => ({
  ...newEntry('sermon'), title: '  The shepherd who counts ', date: '2026-12-06', place: 'Fictional Chapel', speaker: 'Pastor Example', sermonSeries: 'Counted',
  notes: 'NOTES *as typed*\n', reflection: 'REFLECTION', prayer: 'PRAYER', scriptureRefs: ['John 10:1-18', 'Psalm 23', 'John 10:1-18'],
  anchors: [{ kind: 'scripture', book: 'john', chapterStart: 10, verseStart: 11, chapterEnd: 10, verseEnd: 11 }, { kind: 'book', book: 'ruth' }, { kind: 'topic', topicId: 'grief' }],
  links: [{ url: 'https://example.org/a', label: 'Recording' }, { url: 'https://example.org/b', label: '' }, { url: ' ', label: 'nothing' }],
  sourceMaterial: { body: 'PROVIDED', filename: 'f.txt', format: 'txt', importedAt: '2026-12-06T10:00:00.000Z' }, tags: ['secret-tag'], _unmigrated: { kept: 'secret-extra' },
});
const everySelection = Array.from({ length: 2 ** CHOICES.length }, (_, bits) => Object.fromEntries(CHOICES.map((c, i) => [c.key, Boolean(bits & (1 << i))])));

test('the defaults are the app\'s, and private writing is off', () => {
  assert.deepEqual({ ...PRIVATE_BY_DEFAULT }, app.PRIVATE_BY_DEFAULT);
  assert.deepEqual(CHOICES.map((c) => c.key).sort(), Object.keys(app.PRIVATE_BY_DEFAULT).sort());
  assert.deepEqual(CHOICES.filter((c) => !PRIVATE_BY_DEFAULT[c.key]).map((c) => c.key), ['includeReflection', 'includePrayer', 'includeProvidedNotes']);
  assert.throws(() => { PRIVATE_BY_DEFAULT.includePrayer = true; }, TypeError);
  const sent = renderSharedText(buildSharedEntry(full(), PRIVATE_BY_DEFAULT));
  assert.match(sent, /NOTES \*as typed\*/);
  assert.doesNotMatch(sent, /REFLECTION|PRAYER|PROVIDED|secret/);
});

test('every combination of switches sends exactly what the app would send', () => {
  const entries = [full(), { ...full(), title: '', notes: ' ', links: [], scriptureRefs: [], anchors: [] }, newEntry('prayer')];
  let compared = 0;
  for (const entry of entries) for (const selection of everySelection) {
    assert.deepEqual(buildSharedEntry(entry, selection), app.buildSharedEntryDocument(entry, selection));
    assert.equal(renderSharedText(buildSharedEntry(entry, selection)), app.renderSharedEntryText(app.buildSharedEntryDocument(entry, selection)));
    compared++;
  }
  assert.equal(compared, 3 * 128);
});

test('each switch governs its own writing and nothing else', () => {
  const words = { includeNotes: 'NOTES', includeReflection: 'REFLECTION', includePrayer: 'PRAYER', includeProvidedNotes: 'PROVIDED', includeScripture: 'Psalm 23', includeDetails: 'Pastor Example', includeLinks: 'example.org/a' };
  for (const [key, word] of Object.entries(words)) {
    const sent = renderSharedText(buildSharedEntry(full(), { [key]: true }));
    for (const [other, text] of Object.entries(words)) assert.equal(sent.includes(text), other === key, `${key} and ${text}`);
    assert.equal(word.length > 0, true);
  }
});

test('notes on other passages go with my notes, and only with them', () => {
  const entry = withScripture({ ...newEntry('sermon'), notes: 'Mine' }, 'John 15:1-8', [{ reference: 'Psalm 1', note: 'Rooted' }, { reference: 'Ruth 2', note: '' }]);
  assert.match(renderSharedText(buildSharedEntry(entry, PRIVATE_BY_DEFAULT)), /\nReference notes\n\nPsalm 1 — Rooted\n/);
  assert.doesNotMatch(renderSharedText(buildSharedEntry(entry, { ...PRIVATE_BY_DEFAULT, includeNotes: false })), /Rooted/);
  assert.deepEqual(scriptureReferences(entry), ['John 15:1-8', 'Psalm 1', 'Ruth 2']);
  assert.deepEqual(scriptureReferences(entry, 'The Vine — John 15:1-8'), ['The Vine — John 15:1-8', 'Psalm 1', 'Ruth 2']);
});

test('a switch that would do nothing says so', () => {
  assert.deepEqual(Object.values(emptyChoices(newEntry('prayer'))), Array(7).fill(true));
  assert.deepEqual(Object.values(emptyChoices(full())), Array(7).fill(false));
});
