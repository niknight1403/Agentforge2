import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMcpToolCall } from '../mcp-http-policy.mjs';

test('accepts bounded MCP tool calls with a positive Villa ID', () => {
  assert.deepEqual(validateMcpToolCall({
    name: 'project_status',
    arguments: { villa_id: '42', args: { includeFiles: true } }
  }), {
    ok: true,
    name: 'project_status',
    villaId: 42,
    toolArgs: { includeFiles: true }
  });
});

test('supports flat tool arguments while retaining Villa context', () => {
  assert.deepEqual(validateMcpToolCall({
    name: 'project_status',
    arguments: { villaId: 7, limit: 5 }
  }), {
    ok: true,
    name: 'project_status',
    villaId: 7,
    toolArgs: { villaId: 7, limit: 5 }
  });
});

test('rejects malformed names, argument containers and Villa identifiers', () => {
  const invalid = [
    null,
    { name: '', arguments: { villa_id: 1 } },
    { name: 'x'.repeat(161), arguments: { villa_id: 1 } },
    { name: 'tool', arguments: [] },
    { name: 'tool', arguments: { villa_id: 0 } },
    { name: 'tool', arguments: { villa_id: '01' } },
    { name: 'tool', arguments: { villa_id: Number.MAX_SAFE_INTEGER + 1 } },
    { name: 'tool', arguments: { villa_id: 1, args: [] } }
  ];
  for (const params of invalid) assert.equal(validateMcpToolCall(params).ok, false);
});

test('rejects oversized tool argument payloads', () => {
  const result = validateMcpToolCall({
    name: 'project_status',
    arguments: { villa_id: 1, args: { value: 'x'.repeat(64 * 1024) } }
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /65536-byte/);
});
