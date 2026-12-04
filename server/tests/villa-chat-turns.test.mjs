import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, now } from '../db.mjs';
import { claimVillaChat, finishVillaChat, isChatRequestId } from '../villa-chat-turns.mjs';

test('chat replays the persisted response, isolates actor IDs and follows message retention', () => {
  const villaId = Number(db.prepare('INSERT INTO villas (name, idea, created_at, updated_at) VALUES (?,?,?,?)')
    .run('Isolated test', '', now(), now()).lastInsertRowid);
  const input = {
    villaId, userId: 7, requestId: '4bf83dec-ac13-470a-886d-30cbc8d3ad08', agentId: 2, message: 'A message'
  };
  assert.ok(isChatRequestId(input.requestId));
  assert.deepEqual(claimVillaChat(input), { claimed: true });
  assert.equal(claimVillaChat(input).body.code, 'CHAT_RESPONSE_PENDING');
  assert.equal(claimVillaChat({ ...input, agentId: 3 }).body.code, 'CHAT_REQUEST_CONFLICT');
  assert.deepEqual(claimVillaChat({ ...input, userId: 8 }), { claimed: true });

  const content = { answer: 'Stored reply', route: 'r', model: 'm', offline: false, trace: ['not replayed'] };
  const id = finishVillaChat({ ...input, status: 200, body: content });
  assert.ok(id > 0);
  assert.equal(finishVillaChat({ ...input, status: 200, body: content }), null);
  assert.deepEqual(claimVillaChat(input), { status: 200, body: {
    agentId: 2, answer: 'Stored reply', route: 'r', model: 'm', offline: false, replayed: true
  } });
  assert.equal(claimVillaChat({ ...input, userId: 8 }).body.code, 'CHAT_RESPONSE_PENDING');

  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  assert.equal(claimVillaChat(input).status, 410);
  db.prepare('DELETE FROM messages WHERE villa_id = ?').run(villaId);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM villa_chat_turns').get().count, 0);
});
