import {prepareProjectStage,collectProjectStage,disposeProjectStage} from './project-stage.mjs';
import {executeInvocation} from './project-process.mjs';
import {projectExecution} from './project-execution.mjs';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync, cpSync, realpathSync, chmodSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';

/**
 * Werkzeuge fuer den Zugriff auf den Quellcode einer bestehenden App.
 *
 * Sicherheitsmodell: Alle Pfad-Werkzeuge bleiben strikt innerhalb des
 * freigegebenen Projektordners. Absolute Pfade und ".." werden aufgeloest und
 * anschliessend gegen die Wurzel geprueft, sodass kein Ausbruch moeglich ist.
 * Die Ausfuehrung von Befehlen laeuft ueber eine Whitelist ohne Shell und
 * ausschliesslich mit Arbeitsverzeichnis innerhalb des Projekts.
 */

const IGNORE_DIRS = new Set([
  'node_modules', '.git', 'build', 'dist', 'out', '.gradle', '.idea',
  'venv', '.venv', '__pycache__', 'target', 'vendor', '.next', 'coverage'
]);

const TEXT_EXT = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.txt', '.yml', '.yaml',
  '.kt', '.kts', '.java', '.py', '.rb', '.go', '.rs', '.c', '.h', '.cpp', '.cs', '.php',
  '.html', '.css', '.scss', '.sql', '.sh', '.xml', '.gradle', '.toml', '.env.example'
]);

function isInside(root, target) {
  const rel = relative(root, target);
  return !rel.startsWith('..') && (rel === '' || resolve(root, rel) === target);
}

function resolveExistingAncestor(target) {
  let current = target;
  const suffix = [];
  while (true) {
    try {
      return resolve(realpathSync(current), ...suffix);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return null;
      const parent = dirname(current);
      if (parent === current) return null;
      suffix.unshift(basename(current));
      current = parent;
    }
  }
}

/** Resolve a project path without following symlinks outside the project root. */
export function safePath(root, candidate, { absoluteMode = 'relative' } = {}) {
  const rootAbs = resolveExistingAncestor(resolve(root));
  if (!rootAbs) return null;

  const raw = String(candidate || '.');
  const normalized = absoluteMode === 'within-root' ? raw : raw.replace(/^\/+/, '');
  const target = resolve(rootAbs, normalized);
  if (!isInside(rootAbs, target)) return null;

  const canonicalTarget = resolveExistingAncestor(target);
  return canonicalTarget && isInside(rootAbs, canonicalTarget) ? canonicalTarget : null;
}

export function isTextFile(path) {
  return TEXT_EXT.has(extname(path).toLowerCase());
}

function walk(dir, root, out, limit) {
  if (out.length >= limit) return;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (out.length >= limit) return;
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      walk(join(dir, entry.name), root, out, limit);
    } else if (entry.isFile()) {
      const full = join(dir, entry.name);
      let size = 0;
      try { size = statSync(full).size; } catch { continue; }
      out.push({ path: relative(root, full), size });
    }
  }
}

/** Liefert den Dateibaum eines Projekts als Liste. */
export function projectTree(root, limit = 400) {
  const out = [];
  walk(resolve(root), resolve(root), out, limit);
  return out;
}

/** Fasst ein Projekt zusammen: Sprachen, Dateizahl, wichtige Dateien. */
export function projectSummary(root) {
  const abs = resolve(root);
  if (!existsSync(abs)) return { exists: false, files: 0, languages: [], highlights: [], bytes: 0 };
  const tree = projectTree(abs, 3000);
  const byExt = new Map();
  let bytes = 0;
  for (const f of tree) {
    const ext = extname(f.path).toLowerCase() || '(ohne)';
    byExt.set(ext, (byExt.get(ext) || 0) + 1);
    bytes += f.size;
  }
  const languages = [...byExt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map(([ext, count]) => ({ ext, count }));
  const highlights = tree
    .filter((f) => /(^|\/)(package\.json|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|requirements\.txt|pyproject\.toml|Cargo\.toml|go\.mod|README\.md|docker-compose\.ya?ml|Dockerfile)$/i.test(f.path))
    .map((f) => f.path)
    .slice(0, 25);
  return { exists: true, files: tree.length, languages, highlights, bytes, tree: tree.slice(0, 200) };
}

/** Sucht einen Text in allen Textdateien des Projekts. */
export function searchProject(root, query, limit = 60) {
  const abs = resolve(root);
  const needle = String(query || '').toLowerCase();
  if (!needle) return [];
  const hits = [];
  for (const f of projectTree(abs, 3000)) {
    if (hits.length >= limit) break;
    if (!isTextFile(f.path) || f.size > 400_000) continue;
    let text;
    try { text = readFileSync(join(abs, f.path), 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        hits.push({ path: f.path, line: i + 1, text: lines[i].trim().slice(0, 200) });
        if (hits.length >= limit) break;
      }
    }
  }
  return hits;
}

export function readProjectFile(root, relPath, maxBytes = 40_000) {
  const full = safePath(root, relPath);
  if (!full || !existsSync(full)) return { ok: false, error: 'Datei nicht gefunden' };
  if (!statSync(full).isFile()) return { ok: false, error: 'Kein regulaerer Datei-Pfad' };
  try {
    const text = readFileSync(full, 'utf8');
    return { ok: true, content: text.slice(0, maxBytes), truncated: text.length > maxBytes };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

/* ------------------------------------------------------------------ */
/* Ausfuehrung von Befehlen (Build, Tests)                             */
/* ------------------------------------------------------------------ */

/**
 * Erlaubte Programme mit erlaubten Unterbefehlen.
 *
 * Bewusst NICHT erlaubt sind Befehle, die Software nachladen (npm install,
 * npx, pip install). Damit kann ein Agent zwar bauen und testen, aber keine
 * fremden Pakete in das Projekt ziehen. Git ist mit Lese- und Commit-Befehlen
 * erlaubt (auch fuer den MRR-Wellenauftrag "Feature + Commit-Verifikation"),
 * aber ohne Push/Pull: Fernoperationen bleiben beim Menschen.
 * Es gibt keine Shell und keine Verkettung, Argumente werden nicht interpretiert.
 */
const COMMAND_POLICY = {
  npm: ['run', 'test', 'run-script', 'ls', 'list', 'why'],
  node: 'SCRIPT',
  python3: 'SCRIPT',
  python: 'SCRIPT',
  gradle: ['test', 'build', 'assemble', 'check', 'tasks'],
  // Rust projects (e.g. NexusSphere) run only offline build/test commands in the pinned sandbox.
  cargo: ['test', 'build', 'check', 'clippy', 'fmt', 'metadata'],
  // Git fuer echte Commits aus der Villa heraus: bewusst KEIN push/pull/fetch/remote.
  git: ['status', 'diff', 'add', 'commit', 'log', 'restore', 'show', 'branch', 'rev-parse']
};

// Inline-Auswertung umgeht jede Pfadpruefung und ist daher gesperrt.
const INLINE_EVAL = new Set(['-e', '--eval', '-c', '--command', '-p', '--print']);

// Argumente, die Netzwerk, Verkettung oder Ausbruch ermoeglichen.
const FORBIDDEN_ARGS = /(\|\||&&|;|`|\$\(|>|<|(^|\s)(--registry|--index-url|--extra-index-url|--global|-g|--force|--unsafe-perm|--ignore-scripts)(\s|$))|(https?:\/\/|git@)/i;


/**
 * Globale Obergrenze fuer gleichzeitige Projektbefehle (npm/gradle/node ...).
 * Die Dauerentwicklung jeder Villa stoesst Builds und Tests an (bis 180 s).
 * Ohne Grenze verdraengen dutzende parallela Build-Prozesse auf wenigen
 * Kernen den Hub und Ollama. FIFO-Schlange, Default 1 gleichzeitig.
 */
const CMD_MAX = Math.max(1, Number(process.env.VF_CMD_MAX_CONCURRENT ?? 1) || 1);
let cmdActive = 0;
const cmdWaiting = [];
function cmdAcquire() {
  if (cmdActive < CMD_MAX) { cmdActive += 1; return Promise.resolve(); }
  return new Promise((r) => cmdWaiting.push(r));
}
function cmdRelease() {
  const next = cmdWaiting.shift();
  if (next) next(); else cmdActive = Math.max(0, cmdActive - 1);
}
export function cmdGateStatus() {
  return { max: CMD_MAX, active: cmdActive, queued: cmdWaiting.length };
}

/**
 * Fuehrt einen Befehl im Projektordner aus. Der Aufruf dient dem Bauen und
 * Testen, nicht dem Nachladen fremder Software.
 */
export function runCommand(root, binary, args = [], timeoutMs = 120_000) {
  return new Promise((resolvePromise) => {
    const bin = String(binary || '').trim();
    if (!(bin in COMMAND_POLICY)) {
      return resolvePromise({ ok: false, error: `Befehl nicht erlaubt: ${bin}` });
    }
    const list = Array.isArray(args) ? args.map(String) : [];

    if (list.some((a) => INLINE_EVAL.has(a))) {
      return resolvePromise({ ok: false, error: 'Inline-Auswertung ist gesperrt. Nutze eine Skriptdatei im Projekt.' });
    }

    const policy = COMMAND_POLICY[bin];
    if (Array.isArray(policy)) {
      const sub = list.find((a) => !a.startsWith('-'));
      if (!sub || !policy.includes(sub)) {
        return resolvePromise({ ok: false, error: `Unterbefehl nicht erlaubt: ${sub || '(keiner)'}. Erlaubt: ${policy.join(', ')}` });
      }
    } else if (policy === 'SCRIPT') {
      // Nur eine Skriptdatei im Projekt, kein Inline-Code, keine Fremdquelle.
      const script = list.find((a) => !a.startsWith('-'));
      if (!script) return resolvePromise({ ok: false, error: 'Skriptpfad fehlt' });
      const full = safePath(root, script);
      if (!full || !existsSync(full)) {
        return resolvePromise({ ok: false, error: `Skript nicht im Projekt gefunden: ${script}` });
      }
    }
    if (list.some((a) => FORBIDDEN_ARGS.test(a))) {
      return resolvePromise({ ok: false, error: 'Argument nicht erlaubt (Netzwerk, Verkettung oder Ausbruch)' });
    }

    const cwd = resolve(root);
    if (!existsSync(cwd)) return resolvePromise({ ok: false, error: 'Projektordner fehlt' });

    let invocation;
    try{invocation=projectExecution(cwd,bin,list);}catch(error){return resolvePromise({ok:false,error:error.message});}

    // Das Zeitlimit zaehlt ab dem tatsaechlichen Start, nicht ab dem Warten.
    cmdAcquire().then(() => {
      let stage=null;
      try{
        if(process.env.VF_PROJECT_SANDBOX==='docker'){
          stage=prepareProjectStage(cwd);
          invocation=projectExecution(stage.work,bin,list);
        }
      }catch(error){if(stage)disposeProjectStage(stage);cmdRelease();return resolvePromise({ok:false,error:error.message});}
      executeInvocation(invocation, {
        cwd:stage?.work||cwd,
        timeout: timeoutMs,
        maxBuffer: 2_000_000,
        // Dienste starten mit magerem PATH (pm2/systemd): dann findet die
        // Pruefung python3 und Co. nicht, obwohl sie installiert sind. Die
        // Standardverzeichnisse stehen deshalb immer vorn.
        env: {
          PATH: [process.env.PATH, '/usr/local/sbin', '/usr/local/bin', '/usr/sbin', '/usr/bin', '/sbin', '/bin'].filter(Boolean).join(':'),
          HOME: process.env.HOME, NODE_ENV: process.env.NODE_ENV, LANG: process.env.LANG || 'C.UTF-8', CI: '1'
        }
      }, (err, stdout, stderr) => {

        let artifacts=null;
        try{if(stage&&!err)artifacts=collectProjectStage(stage);}catch(error){err=error;}
        finally{try{if(stage)disposeProjectStage(stage);}catch(error){err=err||error;}cmdRelease();}
        const out = `${stdout || ''}${stderr || ''}`.trim();
        resolvePromise({
          ok: !err,
          ...(artifacts&&!err?{artifacts}:{}),
          code: err?.code ?? 0,
          output: out.slice(-6000),
          error: err ? String(err.message || err).slice(0, 400) : null
        });
      });
    });
  });
}

export const ALLOWED = Object.entries(COMMAND_POLICY).map(([bin, subs]) => Array.isArray(subs) ? `${bin} (${subs.join('|')})` : `${bin} (Skriptdatei im Projekt)`);

/**
 * One pinned, network-isolated Docker container performs offline dependency
 * installation, build and tests. A trusted runner is written only into the
 * temporary stage, and invokes npm with shell:false. The npm cache must be
 * preloaded in the pinned image or available in the stage cache.
 */
function makeDisposableCacheWritable(directory) {
  // Docker runs as an unprivileged UID even when the Hub itself runs as root.
  // The copied cache is disposable, so grant that container UID read/write
  // access without changing permissions on the shared host cache.
  chmodSync(directory,0o777);
  for(const entry of readdirSync(directory,{withFileTypes:true})) {
    const target=join(directory,entry.name);
    if(entry.isSymbolicLink()) throw Error('PROJECT_SANDBOX_NPM_CACHE_SYMLINK');
    if(entry.isDirectory()) makeDisposableCacheWritable(target);
    else if(entry.isFile()) chmodSync(target,0o666);
    else throw Error('PROJECT_SANDBOX_NPM_CACHE_ENTRY_INVALID');
  }
}

export async function runGenerationChecks(root, timeoutMs = 120_000) {
  if (process.env.VF_PROJECT_SANDBOX !== 'docker') return { ok:false, error:'GENERATION_DOCKER_SANDBOX_REQUIRED' };
  if (!process.env.VF_NPM_CACHE_DIR) return { ok:false, error:'GENERATION_NPM_CACHE_REQUIRED' };
  const packagePath = join(resolve(root), 'package.json');
  if (!existsSync(packagePath)) return { ok:false, error:'NO_PACKAGE_MANIFEST' };
  let pkg;
  try { pkg=JSON.parse(readFileSync(packagePath,'utf8')); }
  catch { return { ok:false, error:'PACKAGE_MANIFEST_INVALID' }; }
  if (!pkg.scripts?.build || !pkg.scripts?.test) return { ok:false, error:'BUILD_OR_TEST_SCRIPT_MISSING' };
  await cmdAcquire();
  let stage=null;
  try {
    stage=prepareProjectStage(root);
    const runnerName='.vf-generation-runner-'+randomUUID()+'.cjs';
    const runnerPath=join(stage.work,runnerName);
    const runner=String.raw`const { spawnSync } = require('node:child_process');
const env = { ...process.env, HOME: '/tmp', CI: '1', npm_config_cache: '/npm-cache' };
const commands = [
  ['install', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--no-progress', '--cache=/npm-cache']],
  ['build', ['run', 'build']],
  ['test', ['test']]
];
for (const [label, args] of commands) {
  process.stdout.write('[generation-check] ' + label + '\\n');
  const result = spawnSync('npm', args, { cwd: '/workspace', env, stdio: 'inherit', shell: false });
  if (result.error) { process.stderr.write(String(result.error.message || result.error)); process.exit(1); }
  if (result.status !== 0) process.exit(Number.isInteger(result.status) ? result.status : 1);
}
`;
    writeFileSync(runnerPath,runner,{encoding:'utf8',mode:0o600});
    // Copy the trusted prewarmed cache into this disposable job stage. Generated
    // build/test scripts never receive the shared host cache mount.
    const sharedCache=realpathSync(process.env.VF_NPM_CACHE_DIR);
    if(!statSync(sharedCache).isDirectory()||sharedCache==='/'||/[\r\n,]/.test(sharedCache)) throw Error('PROJECT_SANDBOX_NPM_CACHE_INVALID');
    const jobCache=join(stage.owner,'npm-cache');
    mkdirSync(jobCache,{recursive:true,mode:0o700});
    // Preserve links during copy so makeDisposableCacheWritable rejects them instead of following them.
    cpSync(sharedCache,jobCache,{recursive:true,dereference:false,force:true});
    makeDisposableCacheWritable(jobCache);
    const invocation=projectExecution(stage.work,'node',[runnerName],{npmCachePath:jobCache});
    const result=await new Promise(resolvePromise=>{
      executeInvocation(invocation,{
        cwd:stage.work,timeout:timeoutMs,maxBuffer:2_000_000,
        env:{
          PATH:[process.env.PATH,'/usr/local/sbin','/usr/local/bin','/usr/sbin','/usr/bin','/sbin','/bin'].filter(Boolean).join(':'),
          HOME:'/tmp',NODE_ENV:'test',LANG:process.env.LANG||'C.UTF-8',CI:'1'
        }
      },(error,stdout,stderr)=>resolvePromise({
        ok:!error,code:error?.code??0,
        output:(String(stdout||'')+String(stderr||'')).trim().slice(-6000),
        error:error?String(error.message||error).slice(0,400):null
      }));
    });
    if(!result.ok)return {ok:false,stage:'install-build-test',...result};
    const artifacts=collectProjectStage(stage);
    return {ok:true,build:{ok:true},tests:{ok:true},artifacts};
  } catch(error) {
    return {ok:false,stage:'sandbox',error:String(error?.code||error?.message||error).slice(0,400)};
  } finally {
    try { if(stage)disposeProjectStage(stage); } catch {}
    cmdRelease();
  }
}
