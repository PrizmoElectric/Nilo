// vllm-manager.js — lazy start/stop of the vllm.service systemd unit.
// Only starts vLLM when Nilo actually needs to talk to the LLM, and stops it
// after an idle timeout so it doesn't hog VRAM while Minecraft is running.

const { exec } = require('child_process');

const IDLE_MS = 5 * 60 * 1000; // 5 minutes
const READY_TIMEOUT_MS = 60 * 1000;
const VLLM_URL = 'http://localhost:8000/v1/models';

let idleTimer = null;
let starting = null;

function run(cmd) {
  return new Promise((resolve, reject) => {
    exec(cmd, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message || '').trim()));
      else resolve((stdout || '').trim());
    });
  });
}

async function isRunning() {
  try {
    const r = await fetch(VLLM_URL);
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureRunning() {
  if (await isRunning()) {
    resetIdle();
    return true;
  }
  if (starting) return starting;
  starting = (async () => {
    try {
      console.log('[vllm] starting vllm.service on demand...');
      await run('systemctl --user start vllm');
      const deadline = Date.now() + READY_TIMEOUT_MS;
      while (Date.now() < deadline) {
        if (await isRunning()) {
          console.log('[vllm] ready');
          resetIdle();
          return true;
        }
        await new Promise(r => setTimeout(r, 2000));
      }
      console.warn('[vllm] did not become ready in time');
      return false;
    } catch (e) {
      console.warn('[vllm] start failed:', e.message);
      return false;
    } finally {
      starting = null;
    }
  })();
  return starting;
}

function resetIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    try {
      if (await isRunning()) {
        console.log('[vllm] idle timeout — stopping vllm.service');
        await run('systemctl --user stop vllm');
      }
    } catch (e) {
      console.warn('[vllm] stop failed:', e.message);
    }
  }, IDLE_MS);
}

function stopNow() {
  if (idleTimer) clearTimeout(idleTimer);
  run('systemctl --user stop vllm').catch(() => {});
}

process.on('exit', stopNow);
process.on('SIGINT', () => { stopNow(); process.exit(); });
process.on('SIGTERM', () => { stopNow(); process.exit(); });

module.exports = { ensureRunning, resetIdle, stopNow };
