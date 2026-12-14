// A time limit for taking back a kept sign-in at page load (v0.6). The drive store's resume() asks Google (userinfo)
// before it answers, and nothing else bounds it in time: on a slow or stalled connection a page that waits for it
// shows nothing useful. resumeWithin(resumeFn) waits at most `seconds` (default 8), then carries on as if nothing
// were kept. It stores nothing and asks Google nothing itself.
//
//   const back = await resumeWithin(opts => drive.resume(opts), { seconds: 8, onLate });
//
// v0.7: each call makes its own AbortController and passes { signal } to resumeFn. When the time runs out the signal
// is aborted (after resumeWithin has resolved null), so a resumeFn that honours it (the drive store's resume(), on G17
// v0.11.0) stops at once, takes nothing back and removes nothing. A resumeFn that ignores the signal behaves exactly as
// in v0.6: its late answer is ignored and a late success goes to onLate. The signal is never aborted when resumeFn
// answers in time, refuses or throws.
//
// - Resolves to what resumeFn resolves to, when that comes within the time.
// - Resolves to null ("no session") when the time runs out, when resumeFn rejects or throws, or when it resolves
//   undefined. It never rejects for any of these.
// - Its timer is cleared in every case: answered in time, refused, or timed out (clearTimeout is called once, after
//   the timer fired too, as detectDeviceLabel does).
// - A late answer is ignored: it never changes what resumeWithin resolved to. A late success must not sign anyone in.
//   If resumeFn resolves to a value other than null or undefined after the time ran out, onLate(value) is called
//   once, so the page can let go of it; an error in onLate is swallowed. A late rejection calls nothing.
//
// What the caller should do after a time-out with a resumeFn that ignores the signal (v0.6): treat the drive store
// whose resume() was running as gone. Never use it again: it is still busy with that resume() (one Google operation
// at a time), and if it later answers it holds a token in memory that the page never shows. Make a new drive store
// for whatever comes next (the silent autoSignIn(), or the Sign in button). Its first step clears this browser's kept
// sign-in (store.endSession()), so a late success in the old store is left with a token in memory only, which goes
// with the page. Do not call signOut() on the old store from onLate: it also removes the sign-in flag and turns
// Google's automatic sign-in off, which would undo a sign-in the person may have made in the meantime. The safest
// onLate is to drop the reference (and, at most, note it for the person or the tests).
// With the v0.7 drive store, which honours the signal, the template's site/js/visit.mjs waits briefly for the aborted
// resume() to settle and then reuses the same store; if it has not settled by then, it falls back to the rule above.
//
// Options:
//   seconds  how long to wait: a finite number above 0; more than MAX_RESUME_SECONDS (60) is cut to 60. Anything else
//            (0, a negative number, NaN, Infinity, a string) is refused with a RangeError, at once: a programming
//            mistake, not a slow network.
//   timers   { setTimeout, clearTimeout } for the tests (default: the global ones, looked up at the call).
//   onLate   called with a late success, as above.

export const RESUME_SECONDS = 8;
export const MAX_RESUME_SECONDS = 60;

export function resumeWithin(resumeFn, { seconds = RESUME_SECONDS, timers = globalThis, onLate = null } = {}) {
  if (typeof resumeFn !== 'function') throw new TypeError('resumeWithin needs a function that resumes the session.');
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    throw new RangeError('resumeWithin: seconds must be a finite number above 0.');
  }
  if (onLate !== null && typeof onLate !== 'function') throw new TypeError('resumeWithin: onLate must be a function.');
  const ms = Math.round(Math.min(seconds, MAX_RESUME_SECONDS) * 1000);
  return new Promise(resolve => {
    let settled = false;
    let timer;
    const finish = (value) => {
      if (settled) return false;
      settled = true;
      timers.clearTimeout(timer);
      resolve(value ?? null);
      return true;
    };
    const controller = new AbortController();
    timer = timers.setTimeout(() => {
      if (!finish(null)) return;
      try { controller.abort(); } catch { /* a listener of the resumeFn threw: the answer is already null */ }
    }, ms);
    let asked;
    try { asked = Promise.resolve(resumeFn({ signal: controller.signal })); } catch { asked = Promise.resolve(null); }
    asked.then(
      (value) => {
        if (finish(value)) return;
        // Late: the time ran out first. Never resolved again; the caller only hears of a late success.
        if (value !== null && value !== undefined && onLate) {
          try { onLate(value); } catch { /* the page's own clean-up failed: nothing more to do here */ }
        }
      },
      () => { finish(null); },
    );
  });
}
