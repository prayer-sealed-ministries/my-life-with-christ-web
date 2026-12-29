/**
 * The wiring, not the arithmetic.
 *
 * `tests/topic-range.test.mjs` proves the span ids are right. That would pass
 * just as happily if nothing called them — which is the failure this repository
 * has already met elsewhere. So this drives the real page: open a topic, read
 * the link the heading actually got, follow it, and read the reference the
 * passage page actually renders.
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

const S = await import('../dist/scripture.js');
const { topics, refToString } = S;

const SETTLE_MS = 8000;
async function waitFor(check, what) {
  const end = Date.now() + SETTLE_MS;
  for (;;) {
    const r = await check();
    if (r) return r;
    if (Date.now() >= end) assert.fail(`Timed out after ${SETTLE_MS}ms waiting for ${what}`);
    await new Promise((r2) => setTimeout(r2, 10));
  }
}
async function go(hash) {
  let replaced = false;
  const observer = new w.MutationObserver(() => { replaced = true; });
  observer.observe(w.document.querySelector('#main'), { childList: true });
  try {
    if (w.location.hash === hash) w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    else w.location.hash = hash;
    await waitFor(() => replaced || w.location.hash !== hash, `${hash} to render`);
  } finally {
    observer.disconnect();
  }
}

const faith = topics.find((t) => t.id === 'faith') ?? topics.find((t) => /faith/i.test(t.name));

test('a topic heading links to the topic’s own range', async () => {
  assert.ok(faith, 'no Faith topic');
  await go(`#topic/${faith.id}`);

  // The links are added after the divisions load.
  const href = await waitFor(
    () => w.document.querySelector('.passage-card[data-ref="0"] h3 a')?.getAttribute('href'),
    'the first topic passage to become a link',
  );

  const first = faith.refs[0];
  assert.ok(href.startsWith(`#bible/${first.book}/`), `unexpected href ${href}`);

  const id = decodeURIComponent(href.split('/').pop());
  // The id must describe the topic's range, not a heading that contains part of it.
  assert.ok(id.startsWith(`${first.book}-${first.chapterStart}-${first.verseStart}`), `id ${id} does not start at the cited verse`);
  if (first.verseEnd !== undefined) assert.ok(id.endsWith(`-${first.verseEnd}`), `id ${id} does not end at the cited verse`);
});

test('following that link renders exactly the cited reference', async () => {
  await go(`#topic/${faith.id}`);
  const href = await waitFor(
    () => w.document.querySelector('.passage-card[data-ref="0"] h3 a')?.getAttribute('href'),
    'the first topic passage link',
  );

  await go(href);

  const body = w.document.querySelector('#main').textContent;
  const wanted = refToString(faith.refs[0]);
  assert.ok(
    body.includes(wanted),
    `the passage page does not show ${wanted}. It shows: ${body.slice(0, 200)}`,
  );
  // And it is a real passage page, not the not-found page.
  assert.ok(!body.includes('That passage is not here'), 'the range was not resolved');
});

test('every topic’s first passage link resolves to a real page', async () => {
  let checked = 0;
  const broken = [];

  for (const topic of topics) {
    await go(`#topic/${topic.id}`);
    const href = await waitFor(
      () => w.document.querySelector('.passage-card[data-ref="0"] h3 a')?.getAttribute('href'),
      `${topic.id} first passage link`,
    );
    await go(href);
    const body = w.document.querySelector('#main').textContent;
    checked += 1;
    if (body.includes('That passage is not here')) broken.push(`${topic.id} -> ${href}`);
  }

  assert.ok(checked >= 40, `only ${checked} topics walked`);
  assert.deepEqual(broken, []);
});
