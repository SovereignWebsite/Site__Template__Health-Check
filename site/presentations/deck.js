// Slide decks (site/presentations/): keyboard, click and swipe navigation, a slide counter, a progress bar, speaker
// notes on N, and print. On a wide screen one slide shows at a time, scaled from its 1600 x 900 design; on a narrow
// screen (under 700px) the slides stay one long page and the controls scroll between them. No storage, no network.
(function () {
  'use strict';
  var doc = document, root = doc.documentElement;
  root.classList.add('js');
  var slides = Array.prototype.slice.call(doc.querySelectorAll('.slide'));
  if (!slides.length) return;
  var box = doc.querySelector('.slides');
  var count = doc.querySelector('[data-deck-count]');
  var bar = doc.querySelector('.progress span');
  var notesBtn = doc.querySelector('[data-deck-notes]');
  var wide = window.matchMedia('(min-width: 700px)');
  var i = 0;

  function fromHash() {
    var n = parseInt((location.hash || '').replace(/^#s?/, ''), 10);
    return n >= 1 && n <= slides.length ? n - 1 : 0;
  }
  function fit() {
    var s = slides[i];
    slides.forEach(function (el) { el.style.transform = ''; });
    if (!wide.matches) return;
    var w = box.clientWidth, h = box.clientHeight;
    var k = Math.min(w / 1600, h / 900) * 0.97;
    s.style.transform = 'translate(' + (-800 * k) + 'px,' + (-450 * k) + 'px) scale(' + k + ')';
  }
  function show(n, fromKey) {
    i = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach(function (el, k) {
      var on = k === i;
      el.classList.toggle('is-current', on);
      if (wide.matches) el.setAttribute('aria-hidden', on ? 'false' : 'true'); else el.removeAttribute('aria-hidden');
    });
    if (count) count.textContent = (i + 1) + ' / ' + slides.length;
    if (bar) bar.style.transform = 'scaleX(' + ((i + 1) / slides.length) + ')';
    var id = 's' + (i + 1);
    if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
    fit();
    if (!wide.matches && fromKey) slides[i].scrollIntoView({ block: 'start' });
  }
  function go(d) { show(i + d, true); }
  function toggleNotes() {
    var on = doc.body.classList.toggle('show-notes');
    if (notesBtn) notesBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  doc.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target && e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT') return;
    var k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && wide.matches)) { e.preventDefault(); go(1); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); go(-1); }
    else if (k === 'Home') { e.preventDefault(); show(0, true); }
    else if (k === 'End') { e.preventDefault(); show(slides.length - 1, true); }
    else if (k === 'n' || k === 'N') { toggleNotes(); }
  });
  var prev = doc.querySelector('[data-deck-prev]'), next = doc.querySelector('[data-deck-next]'), print = doc.querySelector('[data-deck-print]');
  if (prev) prev.addEventListener('click', function () { go(-1); });
  if (next) next.addEventListener('click', function () { go(1); });
  if (notesBtn) notesBtn.addEventListener('click', toggleNotes);
  if (print) print.addEventListener('click', function () { window.print(); });
  // A click on a slide moves on (a click on its left fifth goes back); links and buttons keep their own click.
  box.addEventListener('click', function (e) {
    if (!wide.matches || e.target.closest('a, button, .notes')) return;
    var r = box.getBoundingClientRect();
    go(e.clientX - r.left < r.width / 5 ? -1 : 1);
  });
  var x0 = null;
  box.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', function (e) {
    if (x0 === null || !wide.matches) return;
    var dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
  });
  window.addEventListener('resize', fit);
  window.addEventListener('hashchange', function () { if (fromHash() !== i) show(fromHash(), true); });
  if (wide.addEventListener) wide.addEventListener('change', function () { show(i); });
  window.addEventListener('beforeprint', function () { slides.forEach(function (el) { el.style.transform = ''; el.removeAttribute('aria-hidden'); }); });
  window.addEventListener('afterprint', function () { show(i); });
  show(fromHash(), true);
})();
