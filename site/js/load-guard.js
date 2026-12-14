// Load guard for the two visit pages (R3-01). A classic script, so it runs even when a module cannot.
// The visit's own catch in visit-page.mjs reports what fails after its modules have loaded. This covers what that
// catch cannot see: visit-page.mjs or one of its static imports not arriving (the module script fires "error"),
// or one of them throwing while it is evaluated, before the visit has drawn anything. Either way the screen used to
// keep "Opening the questionnaire…" for ever. On a slow connection the visit takes 10 to 15 seconds to open
// (51 small files, each checked), so after 10 seconds the waiting line says so instead of looking stuck.
// No storage, no network, no other host: it only writes one line into #screen while the visit has not replaced it.
(() => {
  const waiting = () => document.querySelector('#screen [data-loading]');
  const say = text => { const p = waiting(); if (p) p.textContent = text; };
  let broken = false;
  const failed = () => {
    broken = true;
    const p = waiting();
    if (p) p.parentNode.textContent = 'The visit could not load: a file did not arrive or did not run. Check your connection, then refresh to try again.';
  };
  document.addEventListener('error', e => { if (e.target instanceof HTMLScriptElement && /\/js\/visit-page\.mjs/.test(e.target.src)) failed(); }, true);
  // Page code (js/, api.mjs among it) and the API, whether the site takes latest or pins an exact version (api/v0/v0.2/).
  addEventListener('error', e => { if (/\/(?:js|api\/(?:latest|v\d+\/v\d+\.\d+))\/[^/]+\.mjs/.test(e.filename || '')) failed(); });
  const start = () => {
    const screen = document.getElementById('screen');
    if (screen && !screen.querySelector(':scope > :not(noscript)')) {
      const p = document.createElement('p');
      p.dataset.loading = '';
      p.textContent = screen.dataset.opening || 'Opening…';
      screen.prepend(p);
      if (broken) failed();
    }
    setTimeout(() => say('Still opening. On a slow connection this can take a minute.'), 10000);
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
