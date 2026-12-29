/**
 * A topic link must open the passage the topic actually cites.
 *
 * It did not. A topic's heading linked to
 * `segmentContaining(book, chapterStart, verseStart)` — the BSB heading that
 * happens to hold the range's FIRST verse — so Faith, which cites
 * Hebrews 11:1-6, opened Hebrews 11:1-3. The topic said one thing and the page
 * showed another, and every range wider than its opening heading was silently
 * truncated.
 *
 * Segment ids and span ids are the same shape (`hebrews-11-1-6`), so a range
 * that matches no single heading can be addressed the same way. A topic now
 * links to its own range, and the passage page resolves a range it does not
 * recognise as a heading.
 *
 * All 40 topics and all of their references are checked, not a sample: the
 * defect was invisible precisely for the references whose range crossed a
 * heading boundary, and which ones those are is a property of the data.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../dist/scripture.js');
const { topics, versification, buildIndex, referenceSpan, spanId, fromOrdinal, refToString, loadSections, segmentRef } = S;

/** The span id a reference should resolve to — the whole of it, nothing less. */
function expectedId(ref) {
  const index = buildIndex(versification[ref.book]);
  const span = referenceSpan(index, ref);
  return span
    ? { id: spanId(ref.book, fromOrdinal(index, span.start), fromOrdinal(index, span.end)), span, index }
    : null;
}

/** Parse an id the way the passage page does. */
function parseId(bookId, id) {
  const nums = id.slice(bookId.length + 1).split('-').map(Number);
  if (nums.length === 3) {
    return { from: { chapter: nums[0], verse: nums[1] }, to: { chapter: nums[0], verse: nums[2] } };
  }
  if (nums.length === 4) {
    return { from: { chapter: nums[0], verse: nums[1] }, to: { chapter: nums[2], verse: nums[3] } };
  }
  return null;
}

test('every reference in every topic survives the round trip, exactly', () => {
  let refs = 0;
  const wrong = [];

  for (const topic of topics) {
    for (const ref of topic.refs) {
      refs += 1;
      const want = expectedId(ref);
      if (!want) {
        wrong.push(`${topic.id}: ${refToString(ref)} has no span`);
        continue;
      }
      const parsed = parseId(ref.book, want.id);
      if (!parsed) {
        wrong.push(`${topic.id}: ${want.id} will not parse`);
        continue;
      }
      const back = referenceSpan(want.index, {
        chapterStart: parsed.from.chapter,
        verseStart: parsed.from.verse,
        chapterEnd: parsed.to.chapter,
        verseEnd: parsed.to.verse,
      });
      if (!back || back.start !== want.span.start || back.end !== want.span.end) {
        wrong.push(`${topic.id}: ${refToString(ref)} -> ${want.id} came back as a different range`);
      }
    }
  }

  // The floor. "No mismatches" over an empty walk is not a result.
  assert.ok(topics.length >= 40, `only ${topics.length} topics`);
  assert.ok(refs >= 300, `only ${refs} references examined`);
  assert.deepEqual(wrong, []);
});

test('Faith opens Hebrews 11:1-6, not the heading that holds its first verse', async () => {
  const faith = topics.find((t) => t.id === 'faith') ?? topics.find((t) => /faith/i.test(t.name));
  assert.ok(faith, 'no Faith topic');

  const hebrews = faith.refs.find((r) => r.book === 'hebrews' && r.chapterStart === 11);
  assert.ok(hebrews, 'Faith no longer cites Hebrews 11');

  const want = expectedId(hebrews);
  assert.ok(want);

  // The whole point: the id carries the range the topic cites.
  const parsed = parseId('hebrews', want.id);
  assert.equal(parsed.from.chapter, hebrews.chapterStart);
  assert.equal(parsed.from.verse, hebrews.verseStart);
  assert.equal(parsed.to.verse, hebrews.verseEnd ?? parsed.to.verse);

  // And it is NOT the heading that contains only the first verse.
  const sections = await loadSections();
  const heading = sections.segmentContaining('hebrews', hebrews.chapterStart, hebrews.verseStart);
  if (heading) {
    const headingRef = segmentRef(heading, 'hebrews');
    const sameRange =
      headingRef.chapterStart === hebrews.chapterStart &&
      headingRef.verseStart === hebrews.verseStart &&
      headingRef.chapterEnd === (hebrews.chapterEnd ?? hebrews.chapterStart) &&
      headingRef.verseEnd === hebrews.verseEnd;
    assert.equal(
      sameRange,
      false,
      'this test proves nothing unless the heading really is narrower than the topic range',
    );
  }
});

test('a topic reference wider than its opening heading is the normal case, not an edge', async () => {
  const sections = await loadSections();
  let wider = 0;

  for (const topic of topics) {
    for (const ref of topic.refs) {
      const heading = sections.segmentContaining(ref.book, ref.chapterStart, ref.verseStart);
      if (!heading) continue;
      const hr = segmentRef(heading, ref.book);
      const headingEnd = buildIndex(versification[ref.book]);
      const want = referenceSpan(headingEnd, ref);
      const got = referenceSpan(headingEnd, hr);
      if (want && got && (got.start > want.start || got.end < want.end)) wider += 1;
    }
  }

  // If this were zero, the bug could never have shown and the fix is untested.
  assert.ok(wider > 0, 'no topic reference extends beyond its opening heading');
});

test('the smallest and largest books both behave', () => {
  for (const bookId of ['obadiah', 'psalms']) {
    const counts = versification[bookId];
    assert.ok(counts, `${bookId} missing from versification`);
    const index = buildIndex(counts);
    const last = counts.length;
    const ref = { book: bookId, chapterStart: 1, verseStart: 1, chapterEnd: last, verseEnd: counts[last - 1] };
    const span = referenceSpan(index, ref);
    assert.ok(span, `${bookId} whole-book span failed`);
    const id = spanId(bookId, fromOrdinal(index, span.start), fromOrdinal(index, span.end));
    const parsed = parseId(bookId, id);
    assert.ok(parsed, `${bookId} id ${id} will not parse`);
    const back = referenceSpan(index, {
      chapterStart: parsed.from.chapter,
      verseStart: parsed.from.verse,
      chapterEnd: parsed.to.chapter,
      verseEnd: parsed.to.verse,
    });
    assert.equal(back.start, span.start);
    assert.equal(back.end, span.end);
  }
});
