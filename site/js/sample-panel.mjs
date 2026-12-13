// The test data panel on the visit start page: choose a sample profile, a date in the past and a series.
// It only builds controls; the visit decides what to do with the choices. Fictional test data only.
import { PROFILES } from './sample-profiles.mjs';

// h: the visit's element helper. button(label, fn, cls): the visit's guarded button. rehearsal: whether
// back-dating and series are offered (they stay in this tab). fill(level, n, unit) and series(options) act.
export function samplePanel({ h, button, rehearsal, fill, series }) {
  const field = (label, control) => h('label', { class: 'field' }, label, control);
  const select = (name, options, chosen) => h('select', { name },
    options.map(([value, text]) => h('option', { value, selected: String(value) === String(chosen) }, text)));
  const number = (name, min, max, value) => h('input', { type: 'number', name, min, max, step: 1, value, inputmode: 'numeric', autocomplete: 'off' });
  const profiles = chosen => select('profile', PROFILES.map(p => [p.level, p.level + ' · ' + p.name]), chosen);
  // Read a whole number from a control, falling back to its default when it is empty or out of range.
  const read = (control, fallback, min, max) => {
    const n = Number(control.value);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };

  const profile = profiles(4);
  const when = select('when', [['now', 'Now'], ['weeks', 'Weeks ago'], ['months', 'Months ago']], 'now');
  const ago = number('ago', 1, 120, 3);
  const one = h('fieldset', { class: 'sample-set' }, h('legend', {}, 'One check'),
    h('div', { class: 'sample-grid' }, field('Sample profile', profile),
      rehearsal && field('Date', when), rehearsal && field('Weeks or months ago', ago)),
    h('div', { class: 'actions' }, button('Fill with this profile', () => {
      const unit = rehearsal && when.value !== 'now' && when.value ? when.value : null;
      return fill(read(profile, 4, 1, 7), unit ? read(ago, 3, 1, 120) : 0, unit || 'weeks');
    }, 'secondary')));

  const from = profiles(2), to = profiles(6);
  const count = number('count', 2, 12, 6), every = number('every', 1, 12, 1);
  const spacing = select('spacing', [['weeks', 'Weeks'], ['months', 'Months']], 'months');
  const many = rehearsal && h('fieldset', { class: 'sample-set' }, h('legend', {}, 'Generate a series'),
    h('div', { class: 'sample-grid' }, field('Start profile', from), field('End profile', to),
      field('Number of checks', count), field('Every', every), field('Spacing', spacing)),
    h('p', { class: 'hint' }, 'Adds checks to History that move gradually from the start to the end profile. The last one is dated now.'),
    h('div', { class: 'actions' }, button('Generate series', () => series({
      from: read(from, 2, 1, 7), to: read(to, 6, 1, 7), count: read(count, 6, 2, 12), every: read(every, 1, 1, 12),
      unit: spacing.value === 'weeks' ? 'weeks' : 'months',
    }), 'secondary')));

  return h('details', { class: 'sample-tools' },
    h('summary', {}, 'Test data: sample profiles', rehearsal ? ' and past dates' : ''),
    h('p', { class: 'note' }, 'Fictional test data only. Profiles run from 1 (very poor habits) to 7 (excellent habits). They are not a health assessment.'),
    one, many,
    !rehearsal && h('p', { class: 'hint' }, 'Past dates and series are available in the offline rehearsal only.'));
}
