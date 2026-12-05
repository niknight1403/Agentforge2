# DeepAgent Dot Computer: architecture and rollout

## Scope and current state

The DeepAgent project owns plans and chats and can hand off to a Villa. Its completion endpoint supplies the existing Workflow and Preview panels. Current preview serves confined project files rather than an arbitrary remote desktop or port. Project verification stages a copy and runs one bounded Docker invocation at a time; the MCP rootless Podman backend is deployment-owned and stdio-only. Neither is a session runner.

This initial backend slice adds only the admission policy and SQLite ledger. There are deliberately no HTTP command routes, no attached runtime, and no "running" state without a trusted worker outcome. Nothing is enabled in existing production or app UI.

## Architecture and order

1. **Worker and storage.** Separate service identity and rootless Podman; immutable preloaded image, verified cgroup v2 controllers and enforced CPU/RAM/PID limits, quota-backed owner/project workspace. Initial ceilings: 1 CPU, 1 GiB RAM, 128 PIDs, 512 MiB workspace, one active session per owner, 15 minutes idle and 60 minutes absolute lifetime. Bound temporary storage, inode count, logs and snapshot bytes too. Require a real runtime check; flags or declared limits alone are not evidence.
2. **Lifecycle and execution.** Keep authoritative SQLite state with a generation and one active session per owner, leased by the worker. Use its sequence to reject a late confirmation after pause/reset/restart; reconcile only worker-labeled resources. Stop/reap processes before releasing a lease. An unconfirmed cleanup quarantines the workspace and holds capacity. Pause stops processes and retains the workspace; restart is stop then start; reset and destroy require explicit confirmation. Snapshots are bounded immutable workspace copies, not container images. Retain the sandbox workspace while the active session runs; keep user-visible artifacts separately under their owner.
3. **Commands, files and artifacts.** Add authenticated project-scoped lifecycle, tree/read/write and command endpoints. Structured arguments, per-command deadline, separate bounded stdout/stderr and exit state. Shell, package install and development processes only inside the container; no host command fallback, no host runtime sockets, secrets or inherited environment. Default network disabled. For dependencies prefer a preloaded offline cache; a future approved broker can serve allowlisted package artifacts with auditable policy without generic network access. Exports must pin a verified immutable snapshot, enforce safe path/type/size, and never leak environment files. Generated applications cannot gain publication or external access from the preview.
4. **Preview, telemetry and agent loop.** Use a separate authenticated owner-scoped channel for command, file and metric events. The global event bus may carry anonymous-safe invalidation signals only, never terminal output, paths, credentials, or workspace IDs. Reconnect from cursor or fetch a scoped bounded snapshot. Preview a selected development port through a session-bound worker relay and isolated preview origin, without publishing arbitrary ports or forwarding Hub auth into the project. Provide sanitized public task plan/status; no hidden model reasoning. Use idempotent tool requests, local stderr/exit-code feedback and a bounded repair budget; no release or external publication from unsigned verification.
5. **UI and acceptance.** Add a Computer area to Web Studio and an Android tab alongside existing Workflow, Chat and Preview. Mobile-first Terminal/Dateien/Vorschau tabs, separate command/result and readable offline/error/expired states. Keep existing sandboxed iframe and restricted WebView. Before enabling: real rootless worker tests for cross-owner access, network isolation, disk/CPU/RAM/PID enforcement, kill/expiry, orphan cleanup/restart, port ownership and stream redaction, plus regular Hub, browser, Android emulator and artifact checks.

## Configuration and migration

The policy recognizes opt-in VF_DOT_COMPUTER_ENABLED=1 and VF_DOT_COMPUTER_IMAGE with an exact SHA-256 reference. Setting them does not create a worker or enable an endpoint. The worker must later supply process-local admission evidence; never accept it from a request, model, image or workspace. Required disk quotas and resource controls are measured at startup and checked before admitting jobs.

The future control service calls the idempotent ledger setup only after the DeepAgent project schema exists. Do not assign ownerless projects to a default tenant. Before adding project deletion or reassignment integration, require leased-workspace cleanup and reconcile tombstones without silently releasing capacity. Rollback initially leaves the feature disabled; later drain the dedicated worker before rolling back its routes. Docker project verification, MCP, signing and existing DeepAgent routes remain unchanged.

## CI runtime evidence

Dot Computer Rootless CI builds a static scratch fixture locally (no base-image pull) and runs it in actual rootless Podman on the existing standard GitHub runner. The fixture checks kernel-exposed cgroup CPU/RAM/PID limits, a read-only root, loopback-only network interfaces, and writes within a bounded temporary workspace. A second detached fixture must stop and be removed; a cleanup trap bounds the leftover-container path. The output is stored as a short CI artifact.

This is disposable tmpfs evidence, not proof of durable tenant storage quotas, production deployment, or a functioning command/preview API. Keep application admission disabled until a real worker also demonstrates persistent workspace quotas, TTL/reconciliation and owner-scoped access.

The additional disk-backed CI case uses two separately mounted, size-bounded ext4 images on the disposable runner. It checks that a second workspace cannot see the first workspace's fixture file, then replaces the first container and re-reads the exact file. This tests workspace isolation and persistence across container replacement, not persistence across CI runner replacement or production admission. CI mount setup uses the runner's existing admin access; the checked containers stay rootless.

## Worker adapter tranche

The internal Podman worker handles a previously reserved start or stop for an exact (owner, project, session UUID, generation). It verifies that the pre-provisioned volume is a distinct, quota-bounded filesystem and owned by the unprivileged worker identity; it never creates host mounts or starts on raw Hub paths. On start it uses a fixed init path from an approved immutable image and checks the in-container result before recording RUNNING. On stop it checks managed labels, removes the container, confirms absence and leaves the workspace. Ambiguous cleanup remains an error; no production traffic or HTTP terminal is wired to it. CI exercises this adapter using a static fixture across an actual quota-backed workspace. The installed real init, deployment-owned provisioning, cross-process lease and reconciliation are still prerequisites to enable routes.

## Owner-scoped status

GET /api/deep/projects/:id/computer returns a no-store presentation snapshot only to the project owner. The existing project completion and linked Villa Studio responses include the same snapshot for that owner without polling an additional endpoint. They expose only availability, a coarse reason and optionally the last *recorded* state/time; configuration paths, image identifiers, session handles and terminal data are excluded. Open mode and administrator access to other project reports do not grant computer status. Reading the status never creates a session or runs a command. The new Web and Android status panels explicitly report that the worker is disabled, unconfigured or disconnected and expose no start controls.

## Non-transferable worker leases

Each start/stop transition must be claimed by one trusted worker. The private lease stores a hash of an opaque token and binds owner, project, session, worker and generation. SQLite serializes claims and closes the lease atomically with its valid outcome. Heartbeats extend only a valid lease; timeouts and ambiguous failures quarantine the session and retain its slot, rather than automatically retrying a container operation. If the worker disappears after launching but before confirming, the old token cannot mark it running or hand control to a new worker. A bounded internal batch detects expired leases. Automated proof-of-absence and quarantined-workspace recovery remain required before production enablement.

Recovery claims are one-shot and only for the exact quarantined owner/project/session generation. A private, deployment-owned supervisor must first prove that the retired worker process cannot issue later Podman actions. The recovery worker checks matching managed container labels, removes that container if present, independently checks absence, and only then releases the quarantined slot. Any uncertain fencing or cleanup leaves the claim and slot held for operator reconciliation. CI exercises this path with a real test process that is reaped and a real orphaned rootless container; no production supervisor or HTTP recovery route is configured yet.

### Dedicated supervisor adapter

The systemd user adapter is restricted to the administrator-installed template at /etc/systemd/user/vf-dot-worker@.service. The unit instance derives solely from the validated session UUID and generation; the lease worker identity embeds the manager's InvocationID. Before requesting a stop it verifies the exact invocation, the dedicated user's cgroup, Restart=no, KillMode=control-group, and Delegate=no. It places a runtime mask on that exact instance, rejects a changed invocation, and accepts termination only if the mask remains, all unit PIDs are zero, and cgroup v2 reports no populated processes or the cgroup is gone. It never uses sudo or targets arbitrary units. The issuing launcher must never start a retired generation and must launch the worker and its side-effecting subprocesses under this supervisor. The development environment has no user service bus; this adapter is covered by contract tests but is not deployed or claimed live. Production enablement requires a real dedicated user service lifecycle and positive/negative runtime tests on the target.

The standard CI VM also runs a dedicated systemd user fixture with a worker and child process. The test rejects a wrong invocation ID, verifies that the exact target is inactive with an empty cgroup, and ensures the sibling generation stays running. It creates and removes only test units on the disposable VM. This does not install a service on the production Hub.

### Private dispatch inventory

The lease store can list a small batch of unclaimed start and stop transitions for a future deployment-owned dispatcher. The query checks current project ownership, excludes every previously claimed transition until its lease is cleared, and returns only the exact identifiers and generation the worker needs to claim it. An expired or quarantined lease is not a retry signal. Discovery does not grant authorization or launch a worker, and the worker still has to claim the exact transition atomically. There is no public dispatch route or production scheduler.

### Entwicklungsbereich, Projektgrenze und nächster Laufzeitschritt

Der Computer hat einen eigenen Bereich im Web-Studio und einen projektgebundenen Android-Tab.
Beide verwenden den vorhandenen eigentümergebundenen Status und können ihn neu abrufen. Ein
gespeicherter Zustand wird ausdrücklich nicht als Live-Signal behandelt. Die bestehende
isolierte Projektvorschau bleibt separat; keine Oberfläche zeigt freigeschaltete Terminal-,
Datei- oder Startfunktionen ohne eine angeschlossene Laufzeit.

Der interne Dispatch-Tick verbindet das auffindbare Start-/Stopp-Inventar mit dem privaten
Worker-Adapter. Er verarbeitet eine begrenzte Menge seriell, erwartet das bestätigte Ergebnis
für die exakte Generation und führt abgelaufene Leases nicht erneut aus. Die Rootless-CI-Fixture
verwendet diesen Tick für echten Container-Start und -Stopp. Sie startet keinen Produktionsdienst.

Die Projektlöschung prüft in derselben SQLite-Transaktion, ob noch ein Computer-Workspace
reserviert ist. Auch ein gestoppter oder pausierter Container kann ein persistentes Volume
haben. HTTP antwortet dann mit 409 und lässt Projekt, Verlauf und Anhänge unverändert.
Erst ein bestätigter privater Abschluss der Bereinigung hebt die Sperre auf.

Für den produktiven Computer fehlen weiter ein dediziert installierter Runner samt
Workspace-Provisionierung, die Live-Anbindung an den Hub, ein begrenztes Command-/Datei-Protokoll
und die Abnahme dieser Pfade auf der Zielumgebung. Diese Teillieferung startet nichts auf dem
Hub und ersetzt keine dieser Anforderungen durch Host-Ausführung.

### Private Laufzeitprüfung einer bestehenden Sitzung

Der separate Rootless-Worker kann eine laufende Sitzung jetzt zu einem bestimmten
Zeitpunkt prüfen. Er akzeptiert nur die exakte Eigentümer-, Projekt-, Sitzungs-
und Generationszuordnung. Er kontrolliert Rootless/cgroup v2, das begrenzte Volume
und den gestarteten Container, nutzt dessen unveränderliche Container-ID für
das feste Diagnoseprogramm und gleicht Container und Zuordnung danach erneut ab.
Gestoppte, ersetzte oder nicht verifizierbare Instanzen liefern keinen positiven
Nachweis. Es werden weder Benutzerdaten gelesen noch Sitzungszustände geändert.

Die Rootless-CI-Fixture prüft die Routine an einer echten privaten Testsitzung.
Der Nachweis ist keine dauerhafte Verbindung und kein öffentliches Signal. Für
die Live-Anbindung muss dieser Worker unter einer dedizierten Dienstidentität
mit begrenztem Volume und geprüftem Image installiert sein. Der Hub
veröffentlicht durch dieses Modul kein Terminal und keine Workspace-Dateien.
