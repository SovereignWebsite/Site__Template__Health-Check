// Classic script so a missing visit module or static dependency can still offer a way out.
// Only user-initiated navigation. Leave pinned files and their verification untouched.
(() => {
  const waiting = () => document.querySelector('#screen [data-loading]');
  const recovery = () => {
    const screen = document.getElementById('screen');
    const google = document.body.dataset.mode === 'google';
    const example = !google && new URLSearchParams(location.search).get('example') === '1';
    // Never carry a fragment, account, answer or arbitrary query into a retry.
    const path = google ? '../google/?' : example ? '../visit/?example=1&' : '../visit/?';
    const actions = document.createElement('div');
    actions.className = 'actions';
    for (const [text, href] of [
      ['Try again', path + 'retry=' + Date.now()],
      ['Explore a fictional example', '../designs/lab/?design=2'],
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
  addEventListener('error', e => { if (/\/js\/[^/]+\.mjs/.test(e.filename || '')) failed(); });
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
