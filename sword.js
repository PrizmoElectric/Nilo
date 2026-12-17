// sword.js — Sword Manifestation bridge (Nilo → Solsai)
//
// The actual swords are ItemDisplayEntity instances managed server-side by
// SwordManifestManager in Solsai (port 8080) — a pool of iron swords that orbit
// the player, fight nearby hostiles on their own, and parry incoming projectiles.
// Nilo's role is just to relay chat commands to Solsai's HTTP endpoints.
//
// Endpoints used:
//   GET /sword-manifest?player=X                                    — summon one more sword
//   GET /sword-manifest-burst?player=X&count=N                     — summon N at once
//   GET /sword-set-formation?player=X&formation=orbit|diagonal_orbit|wings|barrage|hunter|circles&count=N
//   GET /sword-set-facing?player=X&facing=standard|down|up|away    — idle blade orientation
//   GET /sword-set-spinning?player=X&enabled=true|false            — spinning-blade overlay
//   GET /sword-dismiss?player=X                                     — remove all swords
//   GET /sword-dismiss-some?player=X&count=N                       — remove N (most recent first)
//   GET /sword-state?player=X                                       — {"count":N,"formation":"...","totalDurability":N}

const http = require('http');
const { getSolsaiBase } = require('./config');

function solsaiGet(path) {
  return new Promise(resolve => {
    const { host, port } = getSolsaiBase();
    const req = http.get({ host, port, path }, res => {
      let body = '';
      res.on('data', d => { body += d; });
      res.on('end', () => resolve(body));
    });
    req.on('error', () => resolve(null));
    req.setTimeout(3000, () => { req.destroy(); resolve(null); });
  });
}

async function summon(username) {
  const body = await solsaiGet(`/sword-manifest?player=${encodeURIComponent(username)}`);
  if (!body) return '(Solsai unreachable)';
  try {
    const j = JSON.parse(body);
    return j.error ? `Error: ${j.error}` : `Sword summoned. Total: ${j.count}.`;
  } catch { return body; }
}

async function summonMany(username, count = 4) {
  const body = await solsaiGet(`/sword-manifest-burst?player=${encodeURIComponent(username)}&count=${count}`);
  if (!body) return '(Solsai unreachable)';
  try {
    const j = JSON.parse(body);
    return j.error ? `Error: ${j.error}` : `${j.summoned} sword${j.summoned !== 1 ? 's' : ''} summoned. Total: ${j.count}.`;
  } catch { return body; }
}

async function setFormation(username, formation, count = 1) {
  const body = await solsaiGet(
    `/sword-set-formation?player=${encodeURIComponent(username)}&formation=${formation}&count=${count}`
  );
  if (!body) return '(Solsai unreachable)';
  try {
    const j = JSON.parse(body);
    return j.error ? `Error: ${j.error}` : `Swords now in ${j.formation} formation.`;
  } catch { return body; }
}

async function setFacing(username, facing) {
  const body = await solsaiGet(`/sword-set-facing?player=${encodeURIComponent(username)}&facing=${facing}`);
  if (!body) return '(Solsai unreachable)';
  try {
    const j = JSON.parse(body);
    return j.error ? `Error: ${j.error}` : `Swords now facing ${j.facing}.`;
  } catch { return body; }
}

async function setSpinning(username, enabled) {
  const body = await solsaiGet(`/sword-set-spinning?player=${encodeURIComponent(username)}&enabled=${enabled}`);
  if (!body) return '(Solsai unreachable)';
  try {
    const j = JSON.parse(body);
    return j.error ? `Error: ${j.error}` : `Spinning blades ${j.spinning ? 'enabled' : 'disabled'}.`;
  } catch { return body; }
}

async function dismissAll(username) {
  await solsaiGet(`/sword-dismiss?player=${encodeURIComponent(username)}`);
  return 'Swords dismissed.';
}

async function dismissSome(username, count = 1) {
  const body = await solsaiGet(`/sword-dismiss-some?player=${encodeURIComponent(username)}&count=${count}`);
  if (!body) return '(Solsai unreachable)';
  try {
    const j = JSON.parse(body);
    if (j.error) return `Error: ${j.error}`;
    return `Dismissed ${j.removed}. ${j.count} sword${j.count !== 1 ? 's' : ''} remaining.`;
  } catch { return body; }
}

async function getState(username) {
  const body = await solsaiGet(`/sword-state?player=${encodeURIComponent(username)}`);
  if (!body) return null;
  try { return JSON.parse(body); } catch { return null; }
}

module.exports = { summon, summonMany, setFormation, setFacing, setSpinning, dismissAll, dismissSome, getState };
