// The home page (Dinis, 13 Dec 2026: "make this home page as professional as possible"): static landing copy, with the
// same example results card as the Google visit's welcome. No Google script, no storage, no network: the card is drawn
// from the fictional samples in dashboard.mjs. Without JavaScript the static card in the page stays.
import { dashboard, heroOrder, samples } from './dashboard.mjs';

const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (value != null && value !== false) el.setAttribute(name, value === true ? '' : String(value));
  }
  el.append(...children.flat(Infinity).filter(v => v != null && v !== false));
  return el;
};

const slot = document.getElementById('example-results');
if (slot) {
  const card = dashboard(document, h, samples, true);
  card.id = 'example-results';
  slot.replaceWith(card);
  heroOrder(window, card, document.querySelector('.hero.split > .hero-next'));
}

// The screenshots are links without JavaScript. With it the controls switch
// the preview in place, and a native dialog returns focus on close.
const tour = document.querySelector('.walkthrough');
if (tour) {
  const shots = [...tour.querySelectorAll('figure')];
  const controls = [...tour.querySelectorAll('.tour-choices a')].map((a, i) => {
    const button = h('button', { type:'button', 'aria-pressed':String(i === 0), onclick: () => {
      shots.forEach((shot, n) => {
        shot.hidden = i !== n;
        controls[n].setAttribute('aria-pressed', String(i === n));
      });
    } }, a.textContent);
    a.replaceWith(button);
    return button;
  });

  const zoom = tour.querySelector('.tour-zoom');
  if (zoom?.showModal) {
    const close = zoom.querySelector('button');
    close.addEventListener('click', () => zoom.close());
    for (const shot of shots) {
      const link = shot.querySelector('a');
      link.setAttribute('aria-haspopup', 'dialog');
      link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        zoom.querySelector('h2').textContent = shot.querySelector('figcaption').textContent;
        zoom.querySelector('img')?.remove();
        zoom.append(shot.querySelector('img').cloneNode());
        zoom.showModal();
      });
    }
  }
}
