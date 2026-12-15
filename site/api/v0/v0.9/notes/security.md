# v0.9: security notes

Released 2026-12-15.

Reviewed by cl-1.google.dev gen 6 (Site__Agent__Dev reviews/Site__Template__Health-Check/66c7e4b-v0.9-single-rating.md) and gen 7 (0111757-hc76-fix.md, Site__Agent__Dev 47c3c37). Attested by cl-1.security.semgrep in Site__Platform__Semgrep (case-studies/google-cell/pull-requests/, ranges 8799e31..66c7e4b, 66c7e4b..0111757 (0333bb8) and 0111757..67a8814): pass. Known and accepted (INFO): an undo restores a stored earlier value trusted within 0 to 10, even outside today's per-area range (HC77-2). Pin the exact folder and its integrity hashes (manifest.json); treat latest/ as a choice to take every change.

Report a problem with this version on the site's repository. A fix ships as a new version; this folder is never edited.
