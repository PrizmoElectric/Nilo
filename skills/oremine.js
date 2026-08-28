// oremine.js — ore vein detection + mining
//
// Standalone command ("mine for ore") and an integration hook tunnel.js /
// roomdig.js can call mid-dig (gated by state.oreMiningEnabled) to branch off
// and clear a nearby vein before resuming the main dig.

const Vec3 = require('vec3');
const state = require('../state');
const { setBehavior } = require('../behavior');
const { MASTER } = require('../config');
const { isOre } = require('../ore-ids');
const { healthOk, getBestPickaxe, DIG_MODES } = require('./dig-core');
const { collectBlock } = require('../movement');

const NEIGHBOR_OFFSETS = [
  new Vec3(1,0,0), new Vec3(-1,0,0),
  new Vec3(0,1,0), new Vec3(0,-1,0),
  new Vec3(0,0,1), new Vec3(0,0,-1),
];

// 6-connected BFS over same-name blocks starting at `startBlock`, capped at
// `maxBlocks`. Returns positions in BFS order (nearest first), not yet dug.
function findVein(bot, startBlock, maxBlocks = 64) {
  const name = startBlock.name;
  const seen = new Set([startBlock.position.toString()]);
  const queue = [startBlock.position];
  const out = [];

  while (queue.length && out.length < maxBlocks) {
    const pos = queue.shift();
    out.push(pos);
    for (const off of NEIGHBOR_OFFSETS) {
      const nPos = pos.plus(off);
      const key = nPos.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      const nBlock = bot.blockAt(nPos);
      if (nBlock && nBlock.name === name) queue.push(nPos);
    }
  }
  return out;
}

// Digs the given vein positions in order via dig-core's safeDig + movement.js's
// collectBlock (for drop pickup / inventory-full handling). Aborts early on
// !healthOk() or a full inventory. Returns the number of blocks actually mined.
async function mineVein(bot, positions, opts = {}) {
  const pickaxe = getBestPickaxe(bot);
  let mined = 0;

  for (const pos of positions) {
    if (!healthOk(bot)) break;

    const block = bot.blockAt(pos);
    if (!block || block.name === 'air') continue;

    const ok = await collectBlock(bot, block);
    if (ok === false) {
      // Either the block was already gone (fine, keep going) or the
      // inventory is full (collectBlock logs this) — check which.
      if (bot.inventory.emptySlotCount() === 0) break;
      continue;
    }
    mined++;
  }

  return mined;
}

// Scans within `scanRadius` of the bot's current position for the nearest ore
// block; if it's within `maxWander` of `originPos` (straight-line distance —
// the point on the main dig path this branch started from, so a snaking vein
// can never wander further than maxWander from the main path regardless of
// its own shape), mines the whole vein and returns. No-op otherwise.
async function scanAndMineVeins(bot, originPos, opts = {}) {
  const { scanRadius = 8, maxWander = 8, maxVeinBlocks = 64 } = opts;
  if (!bot._oreIds || bot._oreIds.size === 0) return 0;

  const positions = bot.findBlocks({
    matching: (block) => isOre(bot, block),
    maxDistance: scanRadius,
    count: 5,
  });
  if (!positions.length) return 0;

  // Nearest match within maxWander of the branch origin.
  let target = null;
  let bestDist = Infinity;
  for (const pos of positions) {
    const d = pos.distanceTo(originPos);
    if (d <= maxWander && d < bestDist) { bestDist = d; target = pos; }
  }
  if (!target) return 0;

  const startBlock = bot.blockAt(target);
  if (!startBlock) return 0;

  const vein = findVein(bot, startBlock, maxVeinBlocks)
    .filter(pos => pos.distanceTo(originPos) <= maxWander);
  if (!vein.length) return 0;

  return mineVein(bot, vein, opts);
}

// Standalone chat-command entry point — scans+mines from the bot's current
// position (so maxWander applies relative to wherever the bot already is).
async function mineNearbyOre(bot, opts = {}) {
  if (DIG_MODES.has(state.behaviorMode)) {
    bot.chat('Already busy digging. Say stop to cancel.');
    return;
  }

  setBehavior(bot, 'oremining', MASTER);
  bot.chat('Scanning for nearby ore...');

  let totalMined = 0;
  const origin = bot.entity.position.clone();
  // Keep branching to newly-found veins until nothing's left in range or the
  // bot is told to stop — each scanAndMineVeins call only clears one vein.
  while (state.behaviorMode === 'oremining') {
    const mined = await scanAndMineVeins(bot, bot.entity.position, {
      scanRadius: opts.scanRadius ?? 16,
      maxWander: opts.maxWander ?? 16,
    });
    if (mined === 0) break;
    totalMined += mined;
  }

  if (state.behaviorMode === 'oremining') {
    setBehavior(bot, 'idle', MASTER);
    bot.chat(totalMined > 0
      ? `Mined ${totalMined} ore block(s) nearby.`
      : 'No ore found nearby.');
  }
}

module.exports = { findVein, mineVein, scanAndMineVeins, mineNearbyOre };
