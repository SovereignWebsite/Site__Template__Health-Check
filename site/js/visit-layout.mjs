// The visit's left column (Dinis, 13 Dec 2026: "allow colapse and resise of left navigation column"): a toggle that
// collapses it to the step numbers, and a handle that resizes it by pointer or keyboard. The browser remembers the
// two layout preferences only (collapsed, width in pixels) under one key; nothing about the person or their answers.
export const LAYOUT_KEY = 'health.layout.v1';
export const NAV_MIN = 192, NAV_MAX = 448, NAV_DEFAULT = 248, NAV_STEP = 16;
const clamp = n => Math.min(NAV_MAX, Math.max(NAV_MIN, Math.round(n)));

export function readPrefs(storage) {
  try {
    const data = JSON.parse(storage?.getItem(LAYOUT_KEY) || 'null');
    return { collapsed: data?.collapsed === true, width: Number.isFinite(data?.width) ? clamp(data.width) : NAV_DEFAULT };
  } catch { return { collapsed: false, width: NAV_DEFAULT }; }
}
function writePrefs(storage, prefs) {
  try { storage?.setItem(LAYOUT_KEY, JSON.stringify({ collapsed: prefs.collapsed, width: prefs.width })); } catch { /* this page only */ }
}

export function mountLayout(doc) {
  const layout = doc.querySelector?.('.layout');
  const aside = layout?.querySelector('aside');
  if (!aside || layout.dataset.navReady) return;
  layout.dataset.navReady = '1';
  let storage = null;
  try { storage = doc.defaultView?.localStorage ?? null; } catch { storage = null; }
  const prefs = readPrefs(storage);
  aside.id ||= 'visit-nav';

  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = 'nav-toggle';
  toggle.setAttribute('aria-controls', aside.id);
  const icon = doc.createElement('span');
  icon.className = 'nav-toggle-icon';
  icon.setAttribute('aria-hidden', 'true');
  const label = doc.createElement('span');
  label.className = 'sr';
  toggle.append(icon, label);

  const handle = doc.createElement('div');
  handle.className = 'nav-resize';
  handle.tabIndex = 0;
  for (const [k, v] of Object.entries({ role: 'separator', 'aria-orientation': 'vertical', 'aria-controls': aside.id,
    'aria-label': 'Resize the visit navigation', 'aria-valuemin': NAV_MIN, 'aria-valuemax': NAV_MAX,
    title: 'Drag or use the arrow keys to resize. Double-click to reset.' })) handle.setAttribute(k, String(v));

  aside.prepend(toggle);
  aside.append(handle);

  function apply(save = true) {
    layout.classList.toggle('nav-collapsed', prefs.collapsed);
    layout.style.setProperty('--nav-w', prefs.width + 'px');
    toggle.setAttribute('aria-expanded', String(!prefs.collapsed));
    label.textContent = prefs.collapsed ? 'Expand the visit navigation' : 'Collapse the visit navigation';
    toggle.title = label.textContent;
    handle.setAttribute('aria-valuenow', String(prefs.width));
    handle.setAttribute('aria-valuetext', prefs.width + ' pixels wide');
    handle.hidden = prefs.collapsed;
    if (save) writePrefs(storage, prefs);
  }
  function resize(width) {
    prefs.collapsed = false;
    prefs.width = clamp(width);
    apply();
  }
  toggle.addEventListener('click', () => { prefs.collapsed = !prefs.collapsed; apply(); });
  handle.addEventListener('keydown', e => {
    const step = e.shiftKey ? NAV_STEP * 4 : NAV_STEP;
    const next = { ArrowLeft: prefs.width - step, ArrowRight: prefs.width + step, Home: NAV_MIN, End: NAV_MAX }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    resize(next);
  });
  handle.addEventListener('dblclick', () => resize(NAV_DEFAULT));
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture?.(e.pointerId);
    layout.classList.add('nav-resizing');
    const left = aside.getBoundingClientRect().left;
    const move = ev => {
      prefs.width = clamp(ev.clientX - left);
      apply(false);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      layout.classList.remove('nav-resizing');
      apply();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });

  // In the collapsed column each step and the End session button show only an icon; the title gives the tooltip,
  // and the visible text stays in the accessible name. The visit redraws these buttons, so name them on each change.
  const name = () => {
    for (const b of aside.querySelectorAll('#steps button, #session button')) {
      const text = [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      if (text && b.title !== text) b.title = text;
    }
  };
  if (doc.defaultView?.MutationObserver) new doc.defaultView.MutationObserver(name).observe(aside, { childList: true, subtree: true });
  name();
  apply(false);
}
