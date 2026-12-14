import { loadGis } from './gis.mjs';
import { liveOrigin } from './visit-config.mjs';
import { loadQuestions } from './questionnaire.mjs';
import { verifyRelease, preloadRelease } from './verify-release.mjs';

const screen = document.getElementById('screen');
const live = document.body.dataset.mode === 'google';
const google = live && location.origin === liveOrigin;
const label = document.createElement('p');
label.setAttribute('role', 'status');
label.dataset.stage = '';
const progress = document.createElement('progress');
progress.setAttribute('aria-label', 'Opening your health check');
progress.max = google ? 6 : 5;
screen.replaceChildren(label, progress);

// Count actual steps, never elapsed time. Keep the original error out of the UI.
let failure, completed = 0;
function stage(task, reason) {
  failure = reason;
  progress.value = completed++;
  label.textContent = 'Step ' + (progress.value + 1) + ' of ' + progress.max + ' · ' + task;
}

try {
  stage('Checking the release files…', 'We could not download or verify all the release files.');
  const release = await verifyRelease();
  stage('Loading verified libraries…', 'Your browser could not load the verified libraries.');
  await preloadRelease(document, release);
  if (google) stage('Preparing Google sign-in…', 'Google sign-in could not load.');
  if (document.body.dataset.mode === 'google' && location.origin === liveOrigin) await loadGis();
  stage('Loading Digital Me…', 'The visit interface could not load.');
  const { mountVisit } = await import('./visit.mjs');
  stage('Reading the questions…', 'The questionnaire could not load.');
  const questions = await loadQuestions();
  stage('Opening the visit…', 'The visit could not start.');
  await mountVisit(document, questions, live);
} catch {
  const status = document.getElementById('status');
  status.setAttribute('role', 'alert');
  status.textContent = failure;
  screen.inert = false;
  screen.textContent = 'Check your connection and try again. If this keeps happening, you can still explore a fictional example in the Design lab.';
  document.dispatchEvent(new Event('visit-load-error'));
}
