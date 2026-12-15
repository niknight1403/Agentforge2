"""Drive the real Android APK against the isolated VillaForge Hub in CI."""
import json
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from contextlib import suppress
from pathlib import Path
from http.client import HTTPConnection

ARTIFACTS = Path(os.environ.get("E2E_ARTIFACTS", "emulator-evidence"))
ARTIFACTS.mkdir(parents=True, exist_ok=True)


def adb(*args):
    return subprocess.run(["adb", *args], check=True, capture_output=True, timeout=12).stdout


def hierarchy():
    path = "/sdcard/deepagent-smoke-window.xml"
    # UIAutomator can return without a fresh dump during a window transition.
    # Neither a partial XML document nor a previous frame proves the UI state.
    adb("shell", "rm", "-f", path)
    adb("shell", "uiautomator", "dump", path)
    xml = adb("exec-out", "cat", path)
    root = ET.fromstring(xml)
    if root.tag != "hierarchy":
        raise ET.ParseError("UIAutomator returned no hierarchy root")
    (ARTIFACTS / "last-window.xml").write_bytes(xml)
    return root


def matches(root, label):
    return [n for n in root.iter() if label in (n.attrib.get("text", ""), n.attrib.get("content-desc", ""))]


def wait(label, timeout=35, scroll=False):
    deadline = time.monotonic() + timeout
    invalid_dumps = 0
    while time.monotonic() < deadline:
        try:
            root = hierarchy()
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            invalid_dumps += 1
            time.sleep(0.5)
            continue
        nodes = matches(root, label)
        if nodes:
            return nodes[0]
        if scroll:
            adb("shell", "input", "swipe", "250", "780", "250", "300", "350")
        time.sleep(1)
    raise AssertionError(f"Android UI missing {label!r}; invalid dumps: {invalid_dumps}; last valid hierarchy in {ARTIFACTS}")


def tap(label, **kwargs):
    node = wait(label, **kwargs)
    bounds = node.attrib.get("bounds", "")
    coords = [int(x) for x in re.findall(r"\d+", bounds)]
    if len(coords) != 4:
        raise AssertionError(f"No bounds for {label}: {bounds}")
    adb("shell", "input", "tap", str((coords[0] + coords[2]) // 2), str((coords[1] + coords[3]) // 2))
    print(f"TAP {label}", flush=True)


def capture(name):
    (ARTIFACTS / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


try:
    wait("Übersicht", timeout=45)
    wait("QUANTUM INFINITY", scroll=True)
    capture("00-command-center")
    tap("Villen")
    wait("Villa Nexus", scroll=True)
    capture("00-villa-nexus")
    tap("Werkzeuge")
    wait("QUANTUM TOOL FORGE", scroll=True)
    capture("00-tool-forge")
    tap("Studio")
    wait("DeepAgent Studio")
    capture("00-studio")
    tap("Emulator-Projekt Design 3")
    wait("Chat")
    wait("Vorschau")
    wait("Workflow")
    tap("Computer")
    wait("Dot-Entwicklungsbereich".upper())
    wait("Isolierter Computer")
    wait("Der isolierte Computer ist nicht freigeschaltet.")
    wait("Computer-Status aktualisieren")
    wait("Projektvorschau öffnen")
    capture("01-dot-computer")
    tap("Workflow")
    # PR #250 moves the live preview into the Workflow panel (default tab).
    # The old Chat tab no longer shows the preview heading, so the check must
    # run while Workflow is selected; scrolling is required because the
    # preview block sits below the workflow stages.
    wait("Live-Vorschau · Webansicht verfügbar", scroll=True)
    # Workflow panel exposes the downloads action as "Build & Downloads"
    # (af556c1f); Chat keeps the same label.
    wait("Build & Downloads", scroll=True)
    wait("Entwicklung fortsetzen", scroll=True)
    capture("01-chat-preview")

    tap("Vorschau")
    wait("LIVE VORSCHAU TEST")
    wait("Statusdetails und Werkzeuge anzeigen")
    # The same fixture must be served by the Hub; the WebView render is captured.
    capture("02-full-preview")
    tap("Statusdetails und Werkzeuge anzeigen")
    wait("Statusdetails schließen")
    wait("Entwicklung fortsetzen")
    capture("03-quality-tools")

    tap("Chat")
    tap("Nachricht an DeepAgent")
    adb("shell", "input", "text", "E2E-Chatcheck-2026")
    capture("04-keyboard")
    print("POST_INPUT_UI", [(n.attrib.get("text"), n.attrib.get("content-desc"), n.attrib.get("bounds")) for n in hierarchy().iter() if n.attrib.get("text") or n.attrib.get("content-desc")], flush=True)
    tap("Nachricht senden")
    wait("CI fixture: Projekt verstanden. Stack und Meilensteine werden in den E2E-Tests separat verifiziert.", timeout=30)
    capture("04-chat-sent")

    # About 314 dp wide on this emulator: exercise the smallest supported phone layout.
    app_pid = adb("shell", "pidof", "dev.villaforge.app").strip()
    adb("shell", "wm", "size", "864x1760")
    wait("Nachricht an DeepAgent")
    capture("05-compact-chat")
    for _ in range(3):
        tap("Vorschau")
        wait("LIVE VORSCHAU TEST")
        capture("05-compact-full-preview")
        tap("Chat")
        wait("Nachricht an DeepAgent")
    if adb("shell", "pidof", "dev.villaforge.app").strip() != app_pid:
        raise AssertionError("Android app restarted during rapid Chat/Vorschau switching")

    tap("Build & Downloads", scroll=True)
    wait("Fertigstellung", timeout=45)
    wait("Produkt-Build (APK / Paket)", timeout=45)
    wait("noch nicht gebaut")
    capture("06-compact-download-status")
    tap("Alternativen und Scout anzeigen", scroll=True)
    tap("Masterprompt ansehen", scroll=True)
    wait("Isolierter Scout-Masterprompt")
    capture("07-compact-scout-masterprompt")
    tap("Masterprompt verbergen")
    if matches(hierarchy(), "Isolierter Scout-Masterprompt"):
        raise AssertionError("Masterprompt remains visible after hiding")
    tap("Ablehnen", scroll=True)
    wait("Vorschlag abgelehnt")
    wait("Noch keine Vorschläge. Du kannst eine neue Scout-Analyse anfordern.", scroll=True)
    # Confirm the real Hub persisted the decision, rather than only hiding the card.
    session = (Path(os.environ["RUNNER_TEMP"]) / "emulator-session").read_text().strip()
    hub = HTTPConnection("127.0.0.1", int(os.environ.get("PORT", "12222")), timeout=10)
    try:
        hub.request("GET", "/api/proposals", headers={"Authorization": "Bearer " + session})
        response = hub.getresponse()
        if response.status != 200:
            raise AssertionError(f"Local proposal inbox returned HTTP {response.status}")
        if any(row["proposedName"] == "E2E-Scout-Projekt" for row in json.load(response)):
            raise AssertionError("Rejected proposal still appears in the live test inbox")
    finally:
        hub.close()
    capture("08-compact-scout-rejected")
    print("ANDROID_DEEPAGENT_E2E_PASSED", flush=True)
except Exception:
    with suppress(ET.ParseError, subprocess.SubprocessError):
        print("FAILURE_UI", [(n.attrib.get("text"), n.attrib.get("content-desc"), n.attrib.get("bounds")) for n in hierarchy().iter() if n.attrib.get("text") or n.attrib.get("content-desc")], flush=True)
    with suppress(subprocess.SubprocessError):
        capture("failure")
    raise
finally:
    with suppress(subprocess.SubprocessError):
        adb("shell", "wm", "size", "reset")
