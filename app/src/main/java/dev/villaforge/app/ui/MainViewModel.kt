package dev.villaforge.app.ui

import android.app.Application
import android.content.Intent
import dev.villaforge.app.net.HubConnection
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.villaforge.app.net.ChatMessage
import dev.villaforge.app.net.HubClient
import dev.villaforge.app.net.HubException
import dev.villaforge.app.core.DeepWorkspaceState
import kotlinx.coroutines.CancellationException
import java.io.IOException
import dev.villaforge.app.net.DeepProject
import dev.villaforge.app.net.DeepMessage
import dev.villaforge.app.net.DeepAttachment
import dev.villaforge.app.net.LlmRoute
import dev.villaforge.app.net.SseClient
import dev.villaforge.app.net.Villa
import dev.villaforge.app.net.VillaDetail
import dev.villaforge.app.net.VillaEvent
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class UiState(
    val serverUrl: String = HubClient.DEFAULT_BASE,
    val online: Boolean = false,
    val healthText: String = "verbinde …",
    /** Deep-Agent: Projekt-Verlauf. */
    val deepProjects: List<DeepProject> = emptyList(),
    /** Deep-Agent: aktuelles Projekt (0 = keins offen). */
    val deepActiveProject: DeepProject? = null,
    /** Deep-Agent: angefordertes Projekt waehrend des asynchronen Ladens. */
    val deepOpeningProjectId: Long? = null,
    val deepOpenError: String? = null,
    /** Deep-Agent: Nachrichten des aktiven Projekts. */
    val deepMessages: List<DeepMessage> = emptyList(),
    /** Deep-Agent: Live-Workspace (Gates, Vorschau, Admin-Werkzeuge). */
    val deepWorkspace: DeepWorkspaceState = DeepWorkspaceState(),
    /** Deep-Agent: noch nicht gesendete Anhaenge. */
    val deepPendingAttachments: List<DeepAttachment> = emptyList(),
    /** SSE-Verbindung zum Hub aktiv (Live-Ereignisse fließen). */
    val live: Boolean = false,
    /** Letzte Live-Ereignisse (neueste zuerst, begrenzt). */
    val events: List<VillaEvent> = emptyList(),
    /** Unix-ms des letzten erfolgreichen Datenabrufs (fuer Stand-Stempel). */
    val lastRefresh: Long = 0L,
    val villas: List<Villa> = emptyList(),
    /** Persistenter Einzelvilla-Fokus vom Scheduler (null = kein Fokus konfiguriert). */
    val focusVillaId: Long? = null,
    val detail: VillaDetail? = null,
    val messages: List<ChatMessage> = emptyList(),
    /** Aktueller Chat-Partner (Agent-ID), null = Root/Deep Agent. */
    val chatAgentId: Long? = null,
    val chatSending: Boolean = false,
    val chatRefreshing: Boolean = false,
    val routes: List<LlmRoute> = emptyList(),
    val busy: Boolean = false,
    val message: String = "",
    val error: String? = null,
    /** Hub-Statistik aus GET /api/stats, null bis geladen. */
    val stats: org.json.JSONObject? = null,
    /** Rat der Agenten: letzte Runden aus GET /api/villas/:id/council. */
    val council: org.json.JSONArray? = null,
    /** Rueckmeldung der Rat-Uebernahme (Bestaetigen-Knopf). */
    val councilNote: String? = null,
    /** Marktreife/Phasen der offenen Villa aus GET /api/villas/:id/product, null bis geladen. */
    val product: org.json.JSONObject? = null,
    /** true = Hub nicht erreichbar, angezeigte Daten stammen aus dem Offline-Cache. */
    val stale: Boolean = false,
    /** Hinterlegte Hub-Secrets (Namen) fuer die Diagnose. */
    val secrets: List<String> = emptyList(),
    /** Build-Status der offenen Villa (GET /build), null bis geladen. */
    val build: org.json.JSONObject? = null,
    /** Live-Vorschau-Info der offenen Villa (GET /preview), null bis geladen. */
    val preview: org.json.JSONObject? = null,
    val previewLoading: Boolean = false,
    val previewError: String? = null,
    val previewRevision: Long = 0,
    /** WAS/WARUM/WIE-Erklaerung der offenen Villa. */
    val explanation: org.json.JSONObject? = null,
    /** Letzte Agenten-Meldungen aller Agenten der offenen Villa (Aktivitaet). */
    val activity: List<dev.villaforge.app.net.ChatMessage>? = null,
    val activityLoading: Boolean = false,
    val activityError: String? = null,
    /** Analyse-Vorschlaege des Innovations-Scouts. */
    val proposals: org.json.JSONArray? = null,
    val proposalsLoading: Boolean = false,
    val proposalsError: String? = null,
    val proposalDecisionId: Long? = null,
    /** Villa-Evolution: Status der offenen Villa samt ihrer Vorschlaege. */
    val evolution: org.json.JSONObject? = null,
    /** Hub verlangt Anmeldung (HTTP 401 ohne gespeicherte Zugangsdaten): Login-Screen zeigen. */
    val needsLogin: Boolean = false,
    /** Ergebnis des Verbindungstests (Diagnose). */
    val connTest: List<String> = emptyList(),
    val connTestRunning: Boolean = false,
    /** Master-Agent: Verlauf des Master-Chats. */
    val masterMessages: List<dev.villaforge.app.net.ChatMessage> = emptyList(),
    val masterBusy: Boolean = false,
    val masterPending: Boolean = false,
    val masterError: String? = null,
    val masterSuggestions: org.json.JSONArray = org.json.JSONArray(),
    val masterStatus: org.json.JSONObject? = null,
    val masterLoaded: Boolean = false
)

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val client = HubClient(app)
    private val _state = MutableStateFlow(UiState(serverUrl = client.serverUrl))
    val state: StateFlow<UiState> = _state.asStateFlow()

    /** Live-Ereignisstrom des Hubs (SSE), mit automatischem Nachverbinden. */
    private var sse: SseClient? = null

    /** Debounce fuer SSE-getriebene Detail-Aktualisierung. */
    private var liveRefreshJob: Job? = null
    private var reconnectJob: Job? = null
    private val hubRequests = LatestRequest()
    private var streamGeneration = 0L
    private val villaOpenRequests = LatestRequest()
    private val chatSelectionRequests = LatestRequest()

    init {
        loadSnapshot()
        startEventStream()
        refreshAll()
    }

    /** Nach Netzwerk-Fehlern automatisch neu verbinden (45 s), bis der Hub wieder antwortet. */
    private fun scheduleReconnect() {
        reconnectJob?.cancel()
        reconnectJob = viewModelScope.launch {
            delay(45_000)
            if (!_state.value.online) refreshAll()
        }
    }

    /** Fuehrt den Verbindungstest aus und zeigt jede Stufe mit genauer Ursache. */
    fun runConnectionTest() = viewModelScope.launch {
        _state.update { it.copy(connTestRunning = true, connTest = listOf("Test laeuft ...")) }
        val lines = try { client.connectionTest() } catch (e: Exception) { listOf("Test-FEHLER: ${e.javaClass.simpleName}: ${e.message}") }
        _state.update { it.copy(connTestRunning = false, connTest = lines) }
    }

    /** Master-Agent: Verlauf einmalig laden (beim Oeffnen des Chatfensters). */
    fun loadMaster() = viewModelScope.launch {
        _state.update { it.copy(masterBusy = true, masterError = null) }
        try {
            val messages = client.masterHistory()
            val suggestions = client.masterSuggestions()
            val status = client.masterStatus()
            _state.update { it.copy(masterMessages = messages, masterSuggestions = suggestions, masterStatus = status, masterLoaded = true) }
        } catch (e: Exception) {
            _state.update { it.copy(masterError = "Master-Agent nicht erreichbar: ${e.message.orEmpty().take(180)}") }
        } finally { _state.update { it.copy(masterBusy = false) } }
    }

    /** Live-Katalog des Hubs laden. */
    fun loadCapabilities() = viewModelScope.launch {
        _state.update { it.copy(masterBusy = true, masterError = null) }
        try {
            val status = client.masterStatus()
            _state.update { it.copy(masterStatus = status, masterLoaded = true) }
        } catch (e: Exception) {
            _state.update { it.copy(masterError = "Funktionen nicht erreichbar: " + (e.message ?: "Hub offline")) }
        } finally { _state.update { it.copy(masterBusy = false) } }
    }

    /** Validierte, reversible Hub-Konfiguration. */
    fun updateCapability(type: String, args: org.json.JSONObject, confirmation: String = "") = viewModelScope.launch {
        if (_state.value.masterBusy) return@launch
        _state.update { it.copy(masterBusy = true, masterError = null, message = "") }
        try {
            client.masterAction(type, args, confirmation)
            val status = client.masterStatus()
            _state.update { it.copy(masterStatus = status, message = "Änderung gespeichert.") }
        } catch (e: Exception) {
            _state.update { it.copy(masterError = "Änderung fehlgeschlagen: " + (e.message ?: "unbekannt")) }
        } finally { _state.update { it.copy(masterBusy = false) } }
    }

    /* ---- Deep Agent: eigene App-Projekte (v1.37.0) ---- */

    /** Projekt-Verlauf laden. */
    fun loadDeepProjects() = viewModelScope.launch {
        val scope = deepAccessSequence
        try {
            val list = client.deepProjects()
            _state.update { if (deepAccessSequence == scope) it.copy(deepProjects = list) else it }
        } catch (e: Exception) { if (e is CancellationException) throw e }
    }

    /** Neues Projekt anlegen (neuer Deep Agent). */
    fun createDeepProject(idea: String, onCreated: (Long) -> Unit) = viewModelScope.launch {
        _state.update { it.copy(busy = true) }
        try {
            val res = client.deepCreateProject(idea)
            val id = res.optLong("id", 0)
            _state.update { it.copy(busy = false, deepPendingAttachments = emptyList()) }
            if (id > 0) { loadDeepProjects(); openDeepProject(id); onCreated(id) }
            else _state.update { it.copy(message = res.optString("error", "Projekt konnte nicht angelegt werden")) }
        } catch (e: Exception) {
            _state.update { it.copy(busy = false, message = e.message?.let { m -> "Fehler: $m" } ?: "Hub nicht erreichbar") }
        }
    }

    /** Projekt oeffnen: die Navigation darf niemals alte Projektdaten anzeigen. */
    private var requestedDeepProjectId: Long? = null
    private var deepOpenSequence = 0L
    private var deepAccessSequence = 0L
    private var deepWorkspaceSequence = 0L

    fun openDeepProject(id: Long) {
        requestedDeepProjectId = id
        val openSequence = ++deepOpenSequence
        ++deepWorkspaceSequence
        _state.update { it.copy(
            deepActiveProject = null,
            deepOpeningProjectId = id,
            deepOpenError = null,
            deepMessages = emptyList(),
            deepPendingAttachments = emptyList(),
            deepWorkspace = DeepWorkspaceState()
        ) }
        viewModelScope.launch {
            try {
                val (project, messages) = client.deepProjectDetail(id)
                // An older response must not replace the project selected afterward.
                if (requestedDeepProjectId != id || deepOpenSequence != openSequence) return@launch
                _state.update { current ->
                    if (requestedDeepProjectId != id || deepOpenSequence != openSequence) current else current.copy(
                        deepActiveProject = project,
                        deepOpeningProjectId = null,
                        deepOpenError = null,
                        deepMessages = messages
                    )
                }
                refreshDeepWorkspace(id)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (requestedDeepProjectId == id && deepOpenSequence == openSequence) _state.update { current ->
                    current.copy(deepOpenError = e.message?.take(180) ?: "Hub nicht erreichbar")
                }
            }
        }
    }

    /** Holt neue Chat-Nachrichten nach, ohne Eingabe-Anhänge oder Chat-Zustand zu löschen. */
    suspend fun refreshDeepMessages(id: Long) {
        if (_state.value.busy || _state.value.deepActiveProject?.id != id) return
        val openSequence = deepOpenSequence
        try {
            val (project, messages) = client.deepProjectDetail(id)
            _state.update { current ->
                if (deepOpenSequence != openSequence || current.deepActiveProject?.id != id || current.busy) current
                else {
                    val localOnly = current.deepMessages.filter { it.id == 0L }
                    current.copy(deepActiveProject = project, deepMessages = messages + localOnly)
                }
            }
        } catch (e: Exception) { if (e is CancellationException) throw e }
    }

    /** Startet die autonome Umsetzung und bleibt bewusst im Entwicklungs-Workspace. */
    fun developDeepProject(id: Long) = viewModelScope.launch {
        if (_state.value.busy) return@launch
        _state.update { it.copy(busy = true, message = "DeepAgent übergibt an Agentenpool, Tests und Build …") }
        try {
            val result = client.deepDevelopProject(id)
            val villaId = result.optLong("villaId", 0)
            if (villaId <= 0) throw IllegalStateException(result.optString("error", "Entwicklung noch nicht freigegeben"))
            _state.update { current ->
                val activeProject = current.deepActiveProject
                if (activeProject == null || activeProject.id != id) current
                else current.copy(
                    deepActiveProject = activeProject.copy(villaId = villaId),
                    message = result.optString("message", "Autonome Entwicklung gestartet. Live-Arbeitsplatz bleibt geöffnet.")
                )
            }
            loadDeepProjects()
            refreshDeepWorkspace(id)
        } catch (e: Exception) {
            _state.update { it.copy(message = "Entwicklungsstart fehlgeschlagen: ${e.message?.take(180) ?: "Hub nicht erreichbar"}") }
            refreshDeepWorkspace(id)
        } finally { _state.update { it.copy(busy = false) } }
    }

    /** Aktualisiert Projektabnahme und optionale Admin-Werkzeuge unabhängig. */
    suspend fun refreshDeepWorkspace(id: Long) {
        if (_state.value.deepActiveProject?.id != id) return
        val sequence = ++deepWorkspaceSequence
        fun update(transform: (DeepWorkspaceState) -> DeepWorkspaceState) {
            _state.update { current ->
                if (sequence == deepWorkspaceSequence && current.deepActiveProject?.id == id)
                    current.copy(deepWorkspace = transform(current.deepWorkspace))
                else current
            }
        }
        try {
            val completion = client.deepWorkspaceCompletion(id)
            update { it.completionLoaded(completion) }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            val httpCode = (e as? HubException)?.code
            update { it.completionFailed(e is IOException, httpCode) }
            return
        }
        if (sequence != deepWorkspaceSequence || _state.value.deepActiveProject?.id != id) return
        try {
            val inventory = client.deepRuntimeInventory()
            update { it.inventoryLoaded(inventory) }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            update { it.inventoryFailed((e as? HubException)?.code) }
        }
    }

    /** Besitz- und Servergrenzen gelten auch für noch laufende Antworten. */
    private fun clearDeepAccessState() {
        pendingChat = null
        villaOpenRequests.next()
        chatSelectionRequests.next()
        ++deepAccessSequence
        requestedDeepProjectId = null
        ++deepOpenSequence
        ++deepWorkspaceSequence
        _state.update {
            it.copy(deepProjects = emptyList(), deepActiveProject = null, deepOpeningProjectId = null,
                deepOpenError = null, deepMessages = emptyList(), deepPendingAttachments = emptyList(),
                deepWorkspace = DeepWorkspaceState())
        }
    }

    /** Entfernt ein einzelnes Deep-Projekt samt Verlauf und Uploads. */
    fun deleteDeepProject(id: Long) = viewModelScope.launch {
        try {
            client.deepDeleteProject(id)
            _state.update {
                it.copy(
                    deepProjects = it.deepProjects.filterNot { project -> project.id == id },
                    deepActiveProject = if (it.deepActiveProject?.id == id) null else it.deepActiveProject,
                    deepMessages = if (it.deepActiveProject?.id == id) emptyList() else it.deepMessages,
                    deepWorkspace = if (it.deepActiveProject?.id == id) DeepWorkspaceState() else it.deepWorkspace,
                    message = "Deep-Projekt gelöscht. Eine bereits übergebene Villa bleibt separat erhalten."
                )
            }
        } catch (e: Exception) {
            _state.update { it.copy(message = "Projekt konnte nicht gelöscht werden: ${e.message?.take(160) ?: "Hub nicht erreichbar"}") }
        }
    }

    /** Datei/Foto/Video hochladen und als Anhang vormerken. */
    fun addDeepAttachment(projectId: Long, name: String, mime: String, base64: String) = viewModelScope.launch {
        _state.update { it.copy(busy = true) }
        try {
            val res = client.deepUploadFile(projectId, name, mime, base64)
            val fileId = res.optLong("id", 0)
            if (fileId > 0) {
                _state.update { current ->
                    if (current.deepActiveProject?.id != projectId) current
                    else current.copy(deepPendingAttachments = current.deepPendingAttachments +
                        DeepAttachment(kind = "file", fileId = fileId, name = res.optString("name", name)))
                }
            } else _state.update { it.copy(message = res.optString("error", "Upload fehlgeschlagen")) }
        } catch (e: Exception) {
            _state.update { it.copy(message = "Upload fehlgeschlagen: ${'$'}{e.message}") }
        } finally {
            _state.update { it.copy(busy = false) }
        }
    }

    /** Foto/Video/Datei aus dem Android-Picker lesen und als Anhang hochladen. */
    fun addDeepAttachmentFromUri(context: android.content.Context, projectId: Long, uri: android.net.Uri) = viewModelScope.launch {
        _state.update { it.copy(busy = true, message = "Anhang wird geladen ...") }
        try {
            val resolver = context.contentResolver
            var name = "anhang"
            var mime = resolver.getType(uri) ?: "application/octet-stream"
            resolver.query(uri, null, null, null, null)?.use { c ->
                val idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (idx >= 0 && c.moveToFirst() && !c.isNull(idx)) name = c.getString(idx)
            }
            val bytes = withContext(Dispatchers.IO) {
                resolver.openInputStream(uri)?.use { it.readBytes() } ?: throw IllegalStateException("Datei nicht lesbar")
            }
            if (bytes.size > 12 * 1024 * 1024) throw IllegalStateException("Anhang zu gross (max. 12 MB)")
            val base64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
            val res = client.deepUploadFile(projectId, name, mime, base64)
            val fileId = res.optLong("id", 0)
            if (fileId > 0) {
                _state.update { current ->
                    if (current.deepActiveProject?.id != projectId) current
                    else current.copy(deepPendingAttachments = current.deepPendingAttachments +
                        DeepAttachment(kind = "file", fileId = fileId, name = res.optString("name", name)))
                }
            } else _state.update { it.copy(message = res.optString("error", "Upload fehlgeschlagen")) }
        } catch (e: Exception) {
            _state.update { it.copy(message = "Anhang fehlgeschlagen: " + (e.message ?: "unbekannt")) }
        } finally {
            _state.update { it.copy(busy = false) }
        }
    }

    /** Anhang vormerken ohne Upload (Repo/Link). */
    fun addDeepLink(kind: String, url: String) {
        if (url.isBlank()) return
        _state.update { it.copy(deepPendingAttachments = it.deepPendingAttachments + DeepAttachment(kind = kind, url = url)) }
    }

    /** Anhang aus der Vormerkung entfernen. */
    fun removeDeepAttachment(name: String, url: String) {
        _state.update { it.copy(deepPendingAttachments = it.deepPendingAttachments.filterNot { it.name == name && it.url == url }) }
    }

    /** Nachricht im Deep-Chat senden. */
    fun sendDeep(text: String) = viewModelScope.launch {
        if (_state.value.busy) return@launch
        val projectId = state.value.deepActiveProject?.id ?: return@launch
        val openSequence = deepOpenSequence
        val attachments = state.value.deepPendingAttachments
        val userMsg = DeepMessage(
            id = System.currentTimeMillis(),
            role = "user",
            content = text + (if (attachments.isEmpty()) "" else attachments.joinToString("") { "\n[Anhang: ${it.name.ifBlank { it.url }}]" }),
            createdAt = System.currentTimeMillis()
        )
        _state.update { it.copy(deepMessages = it.deepMessages + userMsg, deepPendingAttachments = emptyList(), busy = true) }
        try {
            val res = client.deepChat(projectId, text, attachments)
            val reply = DeepMessage(
                id = System.currentTimeMillis() + 1,
                role = "assistant",
                content = res.optString("reply", "(keine Antwort)"),
                createdAt = System.currentTimeMillis()
            )
            val developedVillaId = res.optJSONObject("development")?.optLong("villaId", 0L) ?: 0L
            _state.update { current ->
                val activeProject = current.deepActiveProject
                val updatedProject = if (activeProject != null && activeProject.id == projectId && developedVillaId > 0) {
                    activeProject.copy(villaId = developedVillaId)
                } else activeProject
                if (deepOpenSequence != openSequence || activeProject?.id != projectId) current.copy(busy = false)
                else current.copy(deepMessages = current.deepMessages + reply, deepActiveProject = updatedProject, busy = false)
            }
        } catch (e: Exception) {
            _state.update { current ->
                if (deepOpenSequence != openSequence || current.deepActiveProject?.id != projectId) current.copy(busy = false)
                else current.copy(busy = false, deepMessages = current.deepMessages + DeepMessage(
                    0, "assistant", "Fehler: ${e.message ?: "Hub nicht erreichbar"}", "", System.currentTimeMillis()))
            }
        }
        loadDeepProjects()
    }

    private var pendingMaster: Pair<String, String>? = null

    fun sendMaster(text: String) {
        if (_state.value.masterBusy || (text.isBlank() && pendingMaster == null)) return
        val request = pendingMaster ?: (text.trim() to java.util.UUID.randomUUID().toString()).also {
            pendingMaster = it
            _state.update { state -> state.copy(masterMessages = state.masterMessages + dev.villaforge.app.net.ChatMessage("user", it.first, System.currentTimeMillis())) }
        }
        _state.update { it.copy(masterBusy = true, masterPending = true, masterError = null) }
        viewModelScope.launch {
            try {
                var result = client.masterChat(request.first, request.second)
                repeat(15) {
                    if (result.optBoolean("pending")) {
                        delay(1500)
                        result = client.masterTurn(request.second)
                    }
                }
                if (result.optBoolean("pending")) throw IllegalStateException("Die Anfrage läuft noch. Status prüfen verfolgt dieselbe Anfrage weiter.")
                val messages = client.masterHistory()
                pendingMaster = null
                _state.update { it.copy(masterMessages = messages, masterPending = false, masterError = if (result.optBoolean("ok", true)) null else result.optString("answer")) }
                refreshAll()
                val suggestions = client.masterSuggestions()
                val status = client.masterStatus()
                _state.update { it.copy(masterSuggestions = suggestions, masterStatus = status) }
            } catch (e: Exception) {
                _state.update { it.copy(masterError = e.message ?: "Master-Anfrage fehlgeschlagen. Status prüfen.") }
            } finally { _state.update { it.copy(masterBusy = false) } }
        }
    }

    fun dismissMasterSuggestion(id: String) = viewModelScope.launch {
        try {
            client.dismissMasterSuggestion(id)
            _state.update { it.copy(masterSuggestions = client.masterSuggestions()) }
        } catch (e: Exception) { _state.update { it.copy(masterError = e.message) } }
    }

    /** Misst die Hub-Antwortzeit und meldet sie als Nachricht. */
    fun pingHub() = viewModelScope.launch {
        val ms = client.ping()
        _state.update { it.copy(message = if (ms != null) "Hub erreichbar · ${ms} ms" else "Hub nicht erreichbar") }
    }

    /** Laedt die Namen hinterlegter Hub-Secrets fuer die Diagnose. */
    fun refreshSecrets() = viewModelScope.launch {
        try {
            val arr = client.secrets()
            val names = (0 until arr.length()).map { i -> arr.getJSONObject(i).optString("name") }
            _state.update { it.copy(secrets = names) }
        } catch (_: Exception) { /* Diagnose ist optional */ }
    }

    /** Offline-Fallback: letzten bekannten Villenstand sofort anzeigen, bevor der Hub antwortet. */
    private fun loadSnapshot() {
        val cached = client.villasFromCache() ?: return
        _state.update { it.copy(villas = cached, stale = true, healthText = "verbinde … (zeige letzten Stand)") }
    }

    override fun onCleared() {
        sse?.stop()
        sse = null
        liveRefreshJob?.cancel()
        super.onCleared()
    }

    /** Verbindet den SSE-Strom (neu), sofern noch nicht verbunden. */
    private fun startEventStream() {
        val generation = ++streamGeneration
        sse?.stop()
        _state.update { it.copy(live = false) }
        val stream = SseClient(
            urlProvider = { client.baseUrl },
            tokenProvider = { client.apiToken },
            scope = viewModelScope,
            onEvent = { event -> viewModelScope.launch {
                if (streamGeneration == generation) onLiveEvent(event)
            } },
            onConnectionChange = { connected ->
                viewModelScope.launch {
                    if (streamGeneration == generation) _state.update { it.copy(live = connected) }
                }
            }
        )
        sse = stream
        stream.start()
    }

    /**
     * Ein Live-Event ist eingetroffen: im Feed sammeln und, wenn es die
     * aktuell offene Villa betrifft, deren Detail-Datensaetze kurz darauf
     * frisch laden (debounced, damit ein Durchlauf mit vielen Events die
     * API nicht flutet).
     */
    private fun onLiveEvent(event: VillaEvent) {
        _state.update { it.copy(events = (listOf(event) + it.events).take(MAX_EVENTS)) }
        val openVilla = _state.value.detail?.villa?.id
        if (openVilla != null && (event.villaId == null || event.villaId == openVilla)) {
            liveRefreshJob?.cancel()
            liveRefreshJob = viewModelScope.launch {
                delay(1_200)
                refreshDetailSilently()
            }
        }
    }

    /** Wie refreshDetail(), aber ohne den busy-Indikator (im Hintergrund). */
    private fun refreshDetailSilently() {
        viewModelScope.launch {
            try {
                val detail = _state.value.detail ?: return@launch
                val refreshed = client.villaDetail(detail.villa.id)
                val prod = fetchProduct(detail.villa.id)
                _state.update { if (it.detail?.villa?.id == detail.villa.id) it.copy(detail = refreshed, product = prod) else it }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Hintergrund-Aktualisierung darf nie abbrechen.
            }
        }
    }

    private var foregroundRequests = 0

    private fun run(clearError: Boolean = true, block: suspend () -> Unit) {
        viewModelScope.launch {
            foregroundRequests += 1
            _state.update { it.copy(busy = true, error = if (clearError) null else it.error) }
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: dev.villaforge.app.net.HubException) {
                if (e.code == 401) {
                    _state.update { it.copy(online = false, stale = true, needsLogin = true, error = null, healthText = "Anmeldung erforderlich") }
                } else {
                    _state.update { it.copy(error = e.message ?: "Unbekannter Fehler") }
                }
            } catch (e: Exception) {
                val reason = "${e.javaClass.simpleName}: ${e.message ?: "unbekannt"}"
                _state.update { it.copy(error = "Hub nicht erreichbar ($reason)", healthText = "Fehler: ${e.javaClass.simpleName}") }
                scheduleReconnect()
            } finally {
                foregroundRequests -= 1
                _state.update { it.copy(busy = foregroundRequests > 0) }
            }
        }
    }

    fun refreshAll() {
        val request = hubRequests.next()
        reconnectJob?.cancel()
        run {
            try {
                val health = client.health()
                val villas = client.villas()
                val routes = client.routes()
                val scheduler = optionalStatus { client.schedulerStatus() }
                val hubStats = optionalStatus { client.stats() }
                if (!hubRequests.isCurrent(request)) return@run
                _state.update {
                    it.copy(
                        online = true, needsLogin = false, stale = false, error = null,
                        healthText = "Hub online · ${health.optInt("routes")} Routen · v${health.optString("version")}",
                        stats = hubStats, villas = villas,
                        focusVillaId = scheduler?.optLong("focusVillaId")?.takeIf { id -> id > 0L },
                        routes = routes, lastRefresh = System.currentTimeMillis()
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!hubRequests.isCurrent(request)) return@run
                _state.update { it.copy(online = false, stale = true, healthText = "Hub nicht erreichbar") }
                if (e is HubException && HubConnection.shouldRetry(e.code)) scheduleReconnect()
                throw e
            }
        }
    }

    private suspend fun <T> optionalStatus(read: suspend () -> T): T? = try {
        read()
    } catch (e: CancellationException) {
        throw e
    } catch (e: HubException) {
        if (e.code == 401) throw e
        null
    } catch (_: Exception) {
        null
    }

    /** Laedt die letzten Rat-Runden der Villa in den Zustand. */
    fun refreshCouncil(villaId: Long) = run {
        val council = client.council(villaId)
        _state.update { it.copy(council = council) }
    }

    /** Beruft eine neue Rat-Runde ein und laedt die Runden danach neu. */
    fun triggerCouncil(villaId: Long) = run {
        client.councilTrigger(villaId)
        val council = client.council(villaId)
        _state.update { it.copy(council = council) }
    }

    /** Uebernimmt die Ratsvorschlaege per Bestaetigung als Aufgaben der Villa. */
    fun adoptCouncil(villaId: Long, roundId: Long = 0L) = run {
        val res = client.councilAdopt(villaId, roundId)
        val added = res.optInt("added", 0)
        val note = if (added > 0) "$added Ratsvorschlaege als Aufgaben uebernommen"
            else "Ratsvorschlaege bereits im Aufgabenplan"
        _state.update { it.copy(councilNote = note, error = null) }
        refreshCouncil(villaId)
    }

    /** Meldet mit E-Mail und Passwort am Hub an, verbindet SSE neu und laedt alles. */
    fun login(email: String, password: String) = run {
        try {
            client.login(email, password)
        } catch (e: dev.villaforge.app.net.HubException) {
            throw Exception(if (e.code == 401 || e.code == 403) "E-Mail oder Passwort falsch." else e.message)
        }
        clearDeepAccessState()
        _state.update { it.copy(message = "Angemeldet als ${email.trim()}", error = null, needsLogin = false) }
        loadDeepProjects()
        startEventStream()
        refreshAll()
    }

    fun logout() {
        hubRequests.next()
        reconnectJob?.cancel()
        ++streamGeneration
        sse?.stop()
        client.logout()
        clearDeepAccessState()
        _state.value = UiState(serverUrl = client.serverUrl, needsLogin = true, healthText = "Abgemeldet")
    }

    val loggedInEmail: String get() = client.loginEmail

    /** Speichert den optionalen Hub-Token und verbindet SSE neu. */
    fun saveApiToken(token: String) {
        client.apiToken = token
        clearDeepAccessState()
        loadDeepProjects()
        startEventStream()
        refreshAll()
    }

    fun saveServerUrl(url: String) {
        val base = HubConnection.normalize(url)
        if (base == null) {
            _state.update { it.copy(error = "Bitte eine gültige Hub-Adresse ohne Zugangsdaten eingeben.") }
            return
        }
        if (base == client.baseUrl) {
            startEventStream()
            refreshAll()
            return
        }
        client.selectHub(base)
        // Drop the complete navigation stack and its drafts before opening a different profile.
        val app = getApplication<Application>()
        app.startActivity(Intent(app, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        })
    }

    fun createVilla(name: String, idea: String, agentCount: Int, sourcePath: String = "", onCreated: (Long) -> Unit) = run {
        val id = client.createVilla(name.ifBlank { "Neue Villa" }, idea, agentCount, sourcePath)
        val note = if (sourcePath.isBlank()) "Villa #$id erstellt – Chat geöffnet"
        else "Villa #$id erstellt, Projekt analysiert – Chat geöffnet"
        _state.update { it.copy(message = note) }
        refreshAll()
        onCreated(id)
    }

    /** Laesst die Agenten das hinterlegte Projekt erneut untersuchen. */
    fun analyze() = run {
        val detail = _state.value.detail ?: return@run
        if (detail.villa.sourcePath.isBlank()) {
            _state.update { it.copy(error = "Kein Quellprojekt hinterlegt. Erst unter Quelle einen Pfad speichern.") }
            return@run
        }
        client.analyze(detail.villa.id)
        _state.update { it.copy(message = "Analyse läuft …") }
        kotlinx.coroutines.delay(6000)
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed, message = "Analyse abgeschlossen") }
    }

    fun setSource(path: String) = run {
        val detail = _state.value.detail ?: return@run
        client.setSource(detail.villa.id, path)
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed, message = "Quellprojekt gespeichert") }
    }

    fun openVilla(id: Long) = run {
        val request = villaOpenRequests.next()
        val access = deepAccessSequence
        val detail = client.villaDetail(id)
        val rootId = detail.agents.firstOrNull { it.isRoot }?.id ?: detail.agents.firstOrNull()?.id
        val msgs = client.messages(id, rootId)
        val prod = fetchProduct(id)
        val build = fetchBuild(id)
        val preview = fetchPreview(id)
        if (access != deepAccessSequence || !villaOpenRequests.isCurrent(request)) return@run
        chatSelectionRequests.next()
        _state.update {
            it.copy(detail = detail, messages = msgs, product = prod, chatAgentId = rootId, build = build, preview = preview,
                previewLoading = false, previewError = null, previewRevision = 0, activity = null,
                activityLoading = false, activityError = null, explanation = null)
        }
    }

    /** Wechselt den Chat-Partner und laedt dessen Verlauf nach. */
    fun selectChatAgent(agentId: Long) = run {
        val detail = _state.value.detail ?: return@run
        if (detail.agents.none { it.id == agentId }) return@run
        val request = chatSelectionRequests.next()
        val access = deepAccessSequence
        val villaId = detail.villa.id
        _state.update { it.copy(chatAgentId = agentId, messages = emptyList()) }
        val msgs = client.messages(villaId, agentId)
        _state.update {
            if (access == deepAccessSequence && chatSelectionRequests.isCurrent(request) &&
                it.detail?.villa?.id == villaId && it.chatAgentId == agentId) it.copy(messages = msgs) else it
        }
    }

    private data class PendingChat(val villaId: Long, val agentId: Long?, val draft: String, val requestId: String)
    private var pendingChat: PendingChat? = null

    fun refreshChat() {
        val current = _state.value
        val villaId = current.detail?.villa?.id ?: return
        val agentId = current.chatAgentId
        val access = deepAccessSequence
        val selection = chatSelectionRequests.current
        if (current.chatRefreshing || current.chatSending) return
        _state.update { it.copy(chatRefreshing = true) }
        run {
            try {
                val messages = client.messages(villaId, agentId)
                _state.update {
                    if (access == deepAccessSequence && chatSelectionRequests.isCurrent(selection) &&
                        it.detail?.villa?.id == villaId && it.chatAgentId == agentId)
                        it.copy(messages = messages) else it
                }
            } finally {
                _state.update { it.copy(chatRefreshing = false) }
            }
        }
    }

    fun sendChat(message: String, onSent: () -> Unit = {}) {
        val current = _state.value
        val detail = current.detail ?: return
        val text = message.trim()
        if (current.chatSending || text.isEmpty()) return
        val villaId = detail.villa.id
        val targetId = current.chatAgentId ?: detail.agents.firstOrNull { it.isRoot }?.id ?: detail.agents.firstOrNull()?.id
        val access = deepAccessSequence
        if (pendingChat?.let { it.villaId == villaId && it.agentId == targetId && it.draft == text } != true) {
            pendingChat = PendingChat(villaId, targetId, text, java.util.UUID.randomUUID().toString())
        }
        val requestId = pendingChat?.requestId ?: return
        _state.update { it.copy(chatSending = true, message = "Deep Agent arbeitet …") }
        run {
            try {
                val reply = client.chat(villaId, targetId, text, requestId)
                if (access != deepAccessSequence) return@run
                pendingChat = null
                onSent()
                _state.update {
                    if (access == deepAccessSequence && it.detail?.villa?.id == villaId && it.chatAgentId == current.chatAgentId) {
                        it.copy(message = "Antwort über ${reply.route}${if (reply.offline) " (Offline-Planer)" else ""}")
                    } else it
                }
                val msgs = client.messages(villaId, targetId)
                _state.update {
                    if (access == deepAccessSequence && it.detail?.villa?.id == villaId && it.chatAgentId == current.chatAgentId) it.copy(messages = msgs) else it
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (access != deepAccessSequence) return@run
                val errorBody = if (e is HubException) runCatching { org.json.JSONObject(e.detail) }.getOrNull() else null
                val stored = errorBody?.optBoolean("messageStored") == true
                val pending = errorBody?.optString("code") == "CHAT_RESPONSE_PENDING"
                if (stored) {
                    pendingChat = null
                    onSent()
                    val msgs = try { client.messages(villaId, targetId) }
                    catch (cancelled: CancellationException) { throw cancelled }
                    catch (_: Exception) { null }
                    _state.update {
                        if (access == deepAccessSequence && it.detail?.villa?.id == villaId && it.chatAgentId == current.chatAgentId && msgs != null) {
                            it.copy(messages = msgs)
                        } else it
                    }
                }
                _state.update {
                    if (it.detail?.villa?.id != villaId) it else it.copy(
                        message = when {
                            pending -> "Nachricht gespeichert. Aktualisiere den Verlauf für die Antwort."
                            stored -> "Nachricht gespeichert. Es kam keine Modellantwort."
                            else -> "Sendeergebnis unklar. Erneutes Senden desselben Entwurfs nutzt dieselbe Sende-ID."
                        }
                    )
                }
                if (!pending) throw e
            } finally {
                _state.update { it.copy(chatSending = false) }
            }
        }
    }

    fun orchestrate() = run {
        val detail = _state.value.detail ?: return@run
        client.orchestrate(detail.villa.id)
        _state.update { it.copy(message = "Entwicklung gestartet") }
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed) }
    }

    fun stop() = run {
        val detail = _state.value.detail ?: return@run
        client.stop(detail.villa.id)
        _state.update { it.copy(message = "Stopp angefordert") }
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed) }
    }

    /* Quality-Layer v2 (2026-10-19, Nutzerdirektive): Villen einzeln starten
     * und stoppen — direkt aus der Villen-Liste, ohne den Umweg ueber das
     * Projekt-Detail. Der Fokus-Scheduler des Hubs (1 Slot) arbeitet danach
     * jede gestartete Villa projektweise ab. */
    fun startVilla(id: Long) = run {
        client.orchestrate(id)
        _state.update { it.copy(message = "Villa gestartet — der Fokus-Scheduler nimmt sie in die Reihe.") }
        refreshAll()
    }

    fun stopVilla(id: Long) = run {
        client.stop(id)
        _state.update { it.copy(message = "Villa gestoppt.") }
        refreshAll()
    }

    /** Einzellne FAILED-Aufgabe zurueck in die Warteschlange und Lauf fortsetzen. */
    fun retryTask(taskId: Long) = run {
        val detail = _state.value.detail ?: return@run
        client.retryTask(detail.villa.id, taskId)
        _state.update { it.copy(message = "Aufgabe erneut gestartet") }
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed) }
    }

    /** Alle gescheiterten Aufgaben der Villa erneut starten. */
    fun retryFailed() = run {
        val detail = _state.value.detail ?: return@run
        val res = client.retryFailed(detail.villa.id)
        val n = res.optInt("requeued", 0)
        _state.update { it.copy(message = if (n > 0) "$n Aufgabe(n) erneut gestartet" else "Keine fehlgeschlagenen Aufgaben") }
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed) }
    }

    /** Loescht die offene Villa mitsamt allen Daten und kehrt zur Liste zurueck. */
    fun delete() = run {
        val detail = _state.value.detail ?: return@run
        client.deleteVilla(detail.villa.id)
        val villas = client.villas()
        _state.update { it.copy(detail = null, messages = emptyList(), villas = villas, message = "Villa gelöscht") }
    }

    /** Benennt die offene Villa um bzw. aktualisiert die Idee (PATCH). */
    fun editVilla(name: String, idea: String) = run {
        val detail = _state.value.detail ?: return@run
        client.patchVilla(detail.villa.id, name, idea)
        val refreshed = client.villaDetail(detail.villa.id)
        _state.update { it.copy(detail = refreshed, message = "Villa aktualisiert") }
    }

    /** Exportiert die offene Villa als JSON-Text (zum Teilen/Speichern). */
    fun export(onReady: (String) -> Unit) = run {
        val detail = _state.value.detail ?: return@run
        val json = client.exportVilla(detail.villa.id)
        onReady(json)
        _state.update { it.copy(message = "Export bereit") }
    }

    /* Sprint 33: bei Verbindungsfehler den letzten Detail-Snapshot zeigen. */
    fun refreshDetail() = run {
        val detail = _state.value.detail ?: return@run
        var fromCache = false
        val refreshed = try {
            client.villaDetail(detail.villa.id)
        } catch (e: Exception) {
            fromCache = true
            client.villaDetailFromCache(detail.villa.id)
        }
        if (refreshed != null) {
            val prod = if (fromCache) _state.value.product else fetchProduct(detail.villa.id)
            _state.update { it.copy(detail = refreshed, product = prod, stale = fromCache) }
        }
    }

    /** Build-Status laden; Fehler sind unkritisch (Karte zeigt 'nicht gebaut'). */
    private suspend fun fetchBuild(id: Long): org.json.JSONObject? =
        try { client.buildStatus(id) } catch (e: Exception) { null }

    /** Live-Vorschau-Info laden; Fehler sind unkritisch. */
    private suspend fun fetchPreview(id: Long): org.json.JSONObject? =
        try { client.previewInfo(id) } catch (e: Exception) { null }

    /** Autorisierungs-Header fuer Downloads (DownloadManager/WebView). */
    fun authHeader(): String? = client.authHeaderValue()

    fun deepPreviewUrl(projectId: Long, entry: String): String = client.deepPreviewUrl(projectId, entry)

    /** Live-Ansicht: URL mit Auth-Header laden (WebView-Ressource). */
    fun villaPreviewUrl(villaId: Long, path: String): String? = client.villaPreviewUrl(villaId, path)

    fun isVillaPreviewResource(villaId: Long, url: String): Boolean = client.isVillaPreviewResource(villaId, url)

    fun previewResource(villaId: Long, url: String): android.webkit.WebResourceResponse? =
        client.webResource(villaId, url)

    fun refreshPreview(reloadPage: Boolean = false) {
        val id = _state.value.detail?.villa?.id ?: return
        if (_state.value.previewLoading) return
        _state.update { it.copy(previewLoading = true, previewError = null) }
        viewModelScope.launch {
            try {
                val preview = client.previewInfo(id)
                _state.update {
                    if (it.detail?.villa?.id != id) it
                    else it.copy(preview = preview, previewRevision = if (reloadPage) it.previewRevision + 1 else it.previewRevision)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.update {
                    if (it.detail?.villa?.id != id) it else it.copy(previewError = "Live-Vorschau konnte nicht geprüft werden.")
                }
            } finally {
                _state.update { if (it.detail?.villa?.id == id) it.copy(previewLoading = false) else it }
            }
        }
    }

    /** Aktivitaet laden: letzte Meldungen aller Agenten der offenen Villa. */
    fun refreshActivity() {
        val id = _state.value.detail?.villa?.id ?: return
        if (_state.value.activityLoading) return
        _state.update { it.copy(activityLoading = true, activityError = null) }
        viewModelScope.launch {
            try {
                val msgs = client.messages(id, null)
                _state.update { if (it.detail?.villa?.id == id) it.copy(activity = msgs) else it }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.update {
                    if (it.detail?.villa?.id != id) it else it.copy(activityError = "Aktivitätsverlauf konnte nicht geladen werden.")
                }
            } finally {
                _state.update { if (it.detail?.villa?.id == id) it.copy(activityLoading = false) else it }
            }
        }
    }

    /** WAS/WARUM/WIE-Erklaerung der offenen Villa anfordern. */
    fun explain() = run {
        val detail = _state.value.detail ?: return@run
        val ex = client.explain(detail.villa.id)
        _state.update { if (it.detail?.villa?.id == detail.villa.id) it.copy(explanation = ex) else it }
    }

    /** Vorschläge aus der persistenten Scout-Inbox laden. */
    fun refreshProposals() {
        if (_state.value.proposalsLoading) return
        _state.update { it.copy(proposalsLoading = true, proposalsError = null) }
        run(clearError = false) {
            try {
                val proposals = client.proposals()
                _state.update { it.copy(proposals = proposals) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: HubException) {
                _state.update { it.copy(proposalsError = if (e.code == 403)
                    "Für Scout-Vorschläge ist ein Administratorkonto erforderlich."
                else "Vorschläge konnten nicht geladen werden (HTTP ${e.code}).") }
                if (e.code == 401) throw e
            } catch (e: Exception) {
                _state.update { it.copy(proposalsError = "Vorschläge konnten nicht geladen werden. Erneut versuchen.") }
            } finally {
                _state.update { it.copy(proposalsLoading = false) }
            }
        }
    }

    /** Scout anstossen: Villa analysiert und schlaegt bessere Alternative vor. */
    fun scanProposals() = run {
        client.proposalsScan()
        _state.update { it.copy(message = "Scout-Analyse abgeschlossen. Vorschläge werden aktualisiert.") }
        refreshProposals()
    }

    /** Vorschlag bestätigen oder ablehnen. Nach unklarem Ausgang zuerst neu laden. */
    private fun decideProposal(id: Long, decision: suspend () -> Unit) {
        if (id <= 0L || _state.value.proposalDecisionId != null || _state.value.proposalsLoading) return
        _state.update { it.copy(proposalDecisionId = id, message = "") }
        run {
            try {
                decision()
            } finally {
                _state.update { it.copy(proposalDecisionId = null, proposals = null) }
                refreshProposals()
            }
        }
    }

    fun approveProposal(id: Long, onCreated: (Long) -> Unit = {}) = decideProposal(id) {
        val result = client.proposalApprove(id)
        val villaId = result.optLong("villaId", -1)
        if (!result.optBoolean("ok") || villaId <= 0L) {
            _state.update { it.copy(message = "Bestätigung ohne gültige Villa-ID. Bitte zuerst den Status aktualisieren.") }
        } else {
            val label = if (result.optBoolean("integrated")) "Vorschlag mit Villa #$villaId verknüpft" else "Villa #$villaId wurde gegründet"
            _state.update { it.copy(message = label) }
            onCreated(villaId)
        }
    }

    fun rejectProposal(id: Long) = decideProposal(id) {
        if (client.proposalReject(id).optBoolean("ok")) {
            _state.update { it.copy(message = "Vorschlag abgelehnt") }
        } else {
            _state.update { it.copy(message = "Ablehnung nicht bestätigt. Bitte zuerst den Status aktualisieren.") }
        }
    }

    /* ---- Villa-Evolution: naechste Phasen, Perfektion, Marketplace je Villa ---- */

    /** Evolutions-Status der offenen Villa laden (Stufe + offene Vorschlaege). */
    fun refreshEvolution(villaId: Long) = run {
        val evo = try { client.evolution(villaId) } catch (e: Exception) { null }
        _state.update { it.copy(evolution = evo) }
    }

    /** Villa einen neuen Vorschlag erzeugen lassen. kind: NEXT_PHASES | PERFECT | MARKETPLACE. */
    fun proposeEvolution(villaId: Long, kind: String) = run {
        val r = client.evolutionPropose(villaId, kind)
        val note = if (r.optBoolean("fallback", false))
            "Vorschlag aus Standardplan (kein Modell erreichbar) - bitte pruefen"
        else "Neuer Vorschlag mit ${r.optInt("items", 0)} Aufgaben erstellt"
        _state.update { it.copy(message = note) }
        refreshEvolution(villaId)
    }

    /** Vorschlag bestaetigen: Aufgaben legen an und die Villa entwickelt weiter. */
    fun approveEvolution(villaId: Long, proposalId: Long) = run {
        val r = client.evolutionApprove(proposalId)
        _state.update { it.copy(message = "Bestätigt: ${r.optInt("added", 0)} neue Aufgaben - die Villa entwickelt weiter") }
        refreshEvolution(villaId)
        refreshDetail()
    }

    /** Vorschlag ablehnen. */
    fun rejectEvolution(villaId: Long, proposalId: Long) = run {
        client.evolutionReject(proposalId)
        _state.update { it.copy(message = "Vorschlag abgelehnt") }
        refreshEvolution(villaId)
    }

    /** Aktualisiert Build-Status und Vorschau-Info der offenen Villa. */
    fun refreshBuild() = run {
        val detail = _state.value.detail ?: return@run
        val build = fetchBuild(detail.villa.id)
        val preview = fetchPreview(detail.villa.id)
        _state.update { it.copy(build = build, preview = preview) }
    }

    /** Startet den Produkt-Build und meldet den Start. */
    fun triggerBuild() = run {
        val detail = _state.value.detail ?: return@run
        try {
            client.startBuild(detail.villa.id)
        } catch (e: dev.villaforge.app.net.HubException) {
            throw Exception(if (e.code == 409) "Build läuft bereits." else e.message)
        }
        _state.update { it.copy(message = "Produkt-Build gestartet") }
        refreshBuild()
    }

    /** Marktreife laden; Fehler sind unkritisch (Karte bleibt dann einfach weg). */
    private suspend fun fetchProduct(id: Long): org.json.JSONObject? =
        try { client.product(id) } catch (e: Exception) { null }

    fun toggleRoute(route: LlmRoute) = run {
        client.setRouteEnabled(route.id, !route.enabled)
        val routes = client.routes()
        _state.update { it.copy(routes = routes) }
    }

    fun saveSecret(name: String, value: String) = run {
        client.setSecret(name, value)
        _state.update { it.copy(message = "Key $name gespeichert") }
        val routes = client.routes()
        _state.update { it.copy(routes = routes) }
    }

    fun closeDetail() {
        villaOpenRequests.next()
        chatSelectionRequests.next()
        _state.update { it.copy(detail = null, messages = emptyList(), product = null, chatAgentId = null, build = null, preview = null) }
    }

    /** Leert den Live-Ereignis-Feed. */
    fun clearEvents() = _state.update { it.copy(events = emptyList()) }

    /** Groesse des Offline-Caches in Bytes (Diagnose). */
    fun cacheBytes(): Long = client.snapshotsSizeBytes()

    /** Leert den Offline-Cache und meldet den Erfolg. */
    fun clearCache() = run {
        client.clearSnapshots()
        _state.update { it.copy(message = "Offline-Cache geleert") }
    }

    fun clearMessage() = _state.update { it.copy(message = "", error = null) }

    companion object {
        /** Maximal vorgehaltene Live-Ereignisse im Feed. */
        const val MAX_EVENTS = 100
    }
}
