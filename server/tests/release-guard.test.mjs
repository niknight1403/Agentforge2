import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = readFileSync(resolve(root, '.github/workflows/build-apk.yml'), 'utf8');
const publishJob = workflow.slice(workflow.indexOf('  publish-release:'));
const runStart = publishJob.indexOf('          [[ "$TAG" =~');
assert.ok(runStart >= 0, 'Publish script found in release-only job');
const block = publishJob.slice(runStart).split('\n').map((line) => line.startsWith('          ') ? line.slice(10) : line).join('\n');

const BUILD = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function runPublish({ tag = 'v1.67.0', tagSha = BUILD, apiCode = '0', releaseViewCode = '1' } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'villaforge-release-guard-'));
  mkdirSync(join(cwd, 'release-assets/apk'), { recursive: true });
  mkdirSync(join(cwd, 'release-assets/web'), { recursive: true });
  mkdirSync(join(cwd, 'docs/releases'), { recursive: true });
  writeFileSync(join(cwd, 'release-assets/apk/VillaForge.apk'), 'apk');
  writeFileSync(join(cwd, 'release-assets/web/VillaForge-Web.zip'), 'web');
  writeFileSync(join(cwd, 'docs/releases/v1.67.0.md'), '## VillaForge 1.67.0\n');

  const script = [
    'set -euo pipefail',
    'gh() {',
    '  if [ "$1" = api ]; then printf %s "$GH_TAG_SHA"; return "$GH_API_CODE"; fi',
    '  if [ "$1" = release ] && [ "$2" = view ]; then return "$GH_RELEASE_VIEW_CODE"; fi',
    '  if [ "$1" = release ] && [ "$2" = create ]; then echo RELEASE_CREATE; return 0; fi',
    '  echo "unexpected gh call: $*" >&2; return 2',
    '}',
    `TAG=${JSON.stringify(tag)}`,
    `VF_BUILD_SHA=${BUILD}`,
    'GITHUB_REPOSITORY=example/repo',
    block
  ].join('\n');

  try {
    const out = execFileSync('bash', ['-c', script], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GH_TAG_SHA: tagSha,
        GH_API_CODE: apiCode,
        GH_RELEASE_VIEW_CODE: releaseViewCode
      }
    });
    return { code: 0, out };
  } catch (error) {
    return { code: error.status, out: String(error.stdout || ''), err: String(error.stderr || '') };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('fehlender oder ungueltiger Release-Tag wird fail-closed abgewiesen', () => {
  for (const tag of ['', 'release-1.67.0', 'v01.67.0']) {
    const result = runPublish({ tag });
    assert.equal(result.code, 1, `Tag ${JSON.stringify(tag)} muss abgewiesen werden`);
    assert.doesNotMatch(result.out, /RELEASE_CREATE/);
  }
});

test('fehlerhafte, leere oder null Tag-SHA-Antworten verhindern die Veroeffentlichung', () => {
  for (const answer of ['{"message":"Not Found"}', '', 'null']) {
    const result = runPublish({ tagSha: answer });
    assert.equal(result.code, 1, `Antwort ${JSON.stringify(answer)} muss fail-closed abgewiesen werden`);
    assert.doesNotMatch(result.out, /RELEASE_CREATE/);
  }
});

test('ein Tag auf einem anderen Commit als der verifizierte Build wird abgewiesen', () => {
  const result = runPublish({ tagSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' });
  assert.equal(result.code, 1);
  assert.match(result.out, /no longer points at the built commit/);
  assert.doesNotMatch(result.out, /RELEASE_CREATE/);
});

test('ein vorhandenes GitHub Release wird nicht veraendert oder ueberschrieben', () => {
  const result = runPublish({ releaseViewCode: '0' });
  assert.equal(result.code, 1);
  assert.match(result.out, /already exists/);
  assert.doesNotMatch(result.out, /RELEASE_CREATE/);
});

test('nur ein passender Tag mit verifizierten Assets und Notizen darf ein neues Release erstellen', () => {
  const result = runPublish();
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /RELEASE_CREATE/);
});
