#!/usr/bin/env node
/**
 * Render the privacy policy to `dist/privacy.html`.
 *
 * The policy is one document covering the app and this companion, so it is
 * published once, here, at `journal.prayersealed.org/privacy`. The text of
 * record lives in the app repository at `docs/PRIVACY-POLICY.md`;
 * `content/privacy-policy.md` is a byte-exact copy of it, recorded with its
 * SHA-256 in `content/privacy-policy.sha256`.
 *
 * Why generate rather than write the HTML by hand: a privacy policy that says
 * one thing in the repository and another on the website is worse than having
 * none, and the difference is invisible — both look like a privacy policy.
 * `tests/privacy-page.test.mjs` re-renders and compares, so editing the HTML
 * without the markdown fails, and so does editing the markdown without
 * rebuilding.
 *
 * The page carries no script at all. It needs none, and a document about not
 * sending your writing anywhere should not be the one page on this site that
 * runs code to display itself.
 *
 * Usage:
 *   node scripts/build-privacy-page.mjs          # write dist/privacy.html
 *   node scripts/build-privacy-page.mjs --check  # fail if it is out of date
 */

import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = resolve(ROOT, 'content/privacy-policy.md');
export const SHA_FILE = resolve(ROOT, 'content/privacy-policy.sha256');
export const OUTPUT = resolve(ROOT, 'dist/privacy.html');

const esc = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** `**bold**`, and an email address a reader will want to tap. */
function inline(text) {
  let html = esc(text);
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/gi, '<a href="mailto:$1">$1</a>');
  return html;
}

const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The facts in the header that have a place of their own on the page. */
const PLACED = ['Published by', 'Contact', 'Covers', 'Last updated'];

/**
 * Parse exactly the constructs this policy uses, and refuse anything else.
 *
 * A markdown renderer that silently ignores what it does not understand is how
 * a paragraph goes missing from a published policy. Every line is either
 * matched by a rule here or raises.
 */
export function parse(markdown) {
  const lines = markdown.split('\n');
  /** @type {{title: string, meta: Map<string, string>, blocks: Array<object>}} */
  const doc = { title: '', meta: new Map(), blocks: [] };
  let index = 0;
  let seenRule = false;

  const paragraph = () => {
    const buffer = [];
    while (index < lines.length && lines[index].trim() !== '' && !/^(#{1,6} |---$|[-*] |\d+\. )/.test(lines[index])) {
      buffer.push(lines[index].trim());
      index += 1;
    }
    return buffer.join(' ');
  };

  const list = (ordered) => {
    const marker = ordered ? /^(\d+)\. (.*)$/ : /^- (.*)$/;
    const items = [];
    while (index < lines.length && marker.test(lines[index])) {
      const match = lines[index].match(marker);
      let text = ordered ? match[2] : match[1];
      index += 1;
      // Continuation lines are indented under their item.
      while (index < lines.length && /^ {2,}\S/.test(lines[index])) {
        text += ' ' + lines[index].trim();
        index += 1;
      }
      items.push(text);
    }
    return items;
  };

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim() === '') {
      index += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      if (doc.title) throw new Error(`two h1 headings; the second is on line ${index + 1}`);
      doc.title = line.slice(2).trim();
      index += 1;
      continue;
    }
    if (line === '---') {
      seenRule = true;
      doc.blocks.push({ type: 'rule' });
      index += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      doc.blocks.push({ type: 'heading', text: line.slice(3).trim() });
      index += 1;
      continue;
    }
    if (line.startsWith('- ')) {
      const items = list(false);
      // The bullets before the horizontal rule are the document's metadata,
      // not prose: they become the page head, where a reader looks for a date.
      if (!seenRule) {
        for (const item of items) {
          const match = item.match(/^\*\*(.+?):\*\*\s*(.*)$/s);
          if (!match) throw new Error(`metadata bullet is not **Key:** value — ${item}`);
          doc.meta.set(match[1], match[2].trim());
        }
      } else {
        doc.blocks.push({ type: 'bullets', items });
      }
      continue;
    }
    if (/^\d+\. /.test(line)) {
      doc.blocks.push({ type: 'numbers', items: list(true) });
      continue;
    }
    // `**bold**` may open a paragraph, so `*` is not on this list; everything
    // here is a construct this renderer does not implement and must not drop.
    if (/^(#|>|\||```|\t| {4}\S)/.test(line)) {
      throw new Error(`unsupported markdown on line ${index + 1}: ${line.slice(0, 60)}`);
    }
    doc.blocks.push({ type: 'paragraph', text: paragraph() });
  }

  if (!doc.title) throw new Error('no h1 heading');
  if (!seenRule) throw new Error('no horizontal rule, so the metadata was never closed');
  for (const key of PLACED) {
    if (!doc.meta.has(key)) throw new Error(`the metadata has no "${key}"`);
  }
  return doc;
}

export function render(markdown) {
  const doc = parse(markdown);
  // "Privacy Policy — My Life With Christ": the product name is already in the
  // page title and the breadcrumb, so the h1 is the short half.
  const heading = doc.title.split(' — ')[0];
  const body = doc.blocks
    .map((block) => {
      switch (block.type) {
        case 'rule':
          return '';
        case 'heading':
          return `<h2 id="${slug(block.text)}">${inline(block.text)}</h2>`;
        case 'paragraph':
          return `<p>${inline(block.text)}</p>`;
        case 'bullets':
          return `<ul>${block.items.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`;
        case 'numbers':
          return `<ol>${block.items.map((item) => `<li>${inline(item)}</li>`).join('')}</ol>`;
        default:
          throw new Error(`unrendered block type ${block.type}`);
      }
    })
    .filter(Boolean)
    .join('\n');

  // Anything else the header says is printed as it stands. A line nobody had
  // planned for, such as "Not released yet", was once left out without a word.
  const notes = [...doc.meta]
    .filter(([key]) => !PLACED.includes(key))
    .map(([key, value]) => `<p><strong>${inline(key)}:</strong> ${inline(value)}</p>\n`)
    .join('');

  const updated = doc.meta.get('Last updated');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="description" content="How My Life With Christ and its web companion treat what you write: no server, no account, and nothing that reaches us."><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self' data:; connect-src 'none'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"><meta name="referrer" content="no-referrer"><title>Privacy Policy — My Life With Christ</title><link rel="icon" href="icon.svg" type="image/svg+xml"><link rel="stylesheet" href="style.css"></head>
<body><a class="skip" href="#main">Skip to content</a>
<div class="workspace"><header class="topbar"><div class="breadcrumb"><a href="index.html">My Life With Christ</a><span aria-hidden="true">·</span><span aria-current="page">Privacy policy</span></div><div class="local-badge"><span class="privacy-dot"></span> A space of your own</div></header>
<main id="main" tabindex="-1">
<div class="page-head"><div><p class="eyebrow">${inline(doc.meta.get('Published by'))}</p><h1>${inline(heading)}</h1><p class="intro">Covers ${inline(doc.meta.get('Covers'))}</p></div><p class="date-label">LAST UPDATED<br>${inline(updated).toUpperCase()}</p></div>
<div class="prose">
${notes}${body}
</div>
</main>
<footer class="footer"><span>${inline(doc.meta.get('Published by'))} <span class="footer-dot">·</span> Last updated ${inline(updated)}</span><a href="index.html#privacy">Backup &amp; Export</a></footer></div>
</body></html>
`;
  return { html, doc };
}

async function main() {
  const markdown = await readFile(SOURCE, 'utf8');
  const sha = createHash('sha256').update(markdown).digest('hex');
  const { html, doc } = render(markdown);

  const check = process.argv.includes('--check');
  if (check) {
    const current = await readFile(OUTPUT, 'utf8').catch(() => null);
    if (current !== html) {
      console.error('dist/privacy.html is not what content/privacy-policy.md renders to.');
      console.error('Run: npm run build:privacy');
      process.exitCode = 1;
      return;
    }
    // The file is written as "<sha>  privacy-policy.md", shasum's own format,
    // so that `shasum -c` can verify it. Compare the digest, not the line.
    const recorded = (await readFile(SHA_FILE, 'utf8').catch(() => '')).trim().split(/\s+/)[0];
    if (recorded !== sha) {
      console.error(`content/privacy-policy.sha256 records ${recorded || '(nothing)'}, the file is ${sha}`);
      process.exitCode = 1;
      return;
    }
    console.log(`dist/privacy.html is current (${doc.blocks.length} blocks, source ${sha.slice(0, 12)}…)`);
    return;
  }

  await writeFile(OUTPUT, html);
  await writeFile(SHA_FILE, `${sha}  privacy-policy.md\n`);
  console.log(`Wrote dist/privacy.html — ${doc.blocks.length} blocks, ${html.length} bytes`);
  console.log(`Source SHA-256 ${sha}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
