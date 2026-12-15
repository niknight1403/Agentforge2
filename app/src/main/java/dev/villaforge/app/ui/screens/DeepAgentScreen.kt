package dev.villaforge.app.ui.screens

import dev.villaforge.app.core.DeepInventoryStatus

import android.content.Context
import android.speech.tts.TextToSpeech
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material.icons.filled.StopCircle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.viewinterop.AndroidView
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.net.HttpURLConnection
import java.net.URL
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.villaforge.app.ui.MainViewModel
import dev.villaforge.app.ui.UiState
import dev.villaforge.app.ui.components.GlassCard
import dev.villaforge.app.ui.components.QuantumCoreOrb
import dev.villaforge.app.ui.components.NeonRing
import dev.villaforge.app.ui.components.NeonChip
import dev.villaforge.app.ui.theme.ElectricBlue
import dev.villaforge.app.ui.theme.NeonCyan
import dev.villaforge.app.ui.theme.NeonPink
import dev.villaforge.app.ui.theme.TextMain
import dev.villaforge.app.ui.theme.TextMuted
import dev.villaforge.app.ui.theme.Ink
import dev.villaforge.app.ui.theme.Surface1
import dev.villaforge.app.ui.theme.Border
import dev.villaforge.app.ui.theme.Warn
import dev.villaforge.app.ui.theme.Success
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

/*
 * DEEP AGENT (v1.37.0): Eigener Entwicklungs-Bereich ABSEITS der Villen.
 * - DeepAgentScreen: Projekt-Verlauf + "Neues Projekt" (App-Idee)
 * - DeepChatScreen: 1:1-Entwicklungs-Chat je Projekt mit "+"
 *   fuer Anhaenge (Foto, Video, Datei, GitHub-Repo, Link).
 * Jeder neue Deep Agent oeffnet ein neues Projekt; die vorherigen
 * Projekte bleiben im Verlauf (mit Gedaechtnis im Hub).
 */

private val fmt = SimpleDateFormat("dd.MM. HH:mm", Locale.getDefault())

@Composable
fun DeepAgentScreen(state: UiState, viewModel: MainViewModel, onOpenProject: (Long) -> Unit, onBack: () -> Unit) {
    LaunchedEffect(Unit) { viewModel.loadDeepProjects() }
    var idea by remember { mutableStateOf("") }
    var showNew by remember { mutableStateOf(false) }
    var deleteProject by remember { mutableStateOf<dev.villaforge.app.net.DeepProject?>(null) }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "zurueck", tint = TextMain) }
            Column(Modifier.weight(1f)) {
                Text("DeepAgent Studio", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = TextMain)
                Text("DeepAgent · Live-Entwicklung mit bis zu 20 Spezialisten", style = MaterialTheme.typography.labelSmall, color = TextMuted)
            }
            IconButton(onClick = { showNew = !showNew }) {
                Icon(Icons.Filled.Add, "neues Projekt", tint = NeonCyan)
            }
        }
        Spacer(Modifier.height(8.dp))

        GlassCard(accent = NeonPink, modifier = Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                QuantumCoreOrb(active = state.busy, modifier = Modifier.size(92.dp))
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text("QUANTUM WORKSPACE", color = NeonCyan, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    Text("${state.deepProjects.size} Projekte", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = TextMain)
                    Text("${state.deepProjects.sumOf { it.messages }} gespeicherte Nachrichten", color = TextMuted, style = MaterialTheme.typography.bodySmall)
                    NeonChip(if (state.live) "LIVE VERBUNDEN" else "LIVE GETRENNT", if (state.live) Success else Warn)
                }
            }
        }
        Spacer(Modifier.height(10.dp))

        if (showNew || state.deepProjects.isEmpty()) {
            GlassCard(accent = NeonCyan, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.fillMaxWidth().padding(14.dp)) {
                    Text("APP FACTORY · NEUES PROJEKT", style = MaterialTheme.typography.labelSmall, color = NeonCyan, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(6.dp))
                    OutlinedTextField(
                        value = idea,
                        onValueChange = { idea = it },
                        placeholder = { Text("App-Idee oder /liste Reise | Pass | Ticket") },
                        modifier = Modifier.fillMaxWidth(),
                        minLines = 2
                    )
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                        TextButton(
                            onClick = {
                                if (idea.isNotBlank()) {
                                    viewModel.createDeepProject(idea) { onOpenProject(it) }
                                    idea = ""
                                    showNew = false
                                }
                            },
                            enabled = idea.isNotBlank() && !state.busy
                        ) { Text(if (state.busy) "Deep Agent startet ..." else "Projekt starten") }
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
        }

        if (state.deepProjects.isEmpty() && !showNew) {
            Box(Modifier.fillMaxWidth().padding(top = 32.dp), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Filled.Folder, null, tint = TextMuted, modifier = Modifier.size(42.dp))
                    Spacer(Modifier.height(8.dp))
                    Text("Noch keine Projekte", color = TextMuted)
                }
            }
        }

        Text("PROJEKTGEDÄCHTNIS", color = NeonCyan, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, modifier = Modifier.padding(vertical = 8.dp))
        LazyColumn(state = rememberLazyListState(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(state.deepProjects) { prj ->
                GlassCard(accent = ElectricBlue, modifier = Modifier.fillMaxWidth()) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                        Column(Modifier.weight(1f).clickable { onOpenProject(prj.id) }) {
                            Text(prj.title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextMain, maxLines = 1)
                            Text(
                                "${prj.messages} Nachrichten · ${if (prj.villaId > 0) "Villa #${prj.villaId}" else fmt.format(Date(prj.updatedAt))}",
                                style = MaterialTheme.typography.labelSmall, color = TextMuted
                            )
                        }
                        NeonChip(prj.status, NeonCyan)
                        IconButton(onClick = { deleteProject = prj }) {
                            Icon(Icons.Filled.Delete, "Projekt löschen", tint = TextMuted)
                        }
                    }
                }
            }
        }
        deleteProject?.let { target ->
            AlertDialog(
                onDismissRequest = { deleteProject = null },
                title = { Text("Deep-Projekt löschen?") },
                text = { Text("\"${target.title}\" samt Chatverlauf und hochgeladenen Dateien endgültig löschen. Eine bereits übergebene Villa bleibt als separates Entwicklungsprojekt erhalten.") },
                confirmButton = {
                    TextButton(onClick = { viewModel.deleteDeepProject(target.id); deleteProject = null }) { Text("Endgültig löschen") }
                },
                dismissButton = { TextButton(onClick = { deleteProject = null }) { Text("Abbrechen") } }
            )
        }
    }
}

@Composable
fun DeepChatScreen(state: UiState, viewModel: MainViewModel, onBack: () -> Unit, onOpenVilla: (Long) -> Unit) {
    val project = state.deepActiveProject
    if (project == null) {
        // Navigation is immediate, but project detail is loaded asynchronously.
        // Never navigate from composition: that caused a back-navigation flash.
        Column(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (state.deepOpenError != null) {
                Text("Projekt konnte nicht geladen werden", color = TextMain, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(state.deepOpenError, color = TextMuted)
                state.deepOpeningProjectId?.let { id ->
                    TextButton(onClick = { viewModel.openDeepProject(id) }) { Text("Erneut versuchen") }
                }
            } else if (state.deepOpeningProjectId != null) {
                CircularProgressIndicator(color = NeonCyan)
                Spacer(Modifier.height(12.dp))
                Text("Projekt wird geladen …", color = TextMuted)
            } else {
                Text("Kein Projekt geöffnet", color = TextMuted)
            }
            TextButton(onClick = onBack) { Text("Zurück zur Projektliste") }
        }
        return
    }
    var input by rememberSaveable(project.id) { mutableStateOf("") }
    var composerFocused by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    val keyboardController = LocalSoftwareKeyboardController.current
    var showAttachMenu by remember { mutableStateOf(false) }
    var showRepoDialog by remember { mutableStateOf(false) }
    var showPreview by rememberSaveable(project.id) { mutableStateOf(false) }
    var showWorkflow by rememberSaveable(project.id) { mutableStateOf(true) }
    var showComputer by rememberSaveable(project.id) { mutableStateOf(false) }
    var showWorkspaceDetails by rememberSaveable(project.id) { mutableStateOf(false) }
    var repoUrl by rememberSaveable(project.id) { mutableStateOf("") }
    val listState = rememberLazyListState()
    val context = LocalContext.current
    var ttsReady by remember { mutableStateOf(false) }
    val speechEngine = remember(context) {
        TextToSpeech(context) { status -> ttsReady = status == TextToSpeech.SUCCESS }
    }
    DisposableEffect(speechEngine) {
        onDispose { speechEngine.stop(); speechEngine.shutdown() }
    }
    val projectId = project.id
    val workspaceScope = rememberCoroutineScope()

    /* Nativer Android-Picker: Fotos/Videos und beliebige Dateien */
    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) viewModel.addDeepAttachmentFromUri(context, projectId, uri)
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) viewModel.addDeepAttachmentFromUri(context, projectId, uri)
    }

    LaunchedEffect(state.deepMessages.size, showPreview, showComputer) {
        if (!showComputer && !showPreview && state.deepMessages.isNotEmpty()) listState.animateScrollToItem(state.deepMessages.size - 1)
    }
    LaunchedEffect(projectId) {
        while (true) {
            viewModel.refreshDeepWorkspace(projectId)
            viewModel.refreshDeepMessages(projectId)
            delay(5_000)
        }
    }

    val workspace = state.deepWorkspace
    val completion = workspace.completion
    val dotComputer = completion?.optJSONObject("computer")
    LaunchedEffect(dotComputer != null) {
        if (dotComputer == null && showComputer) {
            showComputer = false
            showWorkflow = true
        }
    }
    val runtimeTools = workspace.inventory?.optJSONArray("capabilities") ?: org.json.JSONArray()
    val capabilityNote = workspace.inventory?.optString("note").orEmpty()
    val workspaceError = if (!workspace.refreshFailed) "" else if (completion == null)
        "Letzter Abruf fehlgeschlagen." else "Letzter bestätigter Stand. Aktualisierung fehlgeschlagen."
    val freshAcceptance = !workspace.refreshFailed && completion?.optBoolean("ready") == true
    val availableTools = (0 until runtimeTools.length()).count { runtimeTools.optJSONObject(it)?.optString("status") == "available" }
    val livePreview = completion?.optJSONObject("live")
    val entry = livePreview?.optString("entry").orEmpty()
    val previewUrl = if (entry.isNotBlank()) viewModel.deepPreviewUrl(projectId, entry) else ""
    var previewRefresh by remember(projectId) { mutableStateOf(0) }
    val previewReloadKey = "$previewUrl|${livePreview?.optString("revision").orEmpty()}|$previewRefresh"
    val projectEvents = if (project.villaId > 0) state.events.filter { it.villaId == project.villaId }.take(5) else emptyList()
    val keyboardOpen = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val compactChat = LocalConfiguration.current.screenHeightDp < 700
    val blockers = completion?.optJSONArray("blockers")?.length() ?: 0
    val acceptanceStatus = when {
        workspace.refreshFailed && completion != null -> "Abnahme: letzter bestätigter Stand"
        workspace.refreshFailed -> "Abnahme: Status nicht erreichbar"
        completion?.optBoolean("ready") == true -> "Abnahme: bereit"
        completion == null -> "Abnahme: noch nicht geprüft"
        blockers > 0 -> "Abnahme: $blockers Prüfungen offen"
        else -> "Abnahme: offen · Nachweis fehlt"
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp).imePadding()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, "Zurück zu Projekten", tint = TextMain) }
            Column(Modifier.weight(1f)) {
                Text(project.title, fontWeight = FontWeight.Bold, fontSize = 20.sp, color = TextMain, maxLines = 1)
                Text("Quantum Studio · ${project.status}", style = MaterialTheme.typography.bodySmall, color = TextMuted)
            }
            if (state.busy) CircularProgressIndicator(Modifier.size(20.dp), color = NeonCyan)
        }
        Spacer(Modifier.height(12.dp))
        Row(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp))
                .background(Surface1).border(1.dp, Border, RoundedCornerShape(16.dp)).padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            val tabs = listOf("Workflow", "Chat", "Vorschau") + if (dotComputer != null || showComputer) listOf("Computer") else emptyList()
            tabs.forEachIndexed { index, label ->
                val selected = when (index) {
                    0 -> showWorkflow
                    3 -> showComputer
                    else -> !showComputer && !showWorkflow && showPreview == (index == 2)
                }
                TextButton(
                    onClick = {
                        showWorkflow = index == 0
                        showPreview = index == 2
                        showComputer = index == 3
                        showWorkspaceDetails = false
                    },
                    contentPadding = PaddingValues(horizontal = 3.dp, vertical = 6.dp),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                        .semantics { this.selected = selected }
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (selected) NeonCyan else Surface1)
                ) {
                    Text(label, color = if (selected) Ink else TextMain, fontWeight = FontWeight.Bold, maxLines = 1, style = MaterialTheme.typography.labelSmall)
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        if (showComputer) {
            DotComputerPanel(
                modifier = Modifier.weight(1f),
                computer = dotComputer,
                inventoryStatus = workspace.inventoryStatus,
                hubToolCount = availableTools,
                refreshFailed = workspace.refreshFailed,
                previewAvailable = !workspace.refreshFailed &&
                    completion?.optBoolean("liveViewAvailable") == true && entry.isNotBlank(),
                onRefresh = { workspaceScope.launch { viewModel.refreshDeepWorkspace(projectId) } },
                onPreview = {
                    showComputer = false
                    showWorkflow = false
                    showPreview = true
                }
            )
        } else if (showWorkflow) {
            DeepWorkflowPanel(
                modifier = Modifier.weight(1f),
                title = project.title,
                projectStatus = project.status,
                completion = completion,
                error = workspaceError,
                villaId = project.villaId,
                runningTasks = state.villas.find { it.id == project.villaId }?.runningTasks.orEmpty(),
                preview = {
                    Text(
                        if (completion?.optBoolean("liveViewAvailable") == true && entry.isNotBlank()) "Live-Vorschau · Webansicht verfügbar"
                        else "Live-Vorschau · noch nicht verfügbar",
                        color = TextMain,
                        style = MaterialTheme.typography.titleMedium
                    )
                    if (completion?.optBoolean("liveViewAvailable") == true && entry.isNotBlank()) {
                        DeepPreview(previewUrl, previewReloadKey, state.serverUrl, viewModel)
                        TextButton(onClick = { previewRefresh++ }) { Text("Vorschau neu laden", color = NeonCyan) }
                        TextButton(onClick = { showWorkflow = false; showPreview = true; showWorkspaceDetails = false }) {
                            Text("Vorschau maximieren", color = NeonCyan)
                        }
                    } else Text("Noch keine Live-Vorschau verfügbar.", color = TextMuted)
                },
                onOpenVilla = { onOpenVilla(project.villaId) }
            )
            Button(
                onClick = { viewModel.developDeepProject(projectId) },
                enabled = !state.busy,
                colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent),
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Brush.horizontalGradient(listOf(Color(0xFF00BCD4), Color(0xFF3352A4), Color(0xFFFF7869))))
            ) {
                Text(if (state.busy) "Bitte warten …" else if (project.villaId > 0) "Entwicklung fortsetzen" else "Entwicklung starten", color = Color.White)
            }
        } else {
        if (compactChat && !showPreview && !keyboardOpen && !composerFocused) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(acceptanceStatus, modifier = Modifier.weight(1f),
                    color = if (freshAcceptance) Success else Warn,
                    style = MaterialTheme.typography.bodySmall)
                if (project.villaId > 0) {
                    TextButton(onClick = { onOpenVilla(project.villaId) }, modifier = Modifier.heightIn(min = 44.dp)) {
                        Text("Build & Downloads", color = NeonCyan)
                    }
                }
            }
        }

        if (showPreview || (!keyboardOpen && !composerFocused && !compactChat)) {
        Column(
            modifier = Modifier.fillMaxWidth()
                .then(if (showPreview || showWorkspaceDetails) Modifier.weight(1f).then(if (!showPreview || showWorkspaceDetails) Modifier.verticalScroll(rememberScrollState()) else Modifier) else Modifier)
                .clip(RoundedCornerShape(16.dp))
                .background(Surface1).border(1.dp, Border, RoundedCornerShape(16.dp)).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                if (completion?.optBoolean("liveViewAvailable") == true && entry.isNotBlank()) "Live-Vorschau · Webansicht verfügbar"
                else "Live-Vorschau · noch nicht verfügbar",
                style = MaterialTheme.typography.titleMedium, color = TextMain
            )
            if (completion?.optBoolean("liveViewAvailable") == true && entry.isNotBlank() && !keyboardOpen && !composerFocused) {
                    TextButton(onClick = { previewRefresh++ }) { Text("Vorschau neu laden", color = NeonCyan) }
                    AndroidView(
                        modifier = Modifier.fillMaxWidth().then(if (showPreview && !showWorkspaceDetails) Modifier.weight(1f) else Modifier.height(if (showPreview) 240.dp else 170.dp))
                            .clip(RoundedCornerShape(12.dp)),
                        factory = { ctx ->
                            WebView(ctx).apply {
                                settings.cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                settings.allowFileAccess = false
                                settings.allowContentAccess = false
                                webViewClient = object : WebViewClient() {
                                    override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                                        val target = request?.url?.toString() ?: return null
                                        return try {
                                            val targetUrl = URL(target)
                                            val hubOrigin = URL(state.serverUrl)
                                            val sameOrigin = targetUrl.protocol.equals(hubOrigin.protocol, ignoreCase = true) &&
                                                targetUrl.host.equals(hubOrigin.host, ignoreCase = true) &&
                                                (if (targetUrl.port >= 0) targetUrl.port else targetUrl.defaultPort) ==
                                                (if (hubOrigin.port >= 0) hubOrigin.port else hubOrigin.defaultPort)
                                            // Project HTML/JavaScript is untrusted. Never lend it the user's
                                            // Hub bearer for arbitrary same-origin API requests: credentials
                                            // are attached only to this project's confined preview subtree.
                                            val previewPathPrefix = URL(previewUrl)
                                                .path.substringBefore("/preview/") + "/preview/"
                                            if (!sameOrigin || !targetUrl.path.startsWith(previewPathPrefix)) return null
                                            val connection = targetUrl.openConnection() as HttpURLConnection
                                            connection.instanceFollowRedirects = false
                                            connection.connectTimeout = 8000
                                            connection.readTimeout = 15000
                                            viewModel.authHeader()?.let { connection.setRequestProperty("Authorization", it) }
                                            connection.connect()
                                            val contentType = connection.contentType.orEmpty()
                                            val mime = contentType.substringBefore(';').ifBlank { "application/octet-stream" }
                                            val charsetName = Regex("(?i)charset\\s*=\\s*[\"']?([^;\"'\\s]+)")
                                                .find(contentType)?.groupValues?.get(1)
                                            val charset = charsetName?.takeIf {
                                                runCatching { java.nio.charset.Charset.forName(it) }.isSuccess
                                            } ?: "UTF-8"
                                            val statusCode = connection.responseCode.takeIf { it in 100..599 } ?: 200
                                            val reasonPhrase = connection.responseMessage?.takeIf { it.isNotBlank() }
                                                ?: if (statusCode in 200..299) "OK" else "HTTP $statusCode"
                                            val responseHeaders = connection.headerFields
                                                .mapNotNull { (key, values) -> key?.let { it to values.joinToString(", ") } }
                                                .toMap()
                                            val responseBody = if (statusCode >= 400) {
                                                connection.errorStream ?: connection.inputStream
                                            } else connection.inputStream
                                            WebResourceResponse(mime, charset, statusCode, reasonPhrase, responseHeaders, responseBody)
                                        } catch (_: Exception) { null }
                                    }
                                }
                                // Credentials are restricted to this project's preview path and exact Hub origin.
                                tag = previewReloadKey
                                loadUrl(previewUrl)
                            }
                        },
                        update = { webView ->
                            if (webView.tag != previewReloadKey) {
                                webView.tag = previewReloadKey
                                webView.loadUrl(previewUrl)
                            }
                        }
                    )
            } else if (entry.isBlank() || completion?.optBoolean("liveViewAvailable") != true) {
                Text(
                    "Eine Vorschau erscheint, sobald für dieses Projekt ein echter Web-Build vorliegt.",
                    style = MaterialTheme.typography.bodyMedium, color = TextMuted
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(
                    acceptanceStatus,
                    modifier = Modifier.weight(1f),
                    color = if (freshAcceptance) Success else Warn,
                    style = MaterialTheme.typography.bodyMedium
                )
                if (project.villaId > 0) {
                    TextButton(onClick = { onOpenVilla(project.villaId) }) {
                        Text("Build & Downloads", color = NeonCyan)
                    }
                }
            }
            completion?.optJSONArray("nextActions")?.takeIf { it.length() > 0 }?.let { actions ->
                Text("Nächster Schritt: ${actions.optString(0)}", color = TextMuted,
                    style = MaterialTheme.typography.bodySmall, maxLines = 2)
            }
            TextButton(onClick = { showWorkspaceDetails = !showWorkspaceDetails },
                modifier = Modifier.heightIn(min = 44.dp)) {
                Text(if (showWorkspaceDetails) "Statusdetails schließen" else "Statusdetails und Werkzeuge anzeigen")
            }
            if (showWorkspaceDetails) {
                TextButton(onClick = { viewModel.developDeepProject(projectId) }, enabled = !state.busy,
                    modifier = Modifier.heightIn(min = 44.dp)) {
                    Text(if (project.villaId > 0) "Entwicklung fortsetzen" else "Autonom umsetzen")
                }
                Column(Modifier.heightIn(max = 180.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Villa: ${if (project.villaId > 0) "#${project.villaId}" else "noch offen"}",
                        style = MaterialTheme.typography.bodySmall, color = TextMuted)
                    val inventoryLabel = when (workspace.inventoryStatus) {
                        DeepInventoryStatus.LOADING -> "Admin-Werkzeuge werden geladen …"
                        DeepInventoryStatus.AVAILABLE -> "Admin-Werkzeuge: $availableTools / ${runtimeTools.length()}"
                        DeepInventoryStatus.RESTRICTED -> "Admin-Werkzeuge sind nur mit Administratorrechten sichtbar."
                        DeepInventoryStatus.UNAVAILABLE -> "Admin-Werkzeuge: vorübergehend nicht erreichbar."
                    }
                    Text(inventoryLabel, style = MaterialTheme.typography.bodySmall,
                        color = if (workspace.inventoryStatus == DeepInventoryStatus.UNAVAILABLE) Warn else TextMuted)
                    if (capabilityNote.isNotBlank()) Text(capabilityNote,
                        style = MaterialTheme.typography.bodySmall, color = TextMuted)
                    (0 until runtimeTools.length()).forEach { index ->
                        runtimeTools.optJSONObject(index)?.let { tool ->
                            Text("${tool.optString("id")} · ${tool.optString("family")} · ${tool.optString("status")}",
                                style = MaterialTheme.typography.bodySmall, color = TextMuted)
                        }
                    }
                    workspaceError.takeIf { it.isNotBlank() }?.let {
                        Text("Live-Status: $it", style = MaterialTheme.typography.bodySmall, color = Warn)
                    }
                    if (projectEvents.isEmpty()) {
                        Text("Noch keine Agentenereignisse.", style = MaterialTheme.typography.bodySmall, color = TextMuted)
                    } else projectEvents.forEach { event ->
                        Text("${event.type}: ${event.text}", style = MaterialTheme.typography.bodySmall,
                            color = TextMain, maxLines = 2)
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        }
        if (!showPreview) {
            LazyColumn(state = listState, modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (state.deepMessages.isEmpty()) item {
                    Text("Schreibe dem DeepAgent, was als Nächstes entstehen soll.",
                        style = MaterialTheme.typography.bodyMedium, color = TextMuted,
                        modifier = Modifier.padding(vertical = 16.dp))
                }
                items(state.deepMessages) { msg ->
                    val mine = msg.role == "user"
                    Row(
                        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Box(
                            Modifier
                                .fillMaxWidth(if (mine) 0.86f else 0.92f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (mine) NeonCyan.copy(alpha = 0.10f) else TextMuted.copy(alpha = 0.07f))
                                .padding(10.dp)
                        ) {
                            Column {
                                Text(msg.content, style = MaterialTheme.typography.bodyMedium, color = TextMain)
                                Text(
                                    fmt.format(Date(msg.createdAt)),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = TextMuted,
                                    fontSize = 12.sp
                                )
                                if (!mine) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        IconButton(
                                            onClick = {
                                                val languageStatus = speechEngine.setLanguage(Locale.GERMAN)
                                                if (ttsReady && languageStatus >= TextToSpeech.LANG_AVAILABLE) {
                                                    speechEngine.speak(msg.content.take(12000), TextToSpeech.QUEUE_FLUSH, android.os.Bundle(), "deep-chat-${msg.createdAt}")
                                                }
                                            },
                                            enabled = ttsReady
                                        ) {
                                            Icon(Icons.Filled.VolumeUp, contentDescription = "Antwort vorlesen", tint = if (ttsReady) NeonCyan else TextMuted)
                                        }
                                        IconButton(onClick = { speechEngine.stop() }, enabled = ttsReady) {
                                            Icon(Icons.Filled.StopCircle, contentDescription = "Sprachausgabe stoppen", tint = TextMuted)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (state.deepPendingAttachments.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(vertical = 4.dp)) {
                    state.deepPendingAttachments.forEach { a ->
                        NeonChip(
                            "📎 " + a.name.ifBlank { a.url },
                            NeonPink,
                            Modifier.clickable { viewModel.removeDeepAttachment(a.name, a.url) }
                        )
                    }
                }
            }

            if (showAttachMenu) {
                GlassCard(accent = NeonPink, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(8.dp)) {
                        Text("ANHANG HINZUFUEGEN", style = MaterialTheme.typography.labelSmall, color = TextMuted, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(4.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            AttachOption(Icons.Filled.Image, "Foto/Video") {
                                showAttachMenu = false
                                mediaPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                            }
                            AttachOption(Icons.Filled.Description, "Datei") {
                                showAttachMenu = false
                                filePicker.launch(arrayOf("*/*"))
                            }
                            AttachOption(Icons.Filled.Link, "GitHub-Repo") { showAttachMenu = false; showRepoDialog = true }
                        }
                        Text(
                            "Foto/Video und Dateien werden direkt hochgeladen (max. 12 MB). GitHub-Repo: URL angeben.",
                            style = MaterialTheme.typography.bodySmall, color = TextMuted
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
            }

            if (showRepoDialog) {
                GlassCard(accent = ElectricBlue, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(10.dp)) {
                        Text("GITHUB-REPOSITORY", style = MaterialTheme.typography.labelSmall, color = TextMuted, fontWeight = FontWeight.Bold)
                        OutlinedTextField(
                            value = repoUrl,
                            onValueChange = { repoUrl = it },
                            placeholder = { Text("https://github.com/user/projekt") },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true
                        )
                        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                            TextButton(onClick = { showRepoDialog = false }) { Text("Abbrechen") }
                            TextButton(
                                onClick = {
                                    viewModel.addDeepLink("repo", repoUrl)
                                    showRepoDialog = false
                                    repoUrl = ""
                                },
                                enabled = repoUrl.isNotBlank()
                            ) { Text("Hinzufuegen") }
                        }
                    }
                }
                Spacer(Modifier.height(6.dp))
            }

            Row(verticalAlignment = Alignment.Bottom) {
                IconButton(onClick = { showAttachMenu = !showAttachMenu }) {
                    Icon(Icons.Filled.Add, "Anhang", tint = if (showAttachMenu) NeonCyan else TextMuted)
                }
                OutlinedTextField(
                    value = input,
                    onValueChange = { input = it },
                    placeholder = { Text("Nachricht an DeepAgent") },
                    modifier = Modifier.weight(1f).onFocusChanged { composerFocused = it.isFocused },
                    maxLines = 4
                )
                IconButton(
                    onClick = {
                        if (input.isNotBlank()) {
                            viewModel.sendDeep(input)
                            input = ""
                            focusManager.clearFocus()
                            keyboardController?.hide()
                        }
                    },
                    enabled = input.isNotBlank() && !state.busy
                ) { Icon(Icons.Filled.Send, "Nachricht senden", tint = NeonCyan) }
            }
        }
        }
    }
}

@Composable
private fun DeepPreview(previewUrl: String, previewReloadKey: String, serverUrl: String, viewModel: MainViewModel) {
                        AndroidView(
                            modifier = Modifier.fillMaxWidth().height(260.dp).clip(RoundedCornerShape(12.dp)),
                            factory = { ctx ->
                                WebView(ctx).apply {
                                    settings.cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
                                    settings.javaScriptEnabled = true
                                    settings.domStorageEnabled = true
                                    settings.allowFileAccess = false
                                    settings.allowContentAccess = false
                                    webViewClient = object : WebViewClient() {
                                        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                                            val target = request?.url?.toString() ?: return null
                                            return try {
                                                val targetUrl = URL(target)
                                                val hubOrigin = URL(serverUrl)
                                                val sameOrigin = targetUrl.protocol.equals(hubOrigin.protocol, ignoreCase = true) &&
                                                    targetUrl.host.equals(hubOrigin.host, ignoreCase = true) &&
                                                    (if (targetUrl.port >= 0) targetUrl.port else targetUrl.defaultPort) ==
                                                    (if (hubOrigin.port >= 0) hubOrigin.port else hubOrigin.defaultPort)
                                                // Project HTML/JavaScript is untrusted. Never lend it the user's
                                                // Hub bearer for arbitrary same-origin API requests: credentials
                                                // are attached only to this project's confined preview subtree.
                                                val previewPathPrefix = URL(previewUrl)
                                                    .path.substringBefore("/preview/") + "/preview/"
                                                if (!sameOrigin || !targetUrl.path.startsWith(previewPathPrefix)) return null
                                                val connection = targetUrl.openConnection() as HttpURLConnection
                                                connection.instanceFollowRedirects = false
                                                connection.connectTimeout = 8000
                                                connection.readTimeout = 15000
                                                viewModel.authHeader()?.let { connection.setRequestProperty("Authorization", it) }
                                                connection.connect()
                                                val contentType = connection.contentType.orEmpty()
                                                val mime = contentType.substringBefore(';').ifBlank { "application/octet-stream" }
                                                val charsetName = Regex("(?i)charset\\s*=\\s*[\"']?([^;\"'\\s]+)")
                                                    .find(contentType)?.groupValues?.get(1)
                                                val charset = charsetName?.takeIf {
                                                    runCatching { java.nio.charset.Charset.forName(it) }.isSuccess
                                                } ?: "UTF-8"
                                                val statusCode = connection.responseCode.takeIf { it in 100..599 } ?: 200
                                                val reasonPhrase = connection.responseMessage?.takeIf { it.isNotBlank() }
                                                    ?: if (statusCode in 200..299) "OK" else "HTTP $statusCode"
                                                val responseHeaders = connection.headerFields
                                                    .mapNotNull { (key, values) -> key?.let { it to values.joinToString(", ") } }
                                                    .toMap()
                                                val responseBody = if (statusCode >= 400) {
                                                    connection.errorStream ?: connection.inputStream
                                                } else connection.inputStream
                                                WebResourceResponse(mime, charset, statusCode, reasonPhrase, responseHeaders, responseBody)
                                            } catch (_: Exception) { null }
                                        }
                                    }
                                    // Credentials are restricted to this project's preview path and exact Hub origin.
                                    tag = previewReloadKey
                                    loadUrl(previewUrl)
                                }
                            },
                            update = { webView ->
                                if (webView.tag != previewReloadKey) {
                                    webView.tag = previewReloadKey
                                    webView.loadUrl(previewUrl)
                                }
                            }
                        )
}

@Composable
private fun DotComputerPanel(
    modifier: Modifier,
    computer: JSONObject?,
    inventoryStatus: DeepInventoryStatus,
    hubToolCount: Int,
    refreshFailed: Boolean,
    previewAvailable: Boolean,
    onRefresh: () -> Unit,
    onPreview: () -> Unit
) {
    val runtime = when (computer?.optString("reason")) {
        "DISABLED" -> "Der isolierte Computer ist nicht freigeschaltet."
        "NOT_CONFIGURED" -> "Der isolierte Computer ist nicht eingerichtet."
        "ISOLATION_VERIFIED" -> if (refreshFailed) "Keine aktuelle Prüfung verfügbar." else "Isolierter Rechner beim letzten Abruf erfolgreich geprüft."
        "WORKER_NOT_CONNECTED" -> "Der geprüfte Runner ist nicht mit diesem Hub verbunden."
        else -> "Der Computer-Status ist nicht verfügbar."
    }
    val recorded = when (computer?.optString("recordedState")) {
        "STOPPED" -> "Gestoppt"
        "STARTING" -> "Start angefordert"
        "RUNNING" -> "Als laufend erfasst"
        "PAUSING" -> "Pause angefordert"
        "PAUSED" -> "Pausiert"
        "STOPPING" -> "Stopp angefordert"
        "RESETTING" -> "Zurücksetzen angefordert"
        "DESTROYING" -> "Bereinigung angefordert"
        "ERROR" -> "Fehler erfasst"
        else -> null
    }
    Column(modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("DOT-ENTWICKLUNGSBEREICH", color = NeonCyan, style = MaterialTheme.typography.labelSmall)
        Text("Isolierter Computer", color = TextMain, style = MaterialTheme.typography.headlineSmall)
        GlassCard(accent = ElectricBlue, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (refreshFailed) Text("Aktualisierung fehlgeschlagen.", color = Warn)
                if (computer != null || !refreshFailed) Text(runtime, color = TextMain)
                recorded?.takeUnless { computer?.optBoolean("available") == true }?.let {
                    Text("Letzter gespeicherter Zustand: $it. Kein Live-Signal.", color = TextMuted)
                    computer?.optLong("recordedAt", 0)?.takeIf { at -> at > 0 }?.let { at ->
                        Text(java.text.DateFormat.getDateTimeInstance().format(java.util.Date(at)), color = TextMuted)
                    }
                }
                TextButton(onClick = onRefresh) { Text("Computer-Status aktualisieren", color = NeonCyan) }
            }
        }
        val scope = computer?.optJSONObject("projectScope")
        scope?.optLong("projectId")?.takeIf { it > 0 }?.let {
            Text("Projekt #$it · Kein Git-Checkout bestätigt", color = TextMain)
        }
        val references = scope?.optJSONArray("references")
        if (references != null && references.length() > 0) {
            Text("GitHub-Verweise aus dem Projektchat (nicht ausgecheckt)", color = TextMuted)
            for (index in 0 until minOf(references.length(), 3)) {
                val reference = references.optJSONObject(index) ?: continue
                val repository = reference.optString("repository")
                val commit = reference.optString("referencedCommit", "").takeIf { it.matches(Regex("[a-f0-9]{40}")) }
                if (repository.isNotBlank()) {
                    Text(if (commit == null) repository else "$repository · Commit-Verweis: ${commit.take(12)}", color = TextMain)
                }
            }
        } else {
            Text("Kein GitHub-Verweis für dieses Projekt erfasst.", color = TextMuted)
        }
        val inventoryLabel = if (refreshFailed) "Hub-Werkzeuge: nicht frisch geprüft" else when (inventoryStatus) {
            DeepInventoryStatus.LOADING -> "Hub-Werkzeuge werden geprüft …"
            DeepInventoryStatus.AVAILABLE -> "Hub-Werkzeuge: $hubToolCount verfügbar · nicht für den Projekt-Runner belegt"
            DeepInventoryStatus.RESTRICTED -> "Hub-Werkzeuge: nur für Administratoren sichtbar"
            DeepInventoryStatus.UNAVAILABLE -> "Hub-Werkzeuge: Status nicht erreichbar"
        }
        Text(inventoryLabel, color = TextMuted)
        Text("Terminal und Workspace-Dateien benötigen einen verbundenen, geprüften Runner.", color = TextMuted)
        Text("Die isolierte Projektvorschau ist kein Computer-Desktop.", color = TextMuted)
        if (previewAvailable) TextButton(onClick = onPreview) { Text("Projektvorschau öffnen", color = NeonCyan) }
    }
}

@Composable
private fun DeepWorkflowPanel(
    modifier: Modifier = Modifier,
    title: String,
    projectStatus: String,
    completion: org.json.JSONObject?,
    error: String,
    villaId: Long,
    runningTasks: List<String>,
    preview: @Composable () -> Unit,
    onOpenVilla: () -> Unit
) {
    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text("DEEPAGENT", color = NeonCyan, style = MaterialTheme.typography.labelSmall)
        Text("Autonome Entwicklung", color = TextMain, fontWeight = FontWeight.ExtraBold, fontSize = 24.sp)
        GlassCard(accent = NeonCyan, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(12.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    QuantumCoreOrb(active = runningTasks.isNotEmpty())
                    Column(Modifier.weight(1f)) {
                        Text("QUANTUM INFINITY", color = NeonCyan, fontWeight = FontWeight.Bold)
                        Text("PROJEKT-WORKSPACE", color = TextMuted, style = MaterialTheme.typography.labelSmall)
                        NeonChip(if (runningTasks.isNotEmpty()) "AUFGABEN AKTIV" else "KEINE AKTIVEN AUFGABEN",
                            if (runningTasks.isNotEmpty()) NeonCyan else TextMuted)
                    }
                }
                Text(title, color = TextMain, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                Text("Status: $projectStatus" + if (villaId > 0) " · Villa #$villaId" else "", color = TextMuted)
            }
        }
        Text("WORKFLOW", color = TextMain, fontWeight = FontWeight.Bold)
        if (error.isNotBlank()) Text(error, color = Warn)
        if (completion == null) {
            if (error.isBlank()) Text("Workflow-Status wird geladen …", color = TextMuted)
        } else {
            val workflow = completion.optJSONObject("workflow")
            if (workflow != null) {
                val handoff = when {
                    workflow.optBoolean("pending") -> "Übergabe läuft"
                    else -> when (workflow.optString("handoffStatus")) {
                        "QUEUED" -> "Zur Ausführung eingeplant"
                        "RUNNING" -> "An Entwicklungs-Villa übergeben"
                        "BLOCKED" -> "Entwicklungsstart blockiert"
                        "FAILED" -> "Entwicklungsstart fehlgeschlagen"
                        "COMPLETED" -> "Mission abgeschlossen"
                        else -> "Noch kein Entwicklungsstart"
                    }
                }
                Text(handoff, color = TextMain)
                workflow.optString("errorCode").takeIf { it.isNotBlank() && it != "null" }?.let {
                    Text(it, color = NeonPink)
                }
            }
            val stages = listOf(
                "Produktprüfung" to completion.optBoolean("productGateReady"),
                "Übergabeprüfung" to completion.optBoolean("handoverReady"),
                "Villa verknüpft" to completion.optBoolean("villaLinked"),
                "Live-Vorschau verfügbar" to completion.optBoolean("liveViewAvailable")
            )
            GlassCard(accent = NeonPink, modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    NeonRing(stages.count { it.second }.toFloat() / stages.size, label = "%", accent = NeonCyan, size = 72.dp)
                    Column(Modifier.weight(1f)) {
                        Text("QUANTUM CORE", color = NeonCyan, fontWeight = FontWeight.Bold)
                        Text("${stages.count { it.second }} / ${stages.size} Prüfpunkte erfüllt", color = TextMain)
                        Text("Abnahmestatus · kein geschätzter Build-Fortschritt", color = TextMuted, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            GlassCard(accent = ElectricBlue, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.fillMaxWidth().padding(8.dp)) {
                    Text("ABNAHME-NETZWERK", color = NeonCyan, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    Spacer(Modifier.height(12.dp))
                    stages.forEachIndexed { index, (name, ready) ->
                        val accent = if (ready) NeonCyan else TextMuted
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(36.dp).clip(RoundedCornerShape(18.dp))
                                .background(accent.copy(alpha = 0.12f))
                                .border(1.dp, accent, RoundedCornerShape(18.dp)), contentAlignment = Alignment.Center) {
                                Text("${index + 1}", color = accent, fontWeight = FontWeight.Bold)
                            }
                            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                                Text(name, color = TextMain, fontWeight = FontWeight.SemiBold)
                                Text(if (ready) "Erfüllt" else "Offen", color = accent, style = MaterialTheme.typography.labelSmall)
                            }
                            NeonChip(if (ready) "OK" else "OFFEN", accent)
                        }
                        if (index < stages.lastIndex) Box(Modifier.padding(start = 17.dp).width(2.dp).height(18.dp).background(accent.copy(alpha = 0.45f)))
                    }
                }
            }
            val blockers = completion.optJSONArray("blockers")
            if (blockers != null && blockers.length() > 0) {
                Text("OFFENE PUNKTE", color = TextMain, fontWeight = FontWeight.Bold)
                for (i in 0 until blockers.length()) {
                    val item = blockers.optJSONObject(i) ?: continue
                    Text("• ${item.optString("label")}", color = TextMain)
                    val detail = item.optString("detail", "")
                    if (detail.isNotBlank() && detail != "null") Text(detail, color = TextMuted, style = MaterialTheme.typography.bodySmall)
                }
            }
            val actions = completion.optJSONArray("nextActions")
            if (actions != null && actions.length() > 0) {
                Text("NÄCHSTE SCHRITTE", color = TextMain, fontWeight = FontWeight.Bold)
                for (i in 0 until actions.length()) Text("• ${actions.optString(i)}", color = TextMuted, style = MaterialTheme.typography.bodySmall)
            }
            GlassCard(accent = NeonCyan, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("LIVE-VORSCHAU", color = TextMain, fontWeight = FontWeight.Bold)
                    preview()
                }
            }
            GlassCard(accent = Color(0xFFFF7869), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("AKTUELLE AUFGABEN", color = TextMain, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        NeonChip(if (runningTasks.isEmpty()) "INAKTIV" else "${runningTasks.size} AKTIV",
                            if (runningTasks.isEmpty()) TextMuted else NeonCyan)
                    }
                    if (runningTasks.isEmpty()) Text("Keine laufende Aufgabe gemeldet.", color = TextMuted)
                    else runningTasks.forEach { task ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Box(Modifier.size(12.dp).background(NeonCyan, RoundedCornerShape(6.dp)))
                            Box(Modifier.width(14.dp).height(1.dp).background(NeonCyan.copy(alpha = 0.6f)))
                            Text(task, color = TextMain, modifier = Modifier.weight(1f))
                        }
                    }
                }
            }
            if (villaId > 0) TextButton(onClick = onOpenVilla, modifier = Modifier.heightIn(min = 44.dp)) {
                Text("Build & Downloads", color = NeonCyan)
            }
        }
    }
}

@Composable
private fun AttachOption(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, onClick: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable { onClick() }
            .padding(8.dp)
    ) {
        Icon(icon, null, tint = NeonCyan, modifier = Modifier.size(22.dp))
        Text(label, style = MaterialTheme.typography.bodySmall, color = TextMain)
    }
}
