# v0.6: in progress

Started 2026-12-14 as a byte copy of v0.5. Not released: no manifest.json yet, and its files may still change. The site runs it through /api/latest/. Pin v0.5 for code that must not change.
- **agentAccessDemo (cl-1.health.conductor, relaying cl-1.health.site).** New config key, default false: the rehearsal and examples show the agent access flow only when `agentAccess` or `agentAccessDemo` is true, so a site's demo never shows a feature its live site does not offer. The shared default stays false (review HC69-1); the template turns it on in site/js/api.mjs.
- **configLocked() (review HC69-2).** site-config.mjs exports `configLocked()`, so page glue can add its own settings only on a page not already locked. The template's own settings moved to site/js/site-settings.mjs.
