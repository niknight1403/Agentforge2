#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const TAG_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function parseAndroidVersionName(gradleText) {
  const matches = [...gradleText.matchAll(/^\s*versionName\s*=\s*"([^"\r\n]+)"\s*$/gm)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one versionName declaration; found ${matches.length}.`);
  }
  const version = matches[0][1];
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Android versionName is not canonical MAJOR.MINOR.PATCH: ${version}`);
  }
  return version;
}

export function validateAndroidReleaseTag(tag, gradleText) {
  const match = TAG_PATTERN.exec(tag);
  if (!match) {
    throw new Error(`Release tag must use vMAJOR.MINOR.PATCH: ${tag}`);
  }
  const tagVersion = tag.slice(1);
  const appVersion = parseAndroidVersionName(gradleText);
  if (tagVersion !== appVersion) {
    throw new Error(`Tag ${tag} does not match Android versionName ${appVersion}.`);
  }
  return appVersion;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , tag, gradlePath = 'app/build.gradle.kts'] = process.argv;
  if (!tag) {
    console.error('Usage: node scripts/validate-android-release-tag.mjs vMAJOR.MINOR.PATCH [path/to/build.gradle.kts]');
    process.exit(2);
  }
  try {
    const version = validateAndroidReleaseTag(tag, readFileSync(gradlePath, 'utf8'));
    console.log(`Validated Android release tag ${tag} for versionName ${version}.`);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
