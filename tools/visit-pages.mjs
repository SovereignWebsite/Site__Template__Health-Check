import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {destinations,entryName} from '../site/js/visit-pages.mjs';

// Derive each refreshable route from the matching signed-in or isolated
// rehearsal shell before the standard build stamps CSS, JS and the release.
export function writeVisitPages(root) {
  for (const live of [true, false]) {
    const from = live ? 'google' : 'visit';
    const original = join(root,from,'index.html');
    const source = readFileSync(original,'utf8').replace('<html ', '<html data-visit-pages="ready" ');
    writeFileSync(original,source);
    for (const index of destinations.keys()) {
      const name = entryName(index,live);
      const out = join(root, name);
      mkdirSync(out, {recursive:true});
      const html = source.replaceAll('.site/' + from + '/"', '.site/' + name + '/"')
        .replace('<head>', '<head>\n<meta name="robots" content="noindex">');
      writeFileSync(join(out,'index.html'),html);
    }
  }
}
