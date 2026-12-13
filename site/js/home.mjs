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
