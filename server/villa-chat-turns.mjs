import { db, now } from './db.mjs';

db.exec(`
  CREATE TABLE IF NOT EXISTS villa_chat_turns (
    villa_id INTEGER NOT NULL REFERENCES villas(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL,
    request_id TEXT NOT NULL,
    agent_id INTEGER NOT NULL,
    request_message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    reply_message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
    status INTEGER,
    metadata TEXT,
    PRIMARY KEY (villa_id, user_id, request_id)
  )
`);

export const isChatRequestId = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

const insertMessage = db.prepare('INSERT INTO messages (villa_id, agent_id, role, content, created_at) VALUES (?,?,?,?,?)');

function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Atomically persist the sender's message and reserve its request ID. */
export function claimVillaChat({ villaId, userId, requestId, agentId, message }) {
  if (!requestId) {
    insertMessage.run(villaId, agentId, 'user', message, now());
    return { claimed: true };
  }
  return transaction(() => {
    const turn = db.prepare(`
      SELECT t.*, incoming.content AS incoming, reply.content AS reply
      FROM villa_chat_turns t
      JOIN messages incoming ON incoming.id = t.request_message_id
      LEFT JOIN messages reply ON reply.id = t.reply_message_id
      WHERE t.villa_id = ? AND t.user_id = ? AND t.request_id = ?
    `).get(villaId, userId, requestId);
    if (turn) {
      if (turn.agent_id !== agentId || turn.incoming !== message) {
        return { status: 409, body: { code: 'CHAT_REQUEST_CONFLICT', error: 'Diese Sende-ID gehört zu einer anderen Nachricht.' } };
      }
      if (turn.status === null) {
        return { status: 409, body: { code: 'CHAT_RESPONSE_PENDING', error: 'Nachricht gespeichert. Eine Antwort ist noch nicht bestätigt.', messageStored: true } };
      }
      const metadata = JSON.parse(turn.metadata);
      if (turn.status !== 200) return { status: turn.status, body: metadata };
      if (turn.reply === null) {
        return { status: 410, body: { code: 'CHAT_RESPONSE_EXPIRED', error: 'Die frühere Antwort ist nicht mehr verfügbar.', messageStored: true } };
      }
      return { status: 200, body: { ...metadata, agentId, answer: turn.reply, replayed: true } };
    }
    const messageId = Number(insertMessage.run(villaId, agentId, 'user', message, now()).lastInsertRowid);
    db.prepare(`
      INSERT INTO villa_chat_turns (villa_id, user_id, request_id, agent_id, request_message_id)
      VALUES (?,?,?,?,?)
    `).run(villaId, userId, requestId, agentId, messageId);
    return { claimed: true };
  });
}

/** Store a replayable result, but never duplicate message bodies or tool traces. */
export function finishVillaChat({ villaId, userId, requestId, agentId, status, body }) {
  const persistReply = () => status === 200
    ? Number(insertMessage.run(villaId, agentId, 'assistant', body.answer, now()).lastInsertRowid)
    : null;
  if (!requestId) return persistReply();
  return transaction(() => {
    // A Villa can be deleted while the model is running; do not resurrect content.
    const exists = db.prepare(`
      SELECT 1 FROM villa_chat_turns WHERE villa_id = ? AND user_id = ? AND request_id = ? AND status IS NULL
    `).get(villaId, userId, requestId);
    if (!exists) return null;
    const replyId = persistReply();
    const meta = status === 200 ? { route: body.route, model: body.model, offline: body.offline } : body;
    db.prepare(`
      UPDATE villa_chat_turns SET status = ?, metadata = ?, reply_message_id = ?
      WHERE villa_id = ? AND user_id = ? AND request_id = ?
    `).run(status, JSON.stringify(meta), replyId, villaId, userId, requestId);
    return replyId;
  });
}
