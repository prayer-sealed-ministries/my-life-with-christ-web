/**
 * Claims the site makes about itself, checked against the site.
 *
 * Two of these were wrong at the same time, in opposite directions. The privacy
 * page called journal.prayersealed.org "a proposed move" and said "no new
 * domain is claimed live here" — while the companion was already serving from
 * exactly that address. And the backup control said "full backup" while
 * excluding Sermon Pack drafts and templates, which is the one thing a person
 * would most reasonably assume a FULL backup contained.
 *
 * A wrong claim about privacy or about what a backup holds is worse than no
 * claim, because somebody acts on it. So the wording is asserted here, and the
 * retired phrasings are forbidden by name — a guard that only checked for the
 * new words would be satisfied by a page that said both.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../dist/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');

/** The floor: if the file stopped loading, every "is absent" check below would pass. */
test('the source under test was actually read', () => {
  assert.ok(app.length > 20_000, `app.js looks too small: ${app.length} bytes`);
  assert.match(app, /function privacy\(/, 'the privacy page is not in this file');
});

test('the journal backup is called one thing, everywhere', () => {
  assert.match(app, /Export journal backup/);
  // The retired labels, by name.
  assert.doesNotMatch(app, /Export a full backup/);
  assert.doesNotMatch(app, /Review full journal backup/);
});

test('says plainly that Sermon Packs are not in the journal backup, and where theirs is', () => {
  assert.match(app, /Sermon Pack drafts and templates are not included/);
  // And points at the place that does hold them.
  assert.match(app, /href="#church">Sermon Pack builder<\/a>/);
  // The old, inconsistent name for them is gone.
  assert.doesNotMatch(app, /Pastor pack/);
});

test('does not call the live address a proposal', () => {
  assert.doesNotMatch(app, /proposed move/);
  assert.doesNotMatch(app, /No new domain is claimed live here/);
  assert.match(app, /This companion lives at journal\.prayersealed\.org/);
  // The part that was true and must stay: storage does not follow a domain.
  assert.match(app, /Browser storage never moves between addresses/);
});

test('states the privacy claims it can actually keep', () => {
  assert.match(app, /Your notes are never uploaded/);
  assert.match(app, /no account, no analytics, and no third-party requests/);
});

test('and the content policy backs those claims up', () => {
  /*
    The claim "no third-party requests" is only honest because the page forbids
    them. If this policy is ever loosened, the sentence above becomes a false
    statement about privacy, so the two are asserted together.
  */
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
  assert.ok(csp, 'no Content-Security-Policy meta tag');
  assert.match(csp[1], /connect-src 'none'/);
  assert.match(csp[1], /default-src 'self'/);
  assert.match(csp[1], /script-src 'self'/);

  // No external origin anywhere in the shipped page.
  const origins = [...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]);
  assert.deepEqual(
    origins.filter((h) => !h.endsWith('w3.org')),
    [],
    `the page references an external origin: ${origins.join(', ')}`,
  );
});

/**
 * The backup has one name, and it is the app's name for it.
 *
 * It wore three at once on 2026-12-31: the menu row said "Privacy & storage",
 * the page it opened said "Storage & backups", and the button on that page
 * said "Export journal backup" — while the app called the same thing "Backup
 * & Export". Somebody told to take a backup had to recognise all four.
 */
test('the backup destination is called Backup & Export wherever a reader meets it', () => {
  // The sidebar on a wide screen, and the phone's More page, both from index.html
  // and app.js respectively.
  assert.match(html, /Backup &amp; Export/, 'the sidebar does not offer it by name');
  assert.match(app, /'#privacy','[^']*','Backup &amp; Export'/, 'the More page does not list it by name');
  assert.match(app, /head\('YOUR WORDS STAY WITH YOU','Backup &amp; Export'/, 'the page heading does not say it');
  assert.match(app, /privacy:'Backup & Export'/, 'the breadcrumb does not say it');
  // Help names it too, and says why a copy matters.
  assert.match(app, /<a href="#privacy">Backup &amp; Export<\/a> downloads everything in this browser/, 'Help does not explain it');

  // The retired labels, by name, so "we added the new one" cannot pass while
  // the old ones are still on screen.
  assert.doesNotMatch(app, /Privacy &(amp;)? storage/, 'the retired menu label is still used');
  assert.doesNotMatch(app, /Storage &(amp;)? backups/, 'the retired page heading is still used');
  assert.doesNotMatch(html, /Privacy &amp; storage/, 'the retired menu label is still in the sidebar');
});
