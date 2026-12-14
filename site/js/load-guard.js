// Load guard for the two visit pages (R3-01). A classic script, so it runs even when a module cannot.
// The visit's own catch in visit-page.mjs reports what fails after its modules have loaded, and dispatches
// "visit-load-error" so this script offers the way out. This covers what that catch cannot see: visit-page.mjs or one
// of its static imports (page code or the API under /api/) not arriving, or one of them throwing while it is
// evaluated, before the visit has drawn anything. After 10 seconds a slow visit says so and offers the same way out.
// Only user-initiated navigation: no automatic retry, no storage, no network, no other host, and no fragment, account,
// answer or arbitrary query carried into a retry. Pinned files and their verification are left untouched.
(() => {
  const waiting = () => document.querySelector('#screen [data-loading]');
  const recovery = () => {
    const screen = document.getElementById('screen');
    const google = document.body.dataset.mode === 'google';
    // Only a fixed example name is carried (the list in visit-pages.mjs; a classic script cannot import it).
    const asked = !google && new URLSearchParams(location.search).get('example');
    const example = ['sam', 'alex', 'jo', '1'].includes(asked) ? asked : '';
    // Never carry a fragment, account, answer or arbitrary query into a retry.
    const path = google ? '../google/?' : example ? '../visit/?example=' + example + '&' : '../visit/?';
    const actions = document.createElement('div');
    actions.className = 'actions';
    for (const [text, href] of [
      ['Try again', path + 'retry=' + Date.now()],
      ['Explore a fictional example', '../visit/?example=sam'],
      ['Back to home', '../'],
    ]) {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = text;
      actions.append(link);
    }
    screen.append(actions);
  };
  document.addEventListener('visit-load-error', recovery);
  let broken = false;
  const failed = () => {
    broken = true;
    const p = waiting();
    if (!p) return;
    p.parentNode.textContent = 'The visit could not load: a file did not arrive or did not run. Check your connection and try again.';
    recovery();
  };
  document.addEventListener('error', e => { if (e.target instanceof HTMLScriptElement && /\/js\/visit-page\.mjs/.test(e.target.src)) failed(); }, true);
  // Page code (js/, api.mjs among it) and the API, whether the site takes latest or pins an exact version (api/v0/v0.2/).
  addEventListener('error', e => { if (/\/(?:js|api\/(?:latest|v\d+\/v\d+\.\d+))\/[^/]+\.mjs/.test(e.filename || '')) failed(); });
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    const screen = document.getElementById('screen');
    if (screen && !screen.querySelector(':scope > :not(noscript)')) {
      const p = document.createElement('p');
      p.dataset.loading = '';
      p.textContent = screen.dataset.opening || 'Opening…';
      screen.prepend(p);
      if (broken) failed();
    }
    setTimeout(() => {
      const p = waiting();
      if (p) p.textContent = 'Still opening. On a slow connection this can take a minute.';
      if (p || document.querySelector('#screen [data-stage]')) recovery();
    }, 10000);
  };
  // Do not wait for the module graph to finish downloading before starting the slow-load timer.
  if (document.readyState === 'loading') {
    document.addEventListener('readystatechange', start, { once: true });
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else start();
})();
