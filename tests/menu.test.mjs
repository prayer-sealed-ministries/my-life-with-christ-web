/**
 * The companion's navigation: four places, and everything else behind More.
 *
 * The owner's layout of 2026-12-30, the same in both editions — Home, Write,
 * My Journal, Bible, with Topics inside the Bible and the rest under More.
 * A phone gets a bottom bar of five.
 *
 * What is tested hardest is the part a redesign breaks by accident: every
 * address that worked before still works. A navigation that stops offering a
 * page is a choice; a page that stops existing is a broken bookmark, and the
 * companion has been linked to from the app, from a QR code and from
 * somebody's own notes.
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

const $ = (sel) => w.document.querySelector(sel);
const all = (sel) => [...w.document.querySelectorAll(sel)];
const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

async function go(hash) {
  let replaced = false;
  const observer = new w.MutationObserver(() => { replaced = true; });
  observer.observe($('#main'), { childList: true });
  try {
    if (w.location.hash === hash) w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    else w.location.hash = hash;
    const end = Date.now() + 8000;
    for (;;) {
      if (replaced || w.location.hash !== hash) return;
      if (Date.now() >= end) assert.fail(`Timed out rendering ${hash}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  } finally {
    observer.disconnect();
  }
}

test('the sidebar leads with the four places a person goes', () => {
  const primary = all('.sidebar nav a').slice(0, 4).map((a) => [a.getAttribute('href'), text(a)]);
  assert.deepEqual(primary, [
    ['#home', '⌂ Home'],
    ['#write', '✎ Write'],
    ['#journal', '▤ My Journal'],
    ['#bible', '▣ The Bible'],
  ]);

  // Topics is not one of them any more; it lives inside the Bible.
  assert.equal($('.sidebar nav a[href="#topics"]'), null, 'Topics is still on the main navigation');
});

test('everything else is under More, including the backup', () => {
  const label = all('.sidebar .nav-label').map(text);
  assert.ok(label.includes('MORE'), 'the sidebar does not name the More group');

  const rest = all('.sidebar nav a').slice(4).map((a) => a.getAttribute('href'));
  assert.deepEqual(rest, ['#transfer', '#import', '#church', '#privacy', '#guide', '#about', '#support']);

  const backup = $('.sidebar [data-action="backup-all"]');
  assert.ok(backup, 'the backup is not reachable from the navigation');
  assert.match(text(backup), /Export journal backup/);
  assert.equal(backup.tagName, 'BUTTON', 'an action that downloads a file is not a link');
});

test('a phone gets five tabs, mirroring the app', () => {
  const tabs = all('.tabbar a').map((a) => [a.dataset.tab, a.getAttribute('href'), text(a)]);
  assert.deepEqual(tabs, [
    ['home', '#home', '⌂Home'],
    ['write', '#write', '✎Write'],
    ['journal', '#journal', '▤My Journal'],
    ['bible', '#bible', '▣Bible'],
    ['more', '#more', '≡More'],
  ]);
  // Named, so a screen reader meets two navigations and can tell them apart.
  assert.equal($('.tabbar').getAttribute('aria-label'), 'Sections');
});

test('the bar says where the reader is, including for the pages behind More', async () => {
  const current = () => $('.tabbar [aria-current="page"]')?.dataset.tab;
  for (const [hash, tab] of [
    ['#home', 'home'],
    ['#write', 'write'],
    ['#journal', 'journal'],
    ['#bible', 'bible'],
    ['#topics', 'bible'],
    ['#topic/marriage', 'bible'],
    ['#transfer', 'more'],
    ['#import', 'more'],
    ['#church', 'more'],
    ['#privacy', 'more'],
    ['#guide', 'more'],
    ['#about', 'more'],
    ['#support', 'more'],
    ['#more', 'more'],
  ]) {
    await go(hash);
    assert.equal(current(), tab, `${hash} does not light ${tab}`);
  }
});

test('the trail does not offer a step back to somewhere nobody came from', async () => {
  await go('#write');
  const crumbs = [...w.document.querySelectorAll('#breadcrumbs a, #breadcrumbs span')]
    .map(text)
    .filter((c) => c !== '/');
  assert.deepEqual(crumbs, ['Home', 'Write'], `trail was ${crumbs.join(' ')}`);

  // An entry still belongs to My Journal, which is where it is listed.
  await go('#journal');
  const entry = w.document.querySelector('a[href^="#entry/"]');
  if (entry) {
    await go(entry.getAttribute('href'));
    const trail = [...w.document.querySelectorAll('#breadcrumbs a')].map(text);
    assert.ok(trail.includes('My Journal'), `an entry's trail was ${trail.join(' ')}`);
  }
});

test('Topics is inside the Bible, where it can be seen on arrival', async () => {
  await go('#bible');
  const doorway = $('.topics-doorway a[href="#topics"]');
  assert.ok(doorway, 'the Bible does not offer Topics');
  assert.match(text(doorway), /Scripture by topic/);

  // Above the book list, not below sixty-six rows.
  const firstBook = $('#books-list a');
  assert.ok(firstBook, 'no books rendered');
  assert.ok(
    doorway.compareDocumentPosition(firstBook) & w.Node.DOCUMENT_POSITION_FOLLOWING,
    'the Topics link sits below the book list',
  );
});

test('More is a page of its own, for the tab that opens it', async () => {
  await go('#more');
  assert.equal(all('main h1').length, 1);
  assert.match(text($('main h1')), /More/);

  const rows = all('.more-row');
  assert.ok(rows.length >= 8, `More lists only ${rows.length} things`);
  const hrefs = rows.filter((r) => r.tagName === 'A').map((r) => r.getAttribute('href'));
  assert.deepEqual(hrefs, ['#transfer', '#import', '#deleted', '#church', '#privacy', '#check', '#guide', '#about', '#support']);
  assert.ok($('.more-row[data-action="backup-all"]'), 'the backup is not on the More page');
});

test('About and Support carry the ministry, and Support carries the notice', async () => {
  await go('#about');
  assert.match(text($('main')), /Prayer Sealed Ministries, Inc\./);
  assert.match(text($('main')), /501\(c\)\(3\)/);
  assert.match(text($('main')), /EIN 43-2201329/);

  await go('#support');
  const main = text($('main'));
  // Word for word, capitals and all: a disclosure that has been improved no
  // longer says what the statute requires.
  assert.match(main, /CH85549/);
  assert.ok(main.includes(
    'A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED FROM THE DIVISION OF CONSUMER SERVICES BY CALLING TOLL-FREE WITHIN THE STATE. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE.',
  ), 'the Florida disclosure is not reproduced verbatim');
  assert.equal($('main a[href="tel:+18004357352"]') !== null, true, 'no helpline link');
  assert.equal($('main a[href="https://www.fdacs.gov/"]') !== null, true, 'no FDACS link');

  const give = $('main a[href="https://www.prayersealed.org/support.html#donate"]');
  assert.ok(give, 'no way to give');
  // Giving happens on the ministry's own site, in the reader's own browser.
  assert.equal($('main form'), null, 'the page offers a payment form');
  for (const forbidden of [/card number/i, /\bcvv\b/i, /apple pay/i, /google pay/i]) {
    assert.doesNotMatch(text($('main')), forbidden, `the page offers ${forbidden}`);
  }
});

test('every address that worked before still works', async () => {
  const routes = [
    '#home', '#journal', '#bible', '#bible/ruth', '#bible/ruth/ruth-1-1-5',
    '#topics', '#topic/marriage', '#transfer', '#import', '#church', '#guide',
    '#privacy', '#format', '#write', '#write/sermon', '#write/prayer',
    '#write/reflection', '#write/topic/marriage', '#write/passage/ruth/ruth-1-1-5',
  ];
  for (const hash of routes) {
    await go(hash);
    assert.equal(all('main h1').length, 1, `${hash} did not render a page`);
    assert.match(w.document.title, /.+ · My Life With Christ/, hash);
  }
  assert.ok(routes.length >= 19, 'the list of old addresses was trimmed');
});

test('the journal fits two entries, and the sheet leads with its box', async () => {
  /*
    The owner's measure of 2026-12-31, the same one the app answers: at phone
    size, two entries in My Journal without scrolling, and the writing box on
    the first screen of a prayer and a sermon note.

    jsdom has no layout, so what is asserted here is the SHAPE that makes it
    possible — the card is one link rather than a card with two buttons under
    a 150-character paragraph, the controls share a row, and the pickers wait
    behind their buttons. The pixels are measured in a real browser; the
    numbers, at 390x844 with the bottom bar at 787:

      My Journal   first card 461, second ends 677   (was: first at 737)
      Prayer       box at 574                        (was: 1193)
      Sermon note  notes at 720                      (was: 1381)
  */
  await go('#journal');
  const controls = $('.journal-controls');
  assert.ok(controls, 'search and sort are not on one row');
  assert.ok(controls.querySelector('#search'), 'the search box left the row');
  assert.ok(controls.querySelector('#journal-sort'), 'sort left the row');
  assert.ok(controls.querySelector('[data-action="journal-menu"]'), 'no small menu');
  assert.equal($('[data-action="start-selecting"]'), null, 'Select entries is still on the page');

  await go('#write/prayer');
  assert.equal($('#mainScripture'), null, 'the passage field is on the sheet');
  assert.equal($('#topic-choice'), null, 'the topic list is on the sheet');
  assert.ok($('[data-action="about-passage"]'), 'no Add passage button');
  assert.ok($('[data-action="about-topic"]'), 'no Add topic button');
  // The box is above everything optional: the sheet is the box and a few facts.
  const form = $('#entry-form');
  const order = [...form.querySelectorAll('#prayer, details, #speaker')].map((el) => el.id || el.tagName);
  assert.equal(order[0], 'prayer', `the prayer box is not first: ${order.join(', ')}`);
});
