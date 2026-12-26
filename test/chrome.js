// Drives the installed Chrome over the DevTools pipe, with the extension loaded
// into a throwaway profile. No dependencies, and your real profile is untouched.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function launch({ extension, headless = true, profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-test-')) } = {}) {
  const proc = spawn(CHROME, [
    headless && '--headless=new',
    '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging',
    '--no-first-run',
    '--no-default-browser-check',
    '--use-mock-keychain',
    '--window-size=1280,900',
    `--user-data-dir=${profile}`,
    'about:blank',
  ].filter(Boolean), { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  const [, , , toChrome, fromChrome] = proc.stdio;
  const pending = new Map();
  const listeners = new Set();
  let nextId = 1;
  let buffer = '';

  fromChrome.setEncoding('utf8');
  fromChrome.on('data', (chunk) => {
    const parts = (buffer + chunk).split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      if (!msg.id) { listeners.forEach((fn) => fn(msg)); continue; }
      const { resolve, reject, method } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result);
    }
  });

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, method });
    if (toChrome.writable) toChrome.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });

  const attach = async (targetId) => {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => {
      const r = await call('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, userGesture: true,
      });
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      }
      return r.result.value;
    };
    return {
      targetId,
      call,
      evaluate,
      on: (method, fn) => listeners.add((m) => {
        if (m.sessionId === sessionId && m.method === method) fn(m.params);
      }),
      async waitFor(expression, label = expression, timeout = 5000) {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          if (await evaluate(expression).catch(() => false)) return;
          await sleep(50);
        }
        throw new Error(`Timed out waiting for: ${label}`);
      },
      async screenshot(file) {
        const { data } = await call('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
    };
  };

  const open = async (url, beforeLoad) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const page = await attach(targetId);
    await page.call('Page.enable');
    if (beforeLoad) await page.call('Page.addScriptToEvaluateOnNewDocument', { source: beforeLoad });
    if (url) await page.call('Page.navigate', { url });
    return page;
  };

  let extensionId;
  const install = async (dir) => {
    extensionId = (await send('Extensions.loadUnpacked', { path: path.resolve(dir) })).id;
  };
  if (extension) await install(extension);

  return {
    send,
    open,
    install,
    get extensionId() { return extensionId; },
    async worker() {
      for (let i = 0; i < 100; i++) {
        const { targetInfos } = await send('Target.getTargets');
        const t = targetInfos.find((x) => x.type === 'service_worker' && x.url.includes(extensionId));
        if (t) {
          const worker = await attach(t.targetId);
          await worker.waitFor('!!globalThis.chrome?.storage', 'the service worker to load');
          return worker;
        }
        await sleep(50);
      }
      throw new Error('Service worker did not start');
    },
    profile,
    async close({ keepProfile = false } = {}) {
      const exited = new Promise((r) => proc.once('exit', r));
      send('Browser.close').catch(() => {});
      const timer = setTimeout(() => proc.kill('SIGKILL'), 3000);
      await exited;
      clearTimeout(timer);
      if (!keepProfile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { launch, sleep };
