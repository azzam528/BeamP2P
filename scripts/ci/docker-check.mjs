import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 10000 }).trim();
}

const compose = (...args) => docker('compose', ...args);
const inside = (...args) => compose('exec', '-T', 'frontend', ...args);
const inspect = (id, format) => docker('inspect', '--format', format, id);

function diagnose() {
  // Each probe can fail independently during partial startup.
  for (const service of ['backend', 'frontend']) {
    try {
      const id = compose('ps', '-aq', service);
      console.log(service, id ? inspect(id,
        '{{.State.Status}} exit={{.State.ExitCode}} restarts={{.RestartCount}} {{with .State.Health}}health={{.Status}} failures={{.FailingStreak}}{{end}}') : 'absent');
    } catch { console.warn(service, 'status unavailable'); }
    try {
      // Print only fixed event names, never request lines or signaling content.
      const logs = compose('logs', '--no-color', '--tail=80', service);
      const events = logs.match(/Starting BeamP2P signaling server|HTTP server stopped unexpectedly|HTTP server error|HTTP shutdown failed|WebSocket shutdown timed out|Configuration complete|host not found in upstream|connect\(\) failed|upstream timed out|\[emerg\]/g);
      console.log(service, 'log events:', events?.join(', ') || 'none matched');
    } catch { console.warn(service, 'logs unavailable'); }
  }
  try { inside('nginx', '-t'); } catch { console.warn('nginx -t failed or unavailable'); }
}

async function get(path, type) {
  const response = await fetch(new URL(path, process.env.E2E_BASE_URL), {
    redirect: 'manual', signal: AbortSignal.timeout(4000),
  });
  assert.equal(response.status, 200, path + ' HTTP ' + response.status);
  assert.ok(type.test(response.headers.get('content-type')), path + ' unexpected MIME type');
  const body = await response.text();
  assert.ok(body.length, path + ' empty');
  return body;
}

function health(body, source) {
  let data;
  try { data = JSON.parse(body); } catch { throw Error(source + ' invalid JSON'); }
  assert.ok(data?.status === 'ok' && Object.keys(data).length === 1, source + ' unexpected health');
}

async function verify() {
  const running = compose('ps', '--status', 'running', '--services').split(/\r?\n/);
  for (const name of ['backend', 'frontend']) assert.ok(running.includes(name), name + ' not running');
  const id = compose('ps', '-q', 'backend');
  assert.equal(inspect(id, '{{.State.Health.Status}}'), 'healthy');
  assert.equal(docker('port', id), '', 'backend has published ports');
  const status = compose('exec', '-T', 'backend', 'cat', '/proc/1/status');
  assert.match(status.split('\n').find(line => line.startsWith('Uid:')) || '', /^Uid:\s+\d+\s+[1-9]\d*\b/, 'PID 1 must have non-root effective UID');
  inside('nginx', '-t');
  health(inside('wget', '-T', '5', '-qO-', 'http://backend:8080/healthz'), 'Docker DNS + backend');
  console.log('Containers, backend isolation, Nginx and internal HTTP OK');

  for (let attempt = 1; ; attempt++) {
    try {
      health(await get('/healthz', /^application\/json\b/i), 'proxy');
      break;
    } catch (error) {
      if (attempt >= 10) throw error;
      await delay(1000);
    }
  }
  const html = await get('/', /^text\/html\b/i);
  const assets = new Set(Array.from(html.matchAll(/(?:src|href)="(\/assets\/[\w./-]+\.(?:js|css))"/g), match => match[1]));
  assert.ok([...assets].some(path => path.endsWith('.js')), 'Missing Vite entry script');
  for (const path of assets) {
    await get(path, path.endsWith('.js') ? /javascript/i : /^text\/css\b/i);
  }
  console.log('Proxy, HTML and', assets.size, 'assets OK');
}

if (process.argv.includes('--diagnose')) diagnose();
else await verify();
