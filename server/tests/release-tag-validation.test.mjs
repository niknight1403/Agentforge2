import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseAndroidVersionName, validateAndroidReleaseTag } from '../../scripts/validate-android-release-tag.mjs';
import { VERSION as HUB_VERSION } from '../version.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const gradle = readFileSync(resolve(root, 'app/build.gradle.kts'), 'utf8');
const intakeWorkflow = readFileSync(resolve(root, '.github/workflows/villaforge-tag-intake.yml'), 'utf8');
const releaseWorkflow = readFileSync(resolve(root, '.github/workflows/build-apk.yml'), 'utf8');
const packageManifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const packageLock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'));

test('release tag validator accepts the current Android version', () => {
  assert.equal(validateAndroidReleaseTag('v1.67.0', gradle), '1.67.0');
});

test('release tag validator rejects a tag whose version differs from Android versionName', () => {
  assert.throws(() => validateAndroidReleaseTag('v1.67.1', gradle), /does not match Android versionName 1\.67\.0/);
});

test('release tag validator rejects non-canonical and malformed tags', () => {
  for (const tag of ['1.66.3', 'release-1.66.3', 'v1.66.3-rc.1', 'v01.66.3', 'v1.66']) {
    assert.throws(() => validateAndroidReleaseTag(tag, gradle), /must use vMAJOR\.MINOR\.PATCH/);
  }
});

test('Gradle version parser rejects missing or duplicate versionName declarations', () => {
  assert.throws(() => parseAndroidVersionName('android { versionCode = 1 }'), /found 0/);
  assert.throws(() => parseAndroidVersionName('versionName = "1.0.0"\nversionName = "1.0.1"'), /found 2/);
});

test('Gradle version parser rejects non-canonical app versions', () => {
  assert.throws(() => parseAndroidVersionName('versionName = "1.66.3-rc.1"'), /not canonical/);
});

test('prepared Hub, npm and Android versions are aligned and Android versionCode advances', () => {
  assert.equal(packageManifest.version, '1.67.0');
  assert.equal(packageLock.version, '1.67.0');
  assert.equal(packageLock.packages[''].version, '1.67.0');
  assert.equal(HUB_VERSION, '1.67.0');
  assert.match(gradle, /^\s*versionCode\s*=\s*85\s*$/m);
});

test('tag intake workflow is read-only and does not receive secrets', () => {
  assert.match(intakeWorkflow, /tags:\s*\n\s*- 'v\*'/);
  assert.match(intakeWorkflow, /permissions:\s*\n\s*contents: read/);
  assert.doesNotMatch(intakeWorkflow, /contents:\s*write|secrets\./);
  assert.match(intakeWorkflow, /name: villaforge-release-tag/);
});

test('privileged workflow revalidates tag provenance before building and publishing', () => {
  assert.match(releaseWorkflow, /workflows: \[Hub-Deploy, VillaForge Tag Intake\]/);
  assert.match(releaseWorkflow, /group: villaforge-apk-\$\{\{ github\.event\.workflow_run\.id \|\| github\.run_id \}\}/);
  assert.match(releaseWorkflow, /git merge-base --is-ancestor/);
  assert.match(releaseWorkflow, /head_repository\.full_name == github\.repository/);
  assert.match(releaseWorkflow, /needs: validate-version/);
  assert.match(releaseWorkflow, /RELEASE_TAG: \$\{\{ needs\.validate-version\.outputs\.release_tag \}\}/);
  const apkJob = releaseWorkflow.match(/^  apk:\n([\s\S]*?)(?=^  publish-release:)/m)?.[1] ?? '';
  const publishJob = releaseWorkflow.match(/^  publish-release:\n([\s\S]*)$/m)?.[1] ?? '';
  assert.match(apkJob, /contents: read/);
  assert.doesNotMatch(apkJob, /contents: write|GitHub-Release mit getesteter APK erstellen/);
  assert.match(publishJob, /contents: write/);
  assert.match(publishJob, /github\.event\.workflow_run\.name == 'VillaForge Tag Intake'/);
  assert.match(publishJob, /needs: \[validate-version, apk\]/);
  assert.match(releaseWorkflow, /aapt.*dump.*badging/s);
  assert.match(releaseWorkflow, /immutable and will not be overwritten/);
  assert.doesNotMatch(releaseWorkflow, /--clobber|refs\/heads\/main'\s*\n\s*TAG=/);
});
