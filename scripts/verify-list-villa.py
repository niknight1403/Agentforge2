"""Run from repo root with Node 24, Python Playwright and Chromium installed."""
import hashlib
import json
import os
import re
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from urllib.request import urlopen, Request
from playwright.sync_api import sync_playwright


def verify(base, work, records=False):
    idea = '/liste Reisefertig | Pass einpacken | Tickets laden | Wohnung abschließen'
    if records:
        idea = 'Erstelle mir eine App für Inventar mit den Feldern Artikel, Menge und Lagerort.'
    request = Request(base + '/api/deep/projects', json.dumps({'idea': idea}).encode(),
                      {'Content-Type': 'application/json'})
    project = json.load(urlopen(request, timeout=10))
    api = '/api/deep/projects/' + str(project['id'])
    preview = api + '/preview/index.html'
    folder = work / ('villa-' + str(project['development']['villaId'])) / 'project'
    subprocess.run(['node', 'build.mjs'], cwd=folder, check=True, timeout=15)
    tap = subprocess.check_output(['node', '--test', '--test-reporter=tap', 'render.test.mjs'],
                                  cwd=folder, text=True, timeout=30)
    print(tap)
    counts = dict(re.findall(r'^# (pass|fail|skipped|todo|cancelled) (\d+)$', tap, re.M))
    assert counts == {
        'pass': '2', 'fail': '0', 'skipped': '0', 'todo': '0', 'cancelled': '0'}
    artifact = folder / 'index.html'
    data = urlopen(base + preview, timeout=10).read()
    assert data == artifact.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    assert digest == project['development']['sha256']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(viewport={'width': 360, 'height': 740})
        for url in [base + preview, artifact.as_uri()]:
            page.goto(url)
            if records:
                assert page.locator('h1').inner_text() == 'Inventar'
                page.click('#save')
                assert page.locator('article').count() == 0
                for field, value in zip(['Artikel', 'Menge', 'Lagerort'], ['Lampe', '3', 'Büro']):
                    page.get_by_label(field).fill(value)
                page.click('#save')
                page.get_by_text('Bearbeiten', exact=True).click()
                page.get_by_label('Menge').fill('8')
                page.click('#save')
                page.get_by_label('Suche').fill('Keller')
                assert page.locator('article').count() == 0
                page.get_by_label('Suche').fill('büro')
                assert page.locator('article').count() == 1
                if url.startswith('file:'):
                    page.reload()
                assert 'Menge: 8' in page.locator('article').inner_text()
                assert page.evaluate('document.documentElement.scrollWidth <= 360')
                page.get_by_text('Löschen', exact=True).click()
                assert page.locator('article').count() == 1
                page.get_by_text('Wirklich löschen?', exact=True).click()
                assert page.locator('article').count() == 0
                continue
            assert page.locator('h1').inner_text() == 'Reisefertig'
            page.click('button')
            assert page.locator('label').count() == 3
            page.locator('label').first.click()
            page.fill('input[type=text]', 'Ladekabel')
            page.click('button')
            assert page.locator('output').inner_text() == '1 von 4 erledigt'
            assert page.evaluate('document.documentElement.scrollWidth <= 360')
            if url.startswith('file:'):
                page.reload()
                assert page.locator('output').inner_text() == '1 von 4 erledigt'
        browser.close()
    run = str(uuid.uuid4())
    info = {'sha256': digest, 'bytes': len(data)}
    report = {
        'build': {'status': 'passed', 'artifact': {'path': 'index.html', **info}},
        'tests': {'status': 'passed', 'passed': int(counts['pass']), 'failed': 0, 'skipped': 0, 'runId': run},
        'userFlow': {'smoke': {'status': 'passed', 'runId': run},
                     'download': {'status': 'passed', 'url': preview, **info}}}
    (folder / 'verification.json').write_text(json.dumps(report, indent=2))
    completion = json.load(urlopen(base + api + '/completion', timeout=10))
    assert completion['productGateReady'] and completion['liveViewAvailable'], completion
    assert any("JSON-Export" in hint for hint in completion["suggestions"])
    print(folder, report, completion['blockers'])


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Assertions required')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    root = Path(tempfile.mkdtemp(prefix='list-villa-'))
    work = root / 'work'
    env = dict(os.environ, PORT=str(port), HOST='127.0.0.1', VF_DB=str(root / 'db'),
               VF_WORKSPACE=str(work), DEEP_DIR=str(root / 'deep'))
    env.pop('VF_TEST', None)
    base = f'http://127.0.0.1:{port}'
    hub = subprocess.Popen(['node', 'server/server.mjs'], env=env)
    try:
        for _ in range(60):
            if hub.poll() is not None:
                raise RuntimeError('Hub exited')
            try:
                urlopen(base + '/api/health', timeout=2).close()
                break
            except OSError:
                time.sleep(.2)
        else:
            raise TimeoutError('Hub startup')
        verify(base, work)
        verify(base, work, records=True)
    finally:
        hub.terminate()
        hub.wait(timeout=10)
