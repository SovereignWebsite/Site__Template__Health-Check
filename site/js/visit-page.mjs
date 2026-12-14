import { loadGis } from '../api/latest/gis.mjs';
import { liveOrigin } from './visit-config.mjs';
import { loadQuestions } from '../api/latest/questionnaire.mjs';
import { verifyRelease, preloadRelease } from '../api/latest/verify-release.mjs';

try {
  // The questions download alongside the G17 check rather than after it (a failure still lands in the catch below).
  const questionsLoad = loadQuestions();
  questionsLoad.catch(() => {});
  const release = await verifyRelease();
  await preloadRelease(document, release);
  if (document.body.dataset.mode === 'google' && location.origin === liveOrigin) await loadGis().catch(() => {
    document.getElementById('status').textContent = 'Google is unavailable. Try the sample or reload to sign in.';
  });
  // Marked for the build's modulepreload (tools/stamp-assets.mjs): the visit's modules download while G17 is checked;
  // none of them runs before this line, and G17's own files are preloaded with their manifest's integrity.
  const { mountVisit } = await import(/* preload */ './visit.mjs');
  const questions = await questionsLoad;
  mountVisit(document, questions, document.body.dataset.mode === 'google');
} catch {
  document.getElementById('screen').textContent = 'The visit could not load or a file did not pass its integrity check. Refresh to try again.';
}
