import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const cloudStorage=process.env.VF_STORAGE_ENABLED==='1'
 ? await (await import('./cloud-storage.mjs')).connectStorage() : null;
const DB_PATH = process.env.VF_DB || resolve(process.cwd(), 'server/data/villaforge.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS villas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  idea TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CREATED',
  max_agents INTEGER NOT NULL DEFAULT 1000,
  autonomy INTEGER NOT NULL DEFAULT 1,
  route_strategy TEXT NOT NULL DEFAULT 'ROTATE',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'WORKER',
  system_prompt TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'IDLE',
  is_root INTEGER NOT NULL DEFAULT 0,
  parent_id INTEGER,
  permissions INTEGER NOT NULL DEFAULT 127,
  autonomy_level INTEGER NOT NULL DEFAULT 3,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  agent_id INTEGER,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING',
  priority INTEGER NOT NULL DEFAULT 5,
  result TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  agent_id INTEGER,
  scope TEXT NOT NULL DEFAULT 'villa',
  kind TEXT NOT NULL DEFAULT 'FACT',
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  importance INTEGER NOT NULL DEFAULT 5,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  agent_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tool TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  key_env TEXT NOT NULL DEFAULT '',
  is_free INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 10,
  weight INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'NEW',
  ok INTEGER NOT NULL DEFAULT 0,
  fail INTEGER NOT NULL DEFAULT 0,
  last_used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  villa_id INTEGER,
  agent_id INTEGER,
  tool TEXT NOT NULL,
  args TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  allowed INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  path TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'PATH',
  meta TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  pwhash TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  plan TEXT NOT NULL DEFAULT 'free',
  tokens_used INTEGER NOT NULL DEFAULT 0,
  tokens_reset_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  /* v1.44.0 — Dauerhaft-Unlimited (Nutzerdirektive): 1 = keine Quotas,
     keine Token-Drosselung. token_budget='UNLIMITED' dokumentiert das im Datensatz. */
  is_unlimited INTEGER NOT NULL DEFAULT 0,
  token_budget TEXT DEFAULT 'DEFAULT'
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'ANALYSIS',
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
`);

// Migrationen fuer bestehende Datenbanken: fehlende Spalten nachtragen.
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn('villas', 'source_path', "TEXT NOT NULL DEFAULT ''");
ensureColumn('villas', 'mode', "TEXT NOT NULL DEFAULT 'BUILD'");
ensureColumn('villas', 'auto_rounds', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'pwhash', 'TEXT');
ensureColumn('users', 'updated_at', 'INTEGER');
ensureColumn('users', 'is_unlimited', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'token_budget', "TEXT DEFAULT 'DEFAULT'");
ensureColumn('villas', 'vision', "TEXT NOT NULL DEFAULT ''");
ensureColumn('routes', 'cooldown_until', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('routes', 'lat_ms', 'INTEGER');
ensureColumn('routes', 'tokens', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('routes', 'dead', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('tasks', 'retry_count', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('tasks', 'started_at', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('tasks', 'duration_ms', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('tasks', 'assignments', 'INTEGER NOT NULL DEFAULT 0');

db.exec(`
CREATE INDEX IF NOT EXISTS idx_tasks_villa_status ON tasks(villa_id, status, priority, id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_agents_villa ON agents(villa_id);
CREATE INDEX IF NOT EXISTS idx_memories_villa ON memories(villa_id, importance, id);
CREATE INDEX IF NOT EXISTS idx_messages_villa ON messages(villa_id, id);
CREATE INDEX IF NOT EXISTS idx_audit_villa ON audit(villa_id, id);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit(ts);
CREATE INDEX IF NOT EXISTS idx_reports_villa ON reports(villa_id, id);
CREATE INDEX IF NOT EXISTS idx_sources_villa ON sources(villa_id);
CREATE INDEX IF NOT EXISTS idx_villas_status ON villas(status, autonomy);
`);

export const now = () => Date.now();

db.exec(`
CREATE TABLE IF NOT EXISTS council (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  round INTEGER NOT NULL,
  participants TEXT NOT NULL DEFAULT '',
  messages TEXT NOT NULL DEFAULT '[]',
  proposals TEXT NOT NULL DEFAULT '[]',
  scores TEXT NOT NULL DEFAULT '[]',
  dissent TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_council_villa ON council(villa_id, id);');

// Protokoll der Build-Ergebnisse: Grundlage fuer build_green_rate und
// time_to_first_working (siehe server/telemetry.mjs).
db.exec(`
CREATE TABLE IF NOT EXISTS build_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'unknown',
  ok INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  finished_at INTEGER,
  error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_build_events_villa ON build_events(villa_id, ok);');
// Migration: Abschlusszeitpunkt wird fuer time_to_first_working gebraucht.
ensureColumn('build_events', 'finished_at', 'INTEGER');

// Migration fuer bestehende Datenbanken (Tabelle existiert an dieser Stelle).
ensureColumn('council', 'scores', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('council', 'dissent', "TEXT NOT NULL DEFAULT '[]'");

// Explicit, Villa-scoped agent-to-agent messages; content is only exposed to the addressed agent.
db.exec(`
CREATE TABLE IF NOT EXISTS agent_communications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  villa_id INTEGER NOT NULL,
  from_agent_id INTEGER NOT NULL,
  to_agent_id INTEGER NOT NULL,
  task_id INTEGER,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_agent_communications_inbox ON agent_communications(villa_id,to_agent_id,read_at,id);
CREATE INDEX IF NOT EXISTS idx_agent_communications_pair ON agent_communications(villa_id,from_agent_id,to_agent_id,id);
`);
