/**
 * A place, typed the way people type it, opens the passage that holds it.
 *
 * The app's own table of spellings runs beside this edition's, so one spelling
 * cannot work there and fail here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { books, versification, loadSections } from '../dist/scripture.js';
import { parseReference, referenceLabel, resolveBook, spellings } from '../dist/references.js';

const tmp = new URL('../.test-tmp/references/', import.meta.url);
await mkdir(tmp, { recursive: true });
const source = await readFile(new URL('../compat/src/lib/book-aliases.ts', import.meta.url), 'utf8');
await writeFile(new URL('app-aliases.mjs', tmp), stripTypeScriptTypes(source).replace(/import \{ BOOK_NAMES, CANON \} from '[^']+';/,
  `import { books } from ${JSON.stringify(new URL('../dist/scripture.js', import.meta.url).href)}; const CANON = books.map((b) => b.id), BOOK_NAMES = Object.fromEntries(books.map((b) => [b.id, b.name]));`));
const app = await import(new URL('app-aliases.mjs', tmp).href);

const read = (typed) => { const ref = parseReference(typed); return ref && [ref.book, ref.chapterStart, ref.verseStart, ref.chapterEnd, ref.verseEnd]; };

test('every spelling the app knows is known here, and means the same book', () => {
  assert.equal(spellings().length, app.SPELLING_COUNT);
  assert.ok(app.SPELLING_COUNT > 400, `only ${app.SPELLING_COUNT} spellings were compared`);
  for (const spelling of spellings()) assert.equal(resolveBook(spelling), app.resolveBook(spelling), spelling);
});

test('references are read as people write them', () => {
  assert.deepEqual(read('John 3'), ['john', 3, 1, 3, 36]);
  assert.deepEqual(read('jn 3:16'), ['john', 3, 16, 3, 16]);
  assert.deepEqual(read('1 Sam 17:4'), ['1-samuel', 17, 4, 17, 4]);
  assert.deepEqual(read('First Cor. 13.4-7'), ['1-corinthians', 13, 4, 13, 7]);
  assert.deepEqual(read('ps23'), ['psalms', 23, 1, 23, 6]);
  assert.deepEqual(read('Gen 1:1 – 2:3.'), ['genesis', 1, 1, 2, 3]);
});

test('what is not a place is not guessed at', () => {
  for (const typed of ['', 'john', '1 samuel', '23', 'John 22', 'John 0', 'John 3:99', 'John 3:0', 'John 3:18-16', 'John 3:16-2:1', 'Hezekiah 3', 'john three']) assert.equal(parseReference(typed), null, typed);
});

test('a reference is written the way a person would', () => {
  for (const [typed, written] of [['ps 23', 'Psalms 23'], ['jn 3.16', 'John 3:16'], ['jn 3:16-18', 'John 3:16-18'], ['gen 1:1-2:3', 'Genesis 1:1-2:3'], ['jn 3:1-36', 'John 3']]) assert.equal(referenceLabel(parseReference(typed)), written);
});

test('every chapter of every book opens a passage that holds its first verse', async () => {
  const sections = await loadSections();
  let chapters = 0;
  for (const book of books) for (let chapter = 1; chapter <= versification[book.id].length; chapter++) {
    const segment = sections.segmentContaining(book.id, chapter, 1);
    assert.ok(segment, `${book.id} ${chapter} has nowhere to go`);
    assert.ok(segment.chapterStart <= chapter && segment.chapterEnd >= chapter, `${book.id} ${chapter} opens ${segment.id}`);
    chapters++;
  }
  assert.equal(chapters, 1189);
});
