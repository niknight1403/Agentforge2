'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_FILE = process.env.IDEAS_FILE || path.join(__dirname, '..', 'data', 'ideas.json');

const HOOKS = ['Sofort einsetzbar', 'In 5 Minuten umgesetzt', 'Ohne Budget startbar', 'Mit viralem Aufhaenger'];

function load() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function save(ideas) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(ideas, null, 2));
}

function generateIdea(prompt) {
  const clean = String(prompt).trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const keyword = words.sort((a, b) => b.length - a.length)[0] || 'Thema';
  const hook = HOOKS[clean.length % HOOKS.length];
  return {
    id: crypto.randomUUID(),
    prompt: clean,
    title: `${keyword.charAt(0).toUpperCase()}${keyword.slice(1)}: ${hook}`,
    format: /video|reel|clip/i.test(clean) ? 'video' : /newsletter|mail/i.test(clean) ? 'newsletter' : 'post',
    channel: /linkedin/i.test(clean) ? 'linkedin' : /instagram/i.test(clean) ? 'instagram' : 'blog',
    outline: [
      `Aufhaenger: ${hook}`,
      `Kernaussage zu ${keyword}`,
      'Beweis oder Beispiel',
      'Handlungsaufruf',
    ],
    createdAt: new Date().toISOString(),
  };
}

function listIdeas() { return load(); }

function addIdea(idea) {
  const ideas = load();
  ideas.unshift(idea);
  save(ideas);
  return idea;
}

function removeIdea(id) {
  const ideas = load();
  const idx = ideas.findIndex((i) => i.id === id);
  if (idx === -1) return null;
  const [removed] = ideas.splice(idx, 1);
  save(ideas);
  return removed;
}

module.exports = { generateIdea, listIdeas, addIdea, removeIdea };
