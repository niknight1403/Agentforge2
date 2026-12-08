#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { inspectManifest } from '../server/public/werkzeug-schmiede/manifest.mjs';

function inspect(project) {
  const directory = path.resolve(project);
  return inspectManifest(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'), path.basename(directory));
}

let result;
try {
  result = { ok: true, ...inspect(process.argv[2] || '.') };
} catch (error) {
  result = { ok: false, error: 'package.json fehlt oder ist ungültig.' };
  process.exitCode = 1;
}
result.checkedAt = new Date().toISOString();
const target = fileURLToPath(new URL('./.projekt-check.json', import.meta.url));
const temporary = target + '.' + randomUUID();
try {
  fs.writeFileSync(temporary, JSON.stringify(result), { mode: 0o600 });
  fs.renameSync(temporary, target);
} finally {
  fs.rmSync(temporary, { force: true });
}
console.log(JSON.stringify(result, null, 2));
