// B20 timeline hook (admin/timeline/): record this page's requests and loads in this browser only. Kept apart on purpose.
import { start as startTimeline, mark } from './timeline-recorder.mjs';
import { loadGis } from './api.mjs';
import { liveOrigin } from './visit-config.mjs';
import { loadQuestions } from './api.mjs';
import { verifyRelease, preloadRelease } from './api.mjs';

startTimeline(); // B20 timeline hook: before the page's first request
mark('visit page started');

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
  mark('loading step', progress.value + 1); // B20 timeline hook
}

try {
  // The questions download alongside the G17 check rather than after it (a failure still lands in the catch below).
  const questionsLoad = loadQuestions();
  questionsLoad.catch(() => {});
  stage('Checking the release files…', 'We could not download or verify all the release files.');
  const release = await verifyRelease();
  stage('Loading verified libraries…', 'Your browser could not load the verified libraries.');
  await preloadRelease(document, release);
  if (google) stage('Preparing Google sign-in…', 'Google sign-in could not load.');
  // Google's script failing to load is not fatal: the visit still opens, with the sample, and says why sign-in is missing.
  if (document.body.dataset.mode === 'google' && location.origin === liveOrigin) await loadGis().catch(() => {
    document.getElementById('status').textContent = 'Google is unavailable. Try the sample or reload to sign in.';
  });
  stage('Loading Digital Me…', 'The visit interface could not load.');
  // Marked for the build's modulepreload (tools/stamp-assets.mjs): the visit's modules download while G17 is checked;
  // none of them runs before this line, and G17's own files are preloaded with their manifest's integrity.
  const { mountVisit } = await import(/* preload */ './visit.mjs');
  stage('Reading the questions…', 'The questionnaire could not load.');
  const questions = await questionsLoad;
  stage('Opening the visit…', 'The visit could not start.');
  await mountVisit(document, questions, live, { mark }); // B20 timeline hook: the visit's own moments
  mark('visit opened'); // B20 timeline hook
} catch {
  mark('visit failed to open'); // B20 timeline hook
  const status = document.getElementById('status');
  status.setAttribute('role', 'alert');
  status.textContent = failure;
  screen.inert = false;
  screen.textContent = 'Check your connection and try again. If this keeps happening, you can still explore a fictional example.';
  document.dispatchEvent(new Event('visit-load-error'));
}
