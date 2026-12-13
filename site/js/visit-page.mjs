import { loadGis } from './gis.mjs';
import { liveOrigin } from './visit-config.mjs';
import { loadQuestions } from './questionnaire.mjs';
import { verifyRelease, preloadRelease } from './verify-release.mjs';

try {
  const release = await verifyRelease();
  await preloadRelease(document, release);
  if (document.body.dataset.mode === 'google' && location.origin === liveOrigin) await loadGis().catch(() => {
    document.getElementById('status').textContent = 'Google is unavailable. Try the sample or reload to sign in.';
  });
  const { mountVisit } = await import('./visit.mjs');
  const questions = await loadQuestions();
  mountVisit(document, questions, document.body.dataset.mode === 'google');
} catch {
  document.getElementById('screen').textContent = 'The visit could not load or a file did not pass its integrity check. Refresh to try again.';
}
