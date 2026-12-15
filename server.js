// DaveEase AI backend — dependency-free Node.js preview server.
// Run: node src/server.js
// Set DAVEEASE_DEMO_MODE=true to preview without an API key.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STORE_FILE = path.join(DATA_DIR, 'daveease-store.json');
const PORT = Number(process.env.PORT || 8080);
const DEMO_MODE = String(process.env.DAVEEASE_DEMO_MODE || '').toLowerCase() === 'true';
const MODEL = process.env.DAVEEASE_CHAT_MODEL || 'gpt-4o';

fs.mkdirSync(DATA_DIR, { recursive: true });
let store = { users: {}, sessions: {}, messages: {} };
try {
  if (fs.existsSync(STORE_FILE)) store = { ...store, ...JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) };
} catch (e) { console.error('Could not read store; starting with an empty store.', e.message); }
function saveStore() {
  const temp = STORE_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(store, null, 2));
  fs.renameSync(temp, STORE_FILE);
}
function id(prefix) { return `${prefix}_${crypto.randomBytes(8).toString('hex')}`; }
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''; req.on('data', chunk => { raw += chunk; if (raw.length > 10 * 1024 * 1024) reject(new Error('Request body too large.')); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('Invalid JSON body.')); } });
    req.on('error', reject);
  });
}
function getSession(sessionId, prompt, mode) {
  const userId = 'usr_daveease_default';
  if (!store.users[userId]) store.users[userId] = { id: userId, name: 'DaveEase User', tier: 'pro', createdAt: new Date().toISOString() };
  let session = sessionId && store.sessions[sessionId];
  if (!session) {
    const now = new Date().toISOString();
    session = { id: sessionId || id('ses'), userId, title: (prompt || 'New DaveEase Workspace').slice(0, 80), mode, createdAt: now, updatedAt: now };
    store.sessions[session.id] = session; store.messages[session.id] = [];
  }
  session.mode = mode; session.updatedAt = new Date().toISOString(); saveStore();
  return session;
}
function addMessage(sessionId, role, content) {
  const item = { id: id('msg'), sessionId, role, content, createdAt: new Date().toISOString() };
  store.messages[sessionId] ||= []; store.messages[sessionId].push(item);
  if (store.sessions[sessionId]) store.sessions[sessionId].updatedAt = item.createdAt;
  saveStore(); return item;
}
function promptForMode(mode) {
  const base = 'You are DaveEase AI, built by DaveEase Technologies. Be accurate, helpful, and clear.';
  if (mode === 'project_builder') return base + ' For multi-file projects, show each file in a separate fenced code block and label it with its file path.';
  if (mode === 'coding') return base + ' Provide runnable, maintainable code and explain important setup steps.';
  if (mode === 'voice') return base + ' Keep replies natural and concise for speech.';
  return base;
}
function sse(res, payload) { res.write(`data: ${JSON.stringify(payload)}\n\n`); }
async function streamChat(req, res) {
  const body = await readBody(req);
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return sendJson(res, 400, { error: 'Prompt is required.' });
  const mode = ['chat', 'project_builder', 'coding', 'voice'].includes(body.mode) ? body.mode : 'chat';
  const session = getSession(body.sessionId, prompt, mode);
  addMessage(session.id, 'user', prompt);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  sse(res, { type: 'meta', sessionId: session.id });

  if (DEMO_MODE || !process.env.OPENAI_API_KEY) {
    const answer = `DaveEase AI backend demo is connected.\n\nYour message was received: “${prompt}”\n\nThis is a demonstration response, not a live AI answer. Add OPENAI_API_KEY to your server environment to enable live OpenAI responses.`;
    for (const part of answer.match(/.{1,28}(?:\s|$)/g) || [answer]) { sse(res, { type: 'delta', content: part }); }
    addMessage(session.id, 'assistant', answer); sse(res, { type: 'done', demo: true }); return res.end();
  }

  try {
    const history = (store.messages[session.id] || []).slice(-30).map(m => ({ role: m.role, content: m.content }));
    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, stream: true, messages: [{ role: 'system', content: promptForMode(mode) }, ...history] })
    });
    if (!upstream.ok) {
      const detail = await upstream.text();
      throw new Error(`OpenAI request failed (${upstream.status}): ${detail.slice(0, 600)}`);
    }
    let full = ''; let buffer = '';
    for await (const chunk of upstream.body) {
      buffer += Buffer.from(chunk).toString('utf8');
      const lines = buffer.split('\n'); buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim(); if (data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data); const delta = parsed.choices?.[0]?.delta?.content || '';
          if (delta) { full += delta; sse(res, { type: 'delta', content: delta }); }
        } catch { /* ignore incomplete/non-JSON upstream lines */ }
      }
    }
    addMessage(session.id, 'assistant', full); sse(res, { type: 'done' }); res.end();
  } catch (err) {
    sse(res, { error: err instanceof Error ? err.message : 'Chat request failed.' }); res.end();
  }
}
function safeFile(filePath) {
  const resolved = path.resolve(PUBLIC_DIR, '.' + filePath);
  return resolved.startsWith(PUBLIC_DIR + path.sep) || resolved === path.join(PUBLIC_DIR, 'index.html') ? resolved : null;
}
function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeZip(files) {
  const zlib = require('node:zlib');
  const locals = [], centrals = []; let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8'); const data = Buffer.from(file.data, 'utf8');
    const compressed = zlib.deflateRawSync(data); const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); name.copy(local, 30);
    locals.push(local, compressed);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42); name.copy(central, 46);
    centrals.push(central); offset += local.length + compressed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/api/v1/health') return sendJson(res, 200, { status: 'ok', service: 'daveease-ai', organization: 'DaveEase Technologies', mode: DEMO_MODE || !process.env.OPENAI_API_KEY ? 'demo' : 'live', model: MODEL, timestamp: new Date().toISOString(), uptimeSeconds: Math.floor(process.uptime()) });
    if (req.method === 'GET' && url.pathname === '/api/v1/sessions') return sendJson(res, 200, Object.values(store.sessions).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)));
    if (req.method === 'POST' && url.pathname === '/api/v1/chat/stream') return await streamChat(req, res);
    const exportMatch = url.pathname.match(/^\/api\/v1\/sessions\/([^/]+)\/export$/);
    if (req.method === 'GET' && exportMatch) {
      const sessionId = decodeURIComponent(exportMatch[1]); const session = store.sessions[sessionId];
      if (!session) return sendJson(res, 404, { error: 'Session not found.' });
      const messages = store.messages[sessionId] || []; const format = (url.searchParams.get('format') || 'json').toLowerCase();
      const payload = { platform: 'DaveEase AI', organization: 'DaveEase Technologies', exportedAt: new Date().toISOString(), session, transcript: messages };
      if (format === 'md') {
        const md = [`# ${session.title} — DaveEase AI Export`, '', `- Session ID: ${session.id}`, `- Mode: ${session.mode}`, '', '## Conversation Transcript', '', ...messages.flatMap(m => [`### ${m.role.toUpperCase()} (${m.createdAt})`, '', m.content, ''])].join('\n');
        res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="daveease-export.md"' }); return res.end(md);
      }
      if (format === 'zip') {
        const md = [`# ${session.title} — DaveEase AI Export`, '', `- Session ID: ${session.id}`, `- Mode: ${session.mode}`, '', '## Conversation Transcript', '', ...messages.flatMap(m => [`### ${m.role.toUpperCase()} (${m.createdAt})`, '', m.content, ''])].join('\n');
        const zip = makeZip([{ name: 'SESSION_TRANSCRIPT.md', data: md }, { name: 'session-bundle.json', data: JSON.stringify(payload, null, 2) }]);
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="daveease-export.zip"' }); return res.end(zip);
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="daveease-export.json"' }); return res.end(JSON.stringify(payload, null, 2));
    }
    if (req.method === 'GET') {
      const file = safeFile(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname));
      if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
        const ext = path.extname(file); const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
        res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' }); return fs.createReadStream(file).pipe(res);
      }
    }
    sendJson(res, 404, { error: 'Route not found.' });
  } catch (err) { if (!res.headersSent) sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error.' }); else res.end(); }
});
server.listen(PORT, '0.0.0.0', () => console.log(`DaveEase AI backend ready at http://localhost:${PORT} (${DEMO_MODE || !process.env.OPENAI_API_KEY ? 'demo' : 'live'} mode)`));
