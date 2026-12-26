// Runs OpenWA-OTP on a host without a permanent disk.
// Its files (the WhatsApp connection) are fetched from the FARM AI server at start and saved there, encrypted, when they change.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';

const { GATEWAY_SECRET = '', ADMIN_PASSWORD = '', FARM_API = '', PORT = '10000' } = process.env;
const ROOT = path.resolve(process.env.OPENWA_DIR || '/app/openwa');
const PUBLIC_URL = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`;
const KEPT = ['auth_info', 'data'];
const LOOK_MS = 3000;
const SAVE_GAP_MS = 15_000;

// Without a password the dashboard of OpenWA-OTP is open to everybody
if (GATEWAY_SECRET.length < 32 || ADMIN_PASSWORD.length < 12 || !FARM_API) {
  console.error('GATEWAY_SECRET (32+), ADMIN_PASSWORD (12+) and FARM_API are needed.');
  process.exit(1);
}

const derive = (what) => crypto.createHmac('sha256', GATEWAY_SECRET).update(what).digest();
const TOKEN = derive('backend').toString('hex');
const FILE_KEY = derive('files');
const API_KEY = `wa_live_${derive('api-key').toString('base64url')}`;
const INSTANCE = crypto.randomUUID();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function lock(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', FILE_KEY, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

function unlock(sealed) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', FILE_KEY, sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

async function ask(method, where, body) {
  return fetch(`${FARM_API.replace(/\/$/, '')}/whatsapp-gateway/${where}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-gateway-token': TOKEN },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
}

function listFiles() {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && !entry.name.endsWith('.tmp') && !entry.name.endsWith('.bak')) found.push(full);
    }
  };
  for (const name of KEPT) if (fs.existsSync(path.join(ROOT, name))) walk(path.join(ROOT, name));
  return found.sort();
}

function fingerprint() {
  return listFiles()
    .map((f) => {
      const s = fs.statSync(f, { throwIfNoEntry: false });
      return s ? `${f}:${s.size}:${s.mtimeMs}` : '';
    })
    .join('|');
}

function pack() {
  const files = {};
  for (const f of listFiles()) {
    try {
      files[path.relative(ROOT, f)] = fs.readFileSync(f).toString('base64');
    } catch {
      // removed in this moment
    }
  }
  return lock(zlib.gzipSync(JSON.stringify(files))).toString('base64');
}

function unpack(base64) {
  const files = JSON.parse(zlib.gunzipSync(unlock(Buffer.from(base64, 'base64'))));
  for (const [name, content] of Object.entries(files)) {
    const full = path.resolve(ROOT, name);
    if (!KEPT.some((k) => full.startsWith(path.join(ROOT, k) + path.sep))) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, Buffer.from(content, 'base64'), { mode: 0o600 });
  }
}

/** The FARM AI app with a key both sides know, so nobody has to copy keys around. */
function addOurApp() {
  const file = path.join(ROOT, 'data', 'db.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const now = new Date().toISOString();
  const old = (db.apps || []).find((a) => a.slug === 'farm-ai');
  const ours = {
    id: 'app_farm_ai',
    createdAt: now,
    stats: { sent: 0, verified: 0, failed: 0 },
    ...old,
    name: 'FARM AI',
    slug: 'farm-ai',
    apiKeys: [
      {
        id: 'key_farm_ai',
        name: 'FARM AI server',
        keyHash: crypto.createHash('sha256').update(API_KEY).digest('hex'),
        keyPrefix: 'wa_live_••••••••',
        createdAt: now,
        lastUsedAt: null,
      },
    ],
    messageTemplate: [
      '*{{appName}}*',
      '',
      'તમારો કોડ / आपका कोड / Your code:',
      '',
      '{{otp}}',
      '',
      'આ કોડ કોઈને કહેશો નહીં.',
      'यह कोड किसी को न बताएं।',
      'Do not share this code. It works for {{expiry}} minutes.',
    ].join('\n'),
    otpLength: 6,
    otpTtlSeconds: 300,
    otpStyle: 'plain',
    boldOtp: true,
    updatedAt: now,
  };
  db.apps = [...(db.apps || []).filter((a) => a.slug !== 'farm-ai'), ours];
  fs.writeFileSync(file, JSON.stringify(db, null, 2));
}

function isLinked() {
  if ((process.env.WHATSAPP_PROVIDER || 'baileys') !== 'baileys') return true;
  try {
    const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'db.json'), 'utf8'));
    return (db.senders || []).some(
      (s) => s.jid && !s.paused && s.status !== 'banned' && fs.existsSync(path.join(ROOT, 'auth_info', s.id, 'creds.json')),
    );
  } catch {
    return false;
  }
}

async function claim() {
  // The FARM AI server sleeps too; never start empty, or the saved connection would be lost
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await ask('POST', 'claim', { instance: INSTANCE });
      if (res.ok) return (await res.json()).files;
      console.error(`FARM AI server answered ${res.status}`);
    } catch (err) {
      console.error(`FARM AI server: ${err.message}`);
    }
    await sleep(5000);
  }
  throw new Error('Could not fetch the saved files.');
}

let child = null;
let stopping = false;
let replaced = false;
let saved = '';
let savedLinked = null;
let lastSave = 0;

async function save() {
  const print = fingerprint();
  const linked = isLinked();
  lastSave = Date.now();
  const res = await ask('PUT', 'files', { instance: INSTANCE, url: PUBLIC_URL, api_key: API_KEY, linked, files: pack() });
  if (res.status === 409) {
    // A newer copy runs now. Two copies would push each other off WhatsApp.
    replaced = true;
    console.log('A newer copy took over.');
    standAside();
    return;
  }
  if (!res.ok) throw new Error(`saving answered ${res.status}`);
  if (linked !== savedLinked) console.log(linked ? 'WhatsApp number connected and saved.' : 'No WhatsApp number connected.');
  saved = print;
  savedLinked = linked;
}

/** Exiting now would make the host start this copy again, and it would take over from the newer one. */
function standAside() {
  const idle = () => http.createServer((_req, res) => res.end('replaced')).listen(Number(PORT));
  if (child && child.exitCode === null) {
    child.once('exit', idle);
    child.kill('SIGTERM');
  } else idle();
  // Still here after ten minutes: the newer copy did not stay, so start again
  setTimeout(() => process.exit(1), 10 * 60 * 1000);
}

async function watch() {
  while (!stopping && !replaced) {
    await sleep(LOOK_MS);
    if (stopping) return;
    const due = isLinked() !== savedLinked || Date.now() - lastSave > SAVE_GAP_MS;
    if (due && fingerprint() !== saved) await save().catch((err) => console.error(`Not saved yet: ${err.message}`));
  }
}

async function stop() {
  if (stopping) return;
  stopping = true;
  if (child && child.exitCode === null && !child.killed) {
    child.kill('SIGTERM');
    await Promise.race([new Promise((done) => child.once('exit', done)), sleep(5000)]);
  }
  if (!replaced && fingerprint() !== saved) await save().catch((err) => console.error(`Last save failed: ${err.message}`));
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

const files = await claim();
if (files) unpack(files);
addOurApp();
const env = { ...process.env, JWT_SECRET: derive('dashboard').toString('hex'), PUBLIC_BASE_URL: PUBLIC_URL, PORT };
delete env.GATEWAY_SECRET;
child = spawn(process.execPath, ['src/index.js'], { cwd: ROOT, env, stdio: 'inherit' });
child.on('exit', (code) => {
  if (stopping || replaced) return;
  console.error(`OpenWA-OTP stopped (${code}).`);
  process.exit(1);
});
await save().catch((err) => console.error(`First save failed: ${err.message}`));
await watch();
