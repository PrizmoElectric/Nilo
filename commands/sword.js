// commands/sword.js — Sword Manifestation chat commands
//
// Nilo relays these to Solsai; the swords are ItemDisplayEntity instances
// managed by SwordManifestManager on the server (no bot-body involvement).
//
//   "sword" / "summon sword"        → summon one more sword
//   "sword x3" / "3 swords"        → summon N swords at once
//   "wings" / "sword wings"        → switch to WINGS formation
//   "orbit" / "sword orbit"        → switch to ORBIT formation
//   "barrage" / "sword barrage"    → switch to BARRAGE formation
//   "circles" / "sword circles"    → switch to CIRCLES formation
//   "dismiss swords" / "no sword"  → remove all
//   "sword status"                  → report count/formation/durability

const { cmd }    = require('./_util');
const { MASTER } = require('../config');
const swordModule = require('../sword');

const IS_SWORD_SUMMON = cmd([
  /\b(summon|manifest|add|more|create)\b.{0,20}\bsword/,
  /\bsword\b.{0,20}\b(summon|manifest|add|on|more)\b/,
  /^sword$/,
]);
const IS_SWORD_DISMISS = cmd([
  /\b(dismiss|remove|stop|cancel|no|off|clear)\b.{0,25}\bsword/,
  /\bsword\b.{0,25}\b(dismiss|remove|stop|off|cancel|clear|back|return)\b/,
]);
const IS_SWORD_STATUS = cmd([
  /\bsword\b.{0,20}\b(status|count|how many|info|check|durability)\b/,
  /\bhow many swords?\b/,
]);
const IS_SWORD_ORBIT = cmd([
  /\bsword\b.{0,20}\borbit\b/,
  /\borbit\b.{0,20}\bsword/,
  /^(sword )?orbit$/,
]);
const IS_SWORD_WINGS = cmd([
  /\bsword\b.{0,20}\bwing/,
  /\bwing[s]?\b.{0,20}\bsword/,
  /^(sword )?wings?$/,
]);
const IS_SWORD_BARRAGE = cmd([
  /\bsword\b.{0,20}\bbarrage\b/,
  /\bbarrage\b.{0,20}\bsword/,
  /^(sword )?barrage$/,
]);
const IS_SWORD_CIRCLES = cmd([
  /\bsword\b.{0,20}\bcircle/,
  /\bcircle[s]?\b.{0,20}\bsword/,
  /^(sword )?circles?$/,
]);
const IS_SWORD_HUNTER = cmd([
  /\bsword\b.{0,20}\bhunt/,
  /\bhunt(er)?\b.{0,20}\bsword/,
  /^(sword )?hunter?$/,
]);
const IS_SWORD_DIAGONAL = cmd([
  /\bsword\b.{0,20}\bdiagonal/,
  /\bdiagonal\b.{0,20}\bsword/,
  /^(sword )?diagonal( orbit)?$/,
]);
const IS_SWORD_SPIN_ON = cmd([
  /\bsword[s]?\b.{0,20}\bspin(ning)?\b.{0,15}\bon\b/,
  /^(sword )?spin(ning)?( blades)? on$/,
]);
const IS_SWORD_SPIN_OFF = cmd([
  /\bsword[s]?\b.{0,20}\bspin(ning)?\b.{0,15}\boff\b/,
  /^(sword )?spin(ning)?( blades)? off$/,
]);
const IS_SWORD_FACE = cmd([
  /\bsword[s]?\b.{0,20}\bfac(e|ing)\b.{0,15}\b(standard|down|up|away)\b/,
  /^(sword )?fac(e|ing) (standard|down|up|away)$/,
]);

function parseCount(lower, def = 1, max = 20) {
  let m = lower.match(/\b(\d+)\s*sword[s]?\b/)
       || lower.match(/\bsword[s]?\s*[x×]?\s*(\d+)\b/)
       || lower.match(/\b[x×]\s*(\d+)\b/);
  if (!m) return def;
  return Math.min(max, Math.max(1, parseInt(m[1], 10)));
}

async function handle(bot, lower, raw, username) {
  const hasKeyword = lower.includes('sword') || lower.includes('orbit')
    || lower.includes('wing') || lower.includes('barrage') || lower.includes('circle')
    || lower.includes('hunt') || lower.includes('diagonal') || lower.includes('spin') || lower.includes('fac');
  if (!hasKeyword) return false;
  if (username !== MASTER) return false;

  if (IS_SWORD_DISMISS(lower)) {
    const n = parseCount(lower, 0, 20);
    bot.chat(n > 0 ? await swordModule.dismissSome(username, n) : await swordModule.dismissAll(username));
    return true;
  }

  if (IS_SWORD_STATUS(lower)) {
    const state = await swordModule.getState(username);
    if (!state) { bot.chat('Cannot reach Solsai.'); return true; }
    const n = state.count ?? 0;
    if (n === 0) { bot.chat('No swords active.'); return true; }
    bot.chat(`${n} sword${n !== 1 ? 's' : ''} active, ${state.formation} formation. Durability: ${state.totalDurability}.`);
    return true;
  }

  if (IS_SWORD_ORBIT(lower)) {
    bot.chat(await swordModule.setFormation(username, 'orbit'));
    return true;
  }

  if (IS_SWORD_WINGS(lower)) {
    bot.chat(await swordModule.setFormation(username, 'wings'));
    return true;
  }

  if (IS_SWORD_BARRAGE(lower)) {
    bot.chat(await swordModule.setFormation(username, 'barrage'));
    return true;
  }

  if (IS_SWORD_CIRCLES(lower)) {
    const n = parseCount(lower, 4, 7);
    bot.chat(await swordModule.setFormation(username, 'circles', n));
    return true;
  }

  if (IS_SWORD_HUNTER(lower)) {
    bot.chat(await swordModule.setFormation(username, 'hunter'));
    return true;
  }

  if (IS_SWORD_DIAGONAL(lower)) {
    bot.chat(await swordModule.setFormation(username, 'diagonal_orbit'));
    return true;
  }

  if (IS_SWORD_SPIN_ON(lower)) {
    bot.chat(await swordModule.setSpinning(username, true));
    return true;
  }

  if (IS_SWORD_SPIN_OFF(lower)) {
    bot.chat(await swordModule.setSpinning(username, false));
    return true;
  }

  if (IS_SWORD_FACE(lower)) {
    const m = lower.match(/\b(standard|down|up|away)\b/);
    if (m) { bot.chat(await swordModule.setFacing(username, m[1])); return true; }
  }

  if (IS_SWORD_SUMMON(lower)) {
    const n = parseCount(lower, 1, 20);
    if (n === 1) {
      bot.chat(await swordModule.summon(username));
    } else {
      bot.chat(await swordModule.summonMany(username, n));
    }
    return true;
  }

  return false;
}

module.exports = { handle };
