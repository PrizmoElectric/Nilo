const { collectGrave, startFishing, runFarm, buildSimpleHouse, startDance, sleepInBed, writeSign } = require('../activities');
const { startTunnel } = require('../skills/tunnel');
const { digBox, digRoom } = require('../skills/roomdig');
const { mineNearbyOre } = require('../skills/oremine');
const { cmd } = require('./_util');
const { goals: { GoalNear } } = require('../pathfinder-compat');
const { createMovements } = require('../movement');
const { getPlayerGazeTarget } = require('../gaze');
const Vec3 = require('vec3');
const state = require('../state');

const IS_TUNNEL = cmd([
  /\btunnel\b/, /\bdig (a |the )?(tunnel|forward|ahead)\b/, /\bmine forward\b/,
  /\bbore (a )?tunnel\b/, /\bdig me a tunnel\b/, /\bstart (digging|mining|tunneling)\b/,
  /\bescava(r|ção)?\b/, /\btunela\b/, /\bcava (um )?túnel\b/,
]);
const IS_DIG_ROOM = cmd([
  /\bdig (a |me a )?(room|box|chamber)\b/, /\bhollow out\b/,
]);
const IS_MINE_ORE = cmd([
  /\bmine (for )?ore\b/, /\bfind and mine ore\b/, /\bmine nearby ore\b/,
]);
const IS_ORE_TOGGLE = /\bore mining (on|off)\b/;
// Fixed-syntax token from the RED TERMINAL's area-selection tool — exact
// coordinates, not natural language, so this is fully anchored and parsed by
// a narrow regex rather than the loose keyword matchers above.
const IS_DIGAREA = /^digarea\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)(\s+ore)?$/i;

// "dig a tunnel 3 wide 4 tall 20 long" — pull out keyworded width/height
// first and strip them, so the plain bare-number length match below doesn't
// grab the wrong number.
function parseTunnelDims(raw) {
  let s = raw;
  let width, height;
  const wMatch = s.match(/(\d+)\s*wide/i);
  if (wMatch) { width = parseInt(wMatch[1], 10); s = s.replace(wMatch[0], ''); }
  const hMatch = s.match(/(\d+)\s*(tall|high)/i);
  if (hMatch) { height = parseInt(hMatch[1], 10); s = s.replace(hMatch[0], ''); }
  const lenMatch = s.match(/(\d+)/);
  const length = lenMatch ? Math.min(parseInt(lenMatch[1], 10), 512) : 32;
  return { length, width, height };
}

function parseRoomDims(raw) {
  const compact = raw.match(/(\d+)\s*x\s*(\d+)\s*x\s*(\d+)/i);
  if (compact) {
    return {
      width:  parseInt(compact[1], 10),
      length: parseInt(compact[2], 10),
      height: parseInt(compact[3], 10),
    };
  }
  const dims = {};
  const wMatch = raw.match(/(\d+)\s*wide/i);
  if (wMatch) dims.width = parseInt(wMatch[1], 10);
  const lMatch = raw.match(/(\d+)\s*long/i);
  if (lMatch) dims.length = parseInt(lMatch[1], 10);
  const hMatch = raw.match(/(\d+)\s*(tall|high)/i);
  if (hMatch) dims.height = parseInt(hMatch[1], 10);
  return dims;
}
const IS_FISH = cmd([
  /\bfish\b/, /\bgo fish(ing)?\b/, /\bstart fish(ing)?\b/, /\bcast (the )?line\b/,
  /\bpesca\b/, /\bvai pescar\b/, /\bcome[cç]a a pescar\b/,
]);
const IS_BUILD = cmd([
  /\bbuild (a |me a )?(quick |small |simple )?(house|shelter|hut|base)\b/,
  /\bconstro[ií] (uma )?(casa|cabana|abrigo|base)\b/,
  /\bconstruir (uma )?(casa|cabana|abrigo|base)\b/,
]);
const IS_SLEEP = cmd([
  /\bsleep\b/, /\bgo to sleep\b/, /\bsleep in (that|the|this) bed\b/, /\buse (the |that |this )?bed\b/,
  /\bdormir?\b/, /\bdeita\b/, /\bdorme na cama\b/, /\busa a cama\b/,
]);
const IS_DANCE = cmd([
  /\bdance\b/, /\bstart danc(ing)?\b/, /\bdo (a )?dance\b/, /\bshow (me )?your (moves|dance)\b/,
  /\bdanc[ae]\b/, /\bdan[cç]ar\b/, /\bmostra (seus )?passos\b/,
]);
const IS_FARM = cmd([
  /\bgo farm\b/, /\bstart farm(ing)?\b/, /\bharvest( the)? crops?\b/,
  /\bdo (a |the )?farm( run)?\b/, /\brun (the )?farm\b/, /\bfarm (the )?crops?\b/,
  /\bvai (para a )?fazenda\b/, /\bcolhe\b/, /\bfaz (a )?fazenda\b/, /\bfarmar\b/,
]);
const IS_WRITE_SIGN = cmd([
  /\bwrite (a |on a |on the )?sign\b/, /\bleave (a )?note\b/, /\bput (a )?sign\b/,
  /\bplace (a )?sign\b/, /\bsign (that|here|says?)\b/,
  /\bescreve (num?|no|na|o|a)? sign\b/, /\bdeixa (uma? )?nota\b/, /\bp[oõ]e (um )?(sign|placa)\b/,
]);

async function handle(bot, lower, raw) {
  // Mine/dig what MASTER is looking at — "mine this", "dig that", "mine it"
  if (/\b(mine|dig|break)\s+(this|that|it)(\s+block)?\b/.test(lower)) {
    const { block } = getPlayerGazeTarget(bot, 8);
    if (!block?.position) { bot.chat("I don't see anything to mine."); return true; }
    const p = block.position;
    const movements = createMovements(bot);
    bot.pathfinder.setMovements(movements);
    state.isMining = true;
    try {
      await bot.pathfinder.goto(new GoalNear(p.x, p.y, p.z, 3));
      const freshBlock = bot.blockAt(p);
      if (!freshBlock || freshBlock.name === 'air') { bot.chat('Block is gone.'); return true; }
      if (bot.tool?.equipForBlock) {
        try { await bot.tool.equipForBlock(freshBlock); } catch (_) {}
      }
      await bot.dig(freshBlock, true);
      bot.chat(`Mined ${freshBlock.name}.`);
    } catch (err) {
      console.error(`[NILO] Mine gaze failed (${block.name}): ${err.message}`);
      bot.chat("Couldn't mine that.");
    } finally {
      state.isMining = false;
    }
    return true;
  }

  // Exact-coordinate area from the RED TERMINAL's visual selection tool —
  // check before the loose matchers below since coordinates need no inference.
  const digareaMatch = lower.match(IS_DIGAREA);
  if (digareaMatch) {
    const [x1, y1, z1, x2, y2, z2] = digareaMatch.slice(1, 7).map(n => parseInt(n, 10));
    const chaseOre = !!digareaMatch[7];
    digBox(bot, new Vec3(x1, y1, z1), new Vec3(x2, y2, z2), { chaseOre })
      .catch(err => console.error('[NILO] Digarea error:', err.message));
    return true;
  }

  if (IS_TUNNEL(lower)) {
    const { length, width, height } = parseTunnelDims(lower);
    if (width  !== undefined) state.tunnelWidth  = width;
    if (height !== undefined) state.tunnelHeight = height;
    startTunnel(bot, length, {
      width, height, chaseOre: state.oreMiningEnabled,
    }).catch(err => console.error('[NILO] Tunnel error:', err.message));
    return true;
  }

  if (IS_DIG_ROOM(lower)) {
    const dims = parseRoomDims(lower);
    digRoom(bot, dims, { chaseOre: state.oreMiningEnabled })
      .catch(err => console.error('[NILO] Room dig error:', err.message));
    return true;
  }

  if (IS_MINE_ORE(lower)) {
    mineNearbyOre(bot).catch(err => console.error('[NILO] Ore mine error:', err.message));
    return true;
  }

  const oreToggleMatch = lower.match(IS_ORE_TOGGLE);
  if (oreToggleMatch) {
    state.oreMiningEnabled = oreToggleMatch[1] === 'on';
    bot.chat(`Ore mining ${state.oreMiningEnabled ? 'on' : 'off'}.`);
    return true;
  }

  if (IS_FISH(lower))  { startFishing(bot); return true; }
  if (IS_BUILD(lower)) { buildSimpleHouse(bot); return true; }
  if (IS_SLEEP(lower)) { sleepInBed(bot); return true; }
  if (IS_DANCE(lower)) { startDance(bot); return true; }
  if (IS_FARM(lower))  { runFarm(bot); return true; }

  if (IS_WRITE_SIGN(lower)) {
    const m = raw.match(/(?:sign(?:\s+(?:that|says?|saying))?|note(?:\s+saying)?|write(?:\s+(?:a|on\s+a)\s+sign)?)[:\s]+(.+)/i);
    const text = m ? m[1].trim() : 'Nilo was here';
    writeSign(bot, text).catch(err => console.error('[SIGN] error:', err.message));
    return true;
  }

  // Grave pickup
  if (/\b(collect (you[r']?|my) grave|get (you[r']?|my) grave|pick( up)? (you[r']?|my) grave(stone)?|go get (you[r']?|my) grave|grab (you[r']?|my) grave|get (you[r']?|my) stuff|grab (you[r']?|my) stuff|go get (you[r']?|my) stuff|pega seu t[uú]mulo|pega sua cova|recupera seus itens|vai pegar seu t[uú]mulo)\b/.test(lower)) {
    bot.chat('Going to get my grave.');
    collectGrave(bot);
    return true;
  }

  return false;
}

module.exports = { handle };
