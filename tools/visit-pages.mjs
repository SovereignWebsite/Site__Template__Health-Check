// The visit's refreshable destinations, as ordinary pages in site/ (a dev tool, not part of the build).
//   node tools/visit-pages.mjs           write them into site/
//   node tools/visit-pages.mjs --check   exit 1 if a committed page differs from what this would write
// Each page is a copy of one of the two separately protected shells: the five signed-in destinations from
// site/google/index.html (its Google CSP), the five example ones from site/visit/index.html (no Google host), with
// its own og:url and canonical and a robots noindex. Run it after every change to either shell, and commit the result;
// tests/visit-pages.test.mjs fails if the committed pages drift from the shells.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { destinations, entryName } from '../site/js/visit-pages.mjs';

const MARK = '<html data-visit-pages="ready" ';

// The pages, as { path, html } relative to the site folder. Pure: reads the two shells and writes nothing.
export function visitPageFiles(root = 'site') {
  const files = [];
  for (const live of [true, false]) {
    const from = live ? 'google' : 'visit';
    const shell = readFileSync(join(root, from, 'index.html'), 'utf8');
    // The shells carry the marker themselves (committed), so the destinations are switched on in every copy of site/.
    if (!shell.includes(MARK)) throw new Error(`${from}/index.html: add data-visit-pages="ready" to <html>`);
    for (const index of destinations.keys()) {
      const name = entryName(index, live);
      const html = shell.replaceAll('.site/' + from + '/"', '.site/' + name + '/"')
        .replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n<meta name="robots" content="noindex">\n');
      files.push({ path: name + '/index.html', html });
    }
  }
  return files;
}

export function writeVisitPages(root = 'site') {
  const files = visitPageFiles(root);
  for (const { path, html } of files) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), html);
  }
  return files.map(f => f.path);
}

// The committed pages that differ from what writeVisitPages would write (missing ones included).
export function staleVisitPages(root = 'site') {
  return visitPageFiles(root).filter(({ path, html }) => !existsSync(join(root, path)) || readFileSync(join(root, path), 'utf8') !== html).map(f => f.path);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../site/', import.meta.url));
  if (process.argv.includes('--check')) {
    const stale = staleVisitPages(root);
    if (stale.length) { console.error('Out of date, run node tools/visit-pages.mjs: ' + stale.join(', ')); process.exit(1); }
    console.log('visit pages up to date');
  } else console.log('wrote ' + writeVisitPages(root).join(', '));
}
