// Local reference renderer. The only data input is one Digital Me projection.
function mount(root, projection) {
  'use strict';
  if (projection?.version !== '1.0.0' || !projection.questions.length || !projection.visits.length) {
    throw Error('Invalid Digital Me projection.');
  }
  const { questions, visits } = projection;
  const sections = [...new Set(questions.map(q => q.section))];
  let visit = visits.length - 1, topic = sections[0], yaw = -0.25;
  const add = (parent, tag, className, text) => {
    const el = root.ownerDocument.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  };
  const button = (parent, text, action) => {
    const el = add(parent, 'button', '', text);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  };

  const view = add(root, 'div', 'portrait');
  const figure = add(view, 'div', 'figure');
  const stage = add(figure, 'div', 'stage');
  const canvas = add(stage, 'canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const markers = sections.map(name => {
    const b = button(stage, name, () => { topic = name; render(); });
    b.dataset.topic = name;
    return b;
  });
  const controls = add(figure, 'div', 'controls');
  const turn = angle => { yaw = angle; draw(); };
  button(controls, '↶', () => turn(yaw - Math.PI / 6)).setAttribute('aria-label', 'Rotate left');
  button(controls, 'Front view', () => turn(0));
  button(controls, '↷', () => turn(yaw + Math.PI / 6)).setAttribute('aria-label', 'Rotate right');
  add(figure, 'p', 'hint', 'Drag to turn. The markers group topics only.');
  if (!ctx) {
    controls.hidden = true;
    figure.classList.add('text-only');
    figure.lastChild.textContent = 'Choose a topic to read your answers.';
  }

  const panel = add(view, 'div', 'panel');
  const picker = add(panel, 'div', 'visits');
  const tabs = visits.map((row, i) => button(picker, row.label, () => { visit = i; render(); }));
  const summary = add(panel, 'div', 'summary');
  summary.setAttribute('aria-live', 'polite');
  summary.setAttribute('aria-atomic', 'true');
  function format(q, cell) {
    if (cell.state === 'missing') return 'Missing';
    if (cell.state !== 'value') return 'Withheld';
    const v = cell.value;
    if (q.type === 'choice') return q.options.find(o => o.value === v).label;
    if (q.type === 'boolean') return v ? 'Yes' : 'No';
    if (q.type === 'scale') return v + ' / ' + q.max;
    const unit = v === 1 ? q.unit.replace(/^glasses\b/, 'glass').replace(/^(hour|day|portion|unit|drink)s\b/, '$1') : q.unit;
    return v.toLocaleString('en-GB') + ' ' + unit;
  }
  function render() {
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(i === visit)));
    markers.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.topic === topic)));
    summary.replaceChildren();
    add(summary, 'h2', '', topic);
    const list = add(summary, 'dl');
    for (const q of questions.filter(q => q.section === topic)) {
      const cell = visits[visit].answers[q.id];
      const pair = add(list, 'div');
      add(pair, 'dt', '', q.text);
      const value = add(pair, 'dd');
      add(value, 'strong', '', format(q, cell));
      if (visit > 0) {
        const prior = visits[visit - 1];
        add(value, 'span', '', prior.label + ' · ' + format(q, prior.answers[q.id]));
      }
      if (cell.state === 'value' && (q.type === 'scale' || q.type === 'number')) {
        const bar = add(value, 'progress');
        bar.setAttribute('aria-hidden', 'true');
        bar.max = q.max;
        bar.value = cell.value;
      }
    }
    draw();
  }

  // Sample elliptical cross sections along a neutral standing pose. Each row is
  // [height from crown, lateral offset, half width, depth radius, forward offset].
  const cloud = [];
  function contours(rows, side) {
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      for (let y = a[0]; y < b[0]; y++) {
        const t = (y - a[0]) / (b[0] - a[0]);
        const [, x, w, d, z] = a.map((v, k) => v + t * (b[k] - v));
        const count = Math.ceil(2.4 * (w + d));
        for (let j = 0; j < count; j++) {
          const angle = (j + (y % 2) * 0.5) * 2 * Math.PI / count;
          const nx = Math.cos(angle), nz = Math.sin(angle);
          cloud.push([side * x + nx * w, y, z + nz * d, nx, nz]);
        }
      }
    }
  }
  contours([
    [0,0,2,2,0],[2,0,7,8,0],[6,0,10,12,0],[12,0,11,13,0],
    [19,0,10,12,1],[24,0,8,9,4],[28,0,5,5,7],[29,0,1,1,9]
  ], 0);
  contours([
    [18,0,7,7,-1],[31,0,7,8,-1],[35,0,14,10,0],[39,0,24,12,0],
    [46,0,24,15,0],[54,0,23,16,1],[68,0,19,13,0],[76,0,18,13,0],
    [91,0,22,15,-1],[100,0,22,14,-2],[106,0,12,9,-2],[109,0,2,2,-2]
  ], 0);
  for (const side of [-1, 1]) {
    contours([
      [38,22,3,5,0],[41,24,6,8,0],[48,26,7,9,0],[63,30,5,7,-2],
      [73,33,4,5,-3],[79,35,5,6,-2],[95,39,3,4,3],[101,40,3,5,5],
      [112,41,2,3,7],[115,42,1,1,8]
    ], side);
    contours([
      [90,11,9,12,-1],[101,12,11,14,-1],[112,13,10,12,0],[132,15,7,8,1],
      [141,15,6,7,2],[147,15,6,7,0],[155,16,7,9,-3],[164,17,6,7,-4],
      [182,18,4,5,-4],[188,18,5,6,-4],[191,19,5,11,1],[195,20,6,15,5],[198,20,5,14,5]
    ], side);
  }

  function draw() {
    if (!ctx || !canvas.clientWidth) return;
    const { width, height, left, top } = canvas.getBoundingClientRect();
    const ratio = Math.min(2, devicePixelRatio);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
    const cx = width / 2, cy = height / 2;
    const unit = Math.min(height / 222, width / 192);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    ctx.strokeStyle = '#81ddca44';
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 100 * unit, unit * 25 * i, unit * 3 * i, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#92f6db';
    for (const [x, y, z, nx, nz] of cloud) {
      const depth = (z * cos - x * sin);
      const facing = nz * cos - nx * sin;
      const k = unit * 460 / (460 - depth);
      const u = cx + (x * cos + z * sin) * k, v = cy + (y - 99) * k;
      const size = k * (0.46 + 0.14 * facing);
      ctx.globalAlpha = facing < 0 ? 0.19 : 0.52 + 0.34 * Math.abs(nx * cos + nz * sin);
      ctx.fillRect(u, v, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (const b of markers) {
      const r = b.getBoundingClientRect(), active = b.dataset.topic === topic;
      const y = r.top + r.height / 2 - top, isLeft = r.left - left < cx;
      const x = (isLeft ? r.right : r.left) - left;
      const end = cx + (isLeft ? -1 : 1) * 9 * unit;
      if (y < 0 || y > height || (isLeft ? x >= end : x <= end)) continue;
      ctx.strokeStyle = ctx.fillStyle = active ? '#ffc47f' : '#9ed6ce';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(end, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(end, y, active ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (active) {
        ctx.beginPath();
        ctx.arc(end, y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  let drag;
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = { id: e.pointerId, start: e.clientX, angle: yaw };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (drag?.id === e.pointerId) turn(drag.angle + (e.clientX - drag.start) * Math.PI * 2 / canvas.clientWidth);
  };
  canvas.onlostpointercapture = () => { drag = null; };
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  render();
  return () => {
    observer.disconnect();
    view.remove();
  };
}
