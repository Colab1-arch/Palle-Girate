// Smoke test dello stack Docker: presuppone che sia già avviato con
//   docker compose -f compose.yaml -f compose.dev.yaml up -d --build   (oppure docker compose up -d --build).
// Esegue tutti i controlli, stampa l'esito di ognuno ed esce con codice 1 se almeno uno fallisce.
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import process from 'node:process';
import { parseEnv } from 'node:util';

const repo = resolve(import.meta.dirname, '..');
const { fetch, AbortSignal } = globalThis;

const EXPECTED_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

/** Porta del frontend: dalla shell, altrimenti dal .env (si legge solo FRONTEND_PORT), altrimenti 8080. */
function frontendPort() {
  if (process.env.FRONTEND_PORT) return process.env.FRONTEND_PORT;
  try {
    return parseEnv(readFileSync(resolve(repo, '.env'), 'utf8')).FRONTEND_PORT || '8080';
  } catch {
    return '8080';
  }
}

const base = `http://localhost:${frontendPort()}`;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    console.log(`OK      ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`ERRORE  ${name}\n        ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function get(path) {
  try {
    return await fetch(`${base}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    throw new Error(`${base}${path} non risponde (lo stack è avviato?): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function expectFrontendHeaders(response, path) {
  for (const [header, expected] of Object.entries(EXPECTED_HEADERS)) {
    const actual = response.headers.get(header);
    assert(actual === expected, `${path}: header ${header} atteso "${expected}", ricevuto ${actual === null ? 'nessuno' : `"${actual}"`}`);
  }
  const server = response.headers.get('server');
  assert(server === null || !/\d/.test(server), `${path}: l'header Server rivela la versione ("${server}"): manca server_tokens off`);
}

function composeExec(service, command) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', service, ...command], { cwd: repo, encoding: 'utf8' });
  if (result.error) throw new Error(`impossibile avviare docker: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`docker compose exec ${service} ${command.join(' ')} è uscito con ${String(result.status)}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** true se qualcosa accetta connessioni TCP su host:port entro il timeout. */
function canConnect(host, port) {
  return new Promise((done) => {
    const socket = connect({ host, port });
    const finish = (connected) => {
      socket.destroy();
      done(connected);
    };
    socket.setTimeout(2000, () => { finish(false); });
    socket.once('connect', () => { finish(true); });
    socket.once('error', () => { finish(false); });
  });
}

let indexHtml = '';

await check(`GET ${base}/ risponde 200 con HTML, CSP e header di sicurezza`, async () => {
  const response = await get('/');
  assert(response.status === 200, `stato ${String(response.status)} invece di 200`);
  const type = response.headers.get('content-type') ?? '';
  assert(type.startsWith('text/html'), `content-type "${type}" invece di text/html`);
  expectFrontendHeaders(response, '/');
  const cache = response.headers.get('cache-control');
  assert(cache === 'no-cache', `/: Cache-Control "${String(cache)}" invece di "no-cache"`);
  indexHtml = await response.text();
  assert(indexHtml.includes('<div id="root">'), 'la pagina non è index.html della app (manca <div id="root">)');
});

await check('i file in /assets/ hanno cache lunga immutable; un asset mancante è 404', async () => {
  const asset = /\/assets\/[^"']+\.js/.exec(indexHtml)?.[0];
  assert(asset !== undefined, 'index.html non referenzia nessuno script in /assets/');
  const response = await get(asset);
  assert(response.status === 200, `${asset}: stato ${String(response.status)} invece di 200`);
  const cache = response.headers.get('cache-control') ?? '';
  assert(cache.includes('immutable'), `${asset}: Cache-Control "${cache}" senza immutable`);
  expectFrontendHeaders(response, asset);
  const missing = await get('/assets/non-esiste.js');
  assert(missing.status === 404, `/assets/non-esiste.js: stato ${String(missing.status)} invece di 404`);
});

for (const path of ['/api/health', '/api/ready']) {
  await check(`GET ${path} risponde 200`, async () => {
    const response = await get(path);
    assert(response.status === 200, `stato ${String(response.status)} invece di 200: ${await response.text()}`);
  });
}

await check('una rotta della SPA (/area) restituisce index.html', async () => {
  const response = await get('/area');
  assert(response.status === 200, `stato ${String(response.status)} invece di 200`);
  const body = await response.text();
  assert(indexHtml !== '' && body === indexHtml, 'il contenuto non coincide con quello di index.html');
  expectFrontendHeaders(response, '/area');
});

for (const service of ['backend', 'frontend']) {
  await check(`il container ${service} non gira come root`, () => {
    const uid = composeExec(service, ['id', '-u']);
    assert(/^\d+$/.test(uid), `id -u ha restituito "${uid}"`);
    assert(uid !== '0', `${service} gira con uid 0 (root)`);
  });
}

await check('il backend non è raggiungibile dall\'host sulla porta 3000', async () => {
  assert(
    !(await canConnect('127.0.0.1', 3000)),
    'qualcosa accetta connessioni su 127.0.0.1:3000: il backend non deve pubblicare porte (oppure è avviato un backend di sviluppo con npm run dev: fermalo)',
  );
});

if (failures.length > 0) {
  console.error(`\nSmoke test FALLITO: ${String(failures.length)} controlli non superati.`);
  process.exit(1);
}
console.log('\nSmoke test superato.');
