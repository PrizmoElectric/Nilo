// dig-core.js — shared hazard-aware digging primitives
//
// Extracted from tunnel.js (which was the only consumer until roomdig.js and
// oremine.js needed the same hazard handling). Nothing here is tunnel-specific:
//   - Lava/water sealing before a block is exposed
//   - Falling-block (sand/gravel/concrete powder) awareness
//   - Torch placement
//   - Health-abort check
//   - A single hazard-safe block dig
//
// tunnel.js, roomdig.js and oremine.js all pull from here rather than each
// keeping their own copy.

const Vec3 = require('vec3');

const FALLING_BLOCKS   = new Set(['sand','red_sand','gravel','concrete_powder',
  'white_concrete_powder','orange_concrete_powder','magenta_concrete_powder',
  'light_blue_concrete_powder','yellow_concrete_powder','lime_concrete_powder',
  'pink_concrete_powder','gray_concrete_powder','light_gray_concrete_powder',
  'cyan_concrete_powder','purple_concrete_powder','blue_concrete_powder',
  'brown_concrete_powder','green_concrete_powder','red_concrete_powder',
  'black_concrete_powder']);
const DANGEROUS_FLUIDS = new Set(['lava', 'flowing_lava']);
const ALL_FLUIDS       = new Set(['lava','flowing_lava','water','flowing_water']);

// behaviorMode values that mean "actively digging" — shared by tunnel.js,
// roomdig.js, oremine.js (mutual-exclusion checks) and
// commands/navigation.js (so "stop digging"/"stop mining" interrupts all of
// them, not just the original tunnel).
const DIG_MODES = new Set(['tunneling', 'boxdigging', 'oremining']);

// ── Direction helpers ─────────────────────────────────────────────────────────

// Snap a mineflayer yaw to the nearest cardinal direction vector, using the
// same convention mineflayer's own raycasting uses (gaze.js / commands/misc.js):
// dir = (-sin(yaw), sin(pitch), -cos(yaw)).
function yawToCardinal(yaw) {
  const dx = -Math.sin(yaw);
  const dz = -Math.cos(yaw);
  return Math.abs(dx) > Math.abs(dz)
    ? new Vec3(Math.sign(dx), 0, 0)
    : new Vec3(0, 0, Math.sign(dz));
}

function dirName(dir) {
  if (dir.z ===  1) return 'south';
  if (dir.z === -1) return 'north';
  if (dir.x ===  1) return 'east';
  return 'west';
}

// Left-perpendicular of a horizontal direction (for torch/room wall placement)
function leftOf(dir) { return new Vec3(-dir.z, 0, dir.x); }

// ── Tool helpers ──────────────────────────────────────────────────────────────

function getBestPickaxe(bot) {
  const priority = [
    'netherite_pickaxe','diamond_pickaxe','iron_pickaxe',
    'stone_pickaxe','wooden_pickaxe','golden_pickaxe',
  ];
  for (const name of priority) {
    const item = bot.inventory.items().find(i => i.name === name);
    if (item) return item;
  }
  return bot.inventory.items().find(i => i.name.includes('pickaxe')) ?? null;
}

function getSealBlock(bot) {
  return bot.inventory.items().find(i =>
    ['cobblestone','stone','dirt','netherrack','gravel','sand','andesite',
     'diorite','granite','deepslate'].some(k => i.name.includes(k))
  ) ?? null;
}

function getTorch(bot) {
  return bot.inventory.items().find(i =>
    i.name === 'torch' || i.name === 'soul_torch' ||
    (i.name.includes('torch') && !i.name.includes('torchflower'))
  ) ?? null;
}

// ── Health ────────────────────────────────────────────────────────────────────

function healthOk(bot, threshold = 4) {
  return bot.health > threshold;
}

// ── Hazard sealing ────────────────────────────────────────────────────────────

// Before breaking `targetBlock`, plug any adjacent dangerous fluid faces
// by placing a solid block into them from the target's face.
async function sealAdjacent(bot, targetBlock, fluidSet) {
  if (!targetBlock) return;
  const seal = getSealBlock(bot);
  if (!seal) return;

  const faces = [
    new Vec3(1,0,0), new Vec3(-1,0,0),
    new Vec3(0,1,0), new Vec3(0,-1,0),
    new Vec3(0,0,1), new Vec3(0,0,-1),
  ];

  for (const face of faces) {
    const nb = bot.blockAt(targetBlock.position.plus(face));
    if (!nb || !fluidSet.has(nb.name)) continue;
    try {
      await bot.equip(seal, 'hand');
      await bot.placeBlock(targetBlock, face);
      console.log(`[DIG-CORE] Sealed ${nb.name} at ${nb.position}`);
    } catch (err) {
      console.error('[DIG-CORE] Seal error:', err.message);
    }
  }
}

// ── Torch placement ───────────────────────────────────────────────────────────

async function placeTorch(bot, pos, dir) {
  const torch = getTorch(bot);
  if (!torch) return;

  const left = leftOf(dir);
  // Try: left wall, right wall, then floor
  const candidates = [
    { wallPos: pos.plus(left),         face: left.scaled(-1)    },
    { wallPos: pos.minus(left),        face: left               },
    { wallPos: pos.offset(0, -1, 0),   face: new Vec3(0, 1, 0)  },
  ];

  for (const { wallPos, face } of candidates) {
    const wallBlock = bot.blockAt(wallPos);
    if (!wallBlock || wallBlock.boundingBox === 'empty') continue;
    try {
      await bot.equip(torch, 'hand');
      await bot.placeBlock(wallBlock, face);
      return;
    } catch (_) {}
  }
}

// ── Block breaking ────────────────────────────────────────────────────────────

// Safely dig a single block: seal hazards first, then break.
async function safeDig(bot, pos, pickaxe) {
  const block = bot.blockAt(pos);
  if (!block) return;
  if (block.name === 'air' || block.name === 'cave_air') return;
  if (block.boundingBox === 'empty' && !ALL_FLUIDS.has(block.name)) return; // already clear

  // Seal dangerous fluids adjacent to this block before we expose them
  await sealAdjacent(bot, block, DANGEROUS_FLUIDS);
  // Also seal water that would flood in
  await sealAdjacent(bot, block, new Set(['water', 'flowing_water']));

  // Re-equip pickaxe (sealing may have changed held item)
  const pick = pickaxe ?? getBestPickaxe(bot);
  if (pick) {
    try { await bot.equip(pick, 'hand'); } catch (_) {}
  }

  const freshBlock = bot.blockAt(pos);
  if (!freshBlock || freshBlock.name === 'air' || freshBlock.name === 'cave_air') return;
  if (ALL_FLUIDS.has(freshBlock.name)) return; // sealed, now a solid block — re-check next loop

  try {
    await bot.dig(freshBlock, true); // true = force dig even if not looking at it
  } catch (err) {
    if (!err.message?.includes('already')) {
      console.error(`[DIG-CORE] Dig error at ${pos}: ${err.message}`);
    }
  }
}

// Dig every block in a vertical column [yMin,yMax] (inclusive) at (x,z),
// top-down so falling sand/gravel lands on an already-cleared floor rather
// than re-triggering a dig, plus a pre-check one block above the column's top
// (a falling block sitting there would drop in as soon as the top opens —
// same hazard tunnel.js's old ceiling check covered) and a post-pass re-check
// for anything that fell into the column while digging. Shared by tunnel.js
// (one column per forward step) and roomdig.js's digBox (one column per
// footprint cell) — no pathfinding here, callers path to the column first.
async function digColumn(bot, x, z, yMin, yMax, pickaxe) {
  const above = bot.blockAt(new Vec3(x, yMax + 1, z));
  if (above && FALLING_BLOCKS.has(above.name)) {
    await safeDig(bot, new Vec3(x, yMax + 1, z), pickaxe);
  }
  for (let y = yMax; y >= yMin; y--) {
    await safeDig(bot, new Vec3(x, y, z), pickaxe);
  }
  for (let y = yMax; y >= yMin; y--) {
    const post = bot.blockAt(new Vec3(x, y, z));
    if (post && FALLING_BLOCKS.has(post.name)) {
      await safeDig(bot, new Vec3(x, y, z), pickaxe);
    }
  }
}

module.exports = {
  FALLING_BLOCKS, DANGEROUS_FLUIDS, ALL_FLUIDS, DIG_MODES,
  yawToCardinal, dirName, leftOf,
  getBestPickaxe, getSealBlock, getTorch, healthOk,
  sealAdjacent, placeTorch, safeDig, digColumn,
};
