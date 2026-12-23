'use strict';
// Villa 36 - Intelligent Content Creator: schlanker, dependency-freier MVP-Server.
const http = require('node:http');
const { generateIdea, listIdeas, addIdea, removeIdea } = require('./lib/store.js');

const PORT = Number(process.env.PORT || 3000);

function send(res, code, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100000) throw new Error('payload_too_large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, { ok: true, service: 'content-creator', ideas: listIdeas().length });
  }
  if (req.method === 'GET' && url.pathname === '/api/ideas') {
    return send(res, 200, { ideas: listIdeas() });
  }
  if (req.method === 'POST' && url.pathname === '/api/ideas') {
    return readJson(req)
      .then((body) => {
        const prompt = String(body.prompt || '').trim();
        if (prompt.length < 3) return send(res, 422, { error: 'prompt_too_short', message: 'Bitte mindestens 3 Zeichen.' });
        const idea = addIdea(generateIdea(prompt));
        return send(res, 201, { idea });
      })
      .catch((err) => send(res, 400, { error: 'invalid_request', message: String(err.message || err) }));
  }
  if (req.method === 'DELETE' && parts[0] === 'api' && parts[1] === 'ideas' && parts[2]) {
    const removed = removeIdea(parts[2]);
    if (!removed) return send(res, 404, { error: 'not_found' });
    return send(res, 200, { removed: removed.id });
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    const html = require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  return send(res, 404, { error: 'not_found' });
}

function createServer() {
  return http.createServer((req, res) => {
    try { handler(req, res); } catch (err) { send(res, 500, { error: 'internal', message: String(err.message || err) }); }
  });
}

if (require.main === module) {
  createServer().listen(PORT, () => console.log(`content-creator laeuft auf Port ${PORT}`));
}

module.exports = { createServer, generateIdea };
