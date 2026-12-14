// Google Identity Services, loaded only when the person chooses Google mode: a script element is added to the page
// at that moment, never at page load. The page's CSP allows this one address in script-src and nothing else outside
// the site. This is the only module that adds a script element (tests/static.test.mjs checks it).
export const GIS_URL = 'https://accounts.google.com/gsi/client';
let loading = null;

export function loadGis(doc = document) {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = doc.createElement('script');
    s.src = GIS_URL;
    s.async = true;
    s.id = 'gis-client';
    s.addEventListener('load', () => resolve());
    s.addEventListener('error', () => {
      loading = null;
      s.remove();
      reject(new Error('could not load Google sign-in (are you online?)'));
    });
    doc.head.append(s);
  });
  return loading;
}
