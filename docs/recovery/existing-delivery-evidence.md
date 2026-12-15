# Existing delivery evidence (MiniTasks 17)

`node scripts/summarize-existing-delivery.mjs AUDIT_JSON EXPECTED_COMMIT [DOWNLOADED_ARCHIVE]` is a local read-only companion to the existing MiniTasks-17 preservation audit discussed in #354. It does not start a Villa, log in, send network requests, or modify any workflow gate. Older reports without the explicit existing-delivery scope and exact runtime revision are not comparable.

The report distinguishes **reachability**, **authentication**, **worker execution** and **delivery**. Auth and health are labelled as reported observations for the expected revision. A scheduler record is not a new worker execution: this column remains unverified. If a local archive is provided, the command measures bytes and SHA-256 independently from the claimed report. This confirms only byte identity of an existing delivery, not who produced it, freshness or production readiness. An existing artifact, including one with matching bytes, is never eligible for release through this command. Gate A and Gate B remain separate and unchanged.

Exit 0 means matching bytes for the scoped existing audit only. Exit 1 means missing or mismatching evidence, exit 2 invalid input. No raw blocker text, tokens, paths or filenames are emitted.
