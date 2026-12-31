/**
 * The published privacy policy is the approved privacy policy.
 *
 * A policy that says one thing in the repository and another on the website is
 * worse than having none, and the two look identical from outside: both are a
 * page headed "Privacy Policy". So this does not check that the page reads
 * well. It re-renders `content/privacy-policy.md` and compares bytes, which
 * fails in both directions — editing the HTML without the markdown, and
 * editing the markdown without rebuilding.
 *
 * It also asserts the renderer dropped nothing. A markdown renderer that
 * ignores a construct it does not understand is how a paragraph goes missing
 * from a published policy, so every paragraph of the source is looked for in
 * the rendered text, and the count of what was checked is asserted too — this
 * whole file would pass while examining nothing if the source failed to load.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

import { render, parse, SOURCE, SHA_FILE, OUTPUT } from '../scripts/build-privacy-page.mjs';

const markdown = await readFile(SOURCE, 'utf8');
const published = await readFile(OUTPUT, 'utf8');
const dom = new JSDOM(published);
const doc = dom.window.document;
const text = doc.querySelector('main').textContent.replace(/\s+/g, ' ').trim();

test('the published page is what the approved markdown renders to', () => {
  assert.equal(published, render(markdown).html,
    'dist/privacy.html is out of date — run: npm run build:privacy');
});

test('the markdown is the file whose SHA-256 was recorded', async () => {
  const recorded = (await readFile(SHA_FILE, 'utf8')).trim().split(/\s+/)[0];
  assert.equal(createHash('sha256').update(markdown).digest('hex'), recorded);
});

test('every paragraph of the policy reached the page', () => {
  const blocks = parse(markdown).blocks;
  const prose = blocks.filter((b) => b.type === 'paragraph' || b.type === 'bullets' || b.type === 'numbers');
  // The floor: a source that failed to load would make every loop below empty
  // and every assertion in this file vacuous.
  assert.ok(prose.length >= 25, `only ${prose.length} prose blocks parsed; the source did not load`);
  assert.ok(blocks.filter((b) => b.type === 'heading').length >= 9, 'too few headings');

  let checked = 0;
  for (const block of prose) {
    const pieces = block.type === 'paragraph' ? [block.text] : block.items;
    for (const piece of pieces) {
      const plain = piece.replaceAll('**', '').replace(/\s+/g, ' ').trim();
      assert.ok(text.includes(plain), `missing from the page: ${plain.slice(0, 70)}…`);
      checked += 1;
    }
  }
  assert.ok(checked >= 30, `only ${checked} passages checked`);
});

test('every heading of the policy reached the page, in order', () => {
  const source = parse(markdown).blocks.filter((b) => b.type === 'heading').map((b) => b.text);
  const rendered = [...doc.querySelectorAll('main h2')].map((h) => h.textContent);
  assert.deepEqual(rendered, source);
});

test('one h1, and it names the policy', () => {
  const h1s = [...doc.querySelectorAll('h1')];
  assert.equal(h1s.length, 1);
  assert.equal(h1s[0].textContent, 'Privacy Policy');
  assert.match(doc.title, /Privacy Policy/);
});

test('every line of the policy header reached the page', () => {
  const meta = [...parse(markdown).meta];
  assert.ok(meta.length >= 4, 'the header did not load');
  const page = doc.body.textContent.replace(/\s+/g, ' ');
  for (const [key, value] of meta) {
    const plain = value.replaceAll('**', '').replace(/\s+/g, ' ').trim();
    assert.ok(page.includes(plain), `missing from the page: ${key}: ${plain.slice(0, 60)}…`);
  }
  // Kept until the iPhone app is in the App Store. Then the policy says so and this goes.
  assert.match(page, /Not released yet: the iPhone app\./);
});

test('the date a reader sees is the date in the markdown', () => {
  const updated = parse(markdown).meta.get('Last updated');
  assert.equal(updated, '31 December 2026');
  assert.ok(text.includes(updated) || doc.body.textContent.includes(updated),
    'the page does not show the policy date');
});

test('the page runs no script and reaches no other origin', () => {
  assert.equal(doc.querySelectorAll('script').length, 0);
  const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? '';
  assert.match(csp, /script-src 'none'/);
  assert.match(csp, /connect-src 'none'/);
  for (const el of doc.querySelectorAll('[src], [href]')) {
    const value = el.getAttribute('src') ?? el.getAttribute('href');
    assert.ok(!/^[a-z]+:\/\//i.test(value) || value.startsWith('mailto:'),
      `${value} leaves this origin`);
  }
});

test('the companion links to it, and it links back', () => {
  const index = doc.querySelector('a[href="index.html"]');
  assert.ok(index, 'no way back to the companion from the policy');
  assert.ok(doc.querySelector('a[href="index.html#privacy"]'), 'no link back to Storage & backups');
});

test('the renderer refuses markdown it does not understand', () => {
  // The guard that keeps "every paragraph reached the page" honest: without
  // it, an unsupported construct would be silently dropped rather than raise.
  assert.throws(() => parse(markdown + '\n> a block quote\n'), /unsupported markdown/);
  assert.throws(() => parse(markdown + '\n# A second title\n'), /two h1 headings/);
  assert.throws(() => parse('## No title and no rule\n\nBody.\n'), /no h1 heading/);
});
