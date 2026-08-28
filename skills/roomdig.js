// roomdig.js — arbitrary box/room digging
//
// digBox is the corner-driven primitive: give it two inclusive corners and it
// clears everything between them, hazard-safe (via dig-core.js), optionally
// chasing ore veins along the way (oremine.js). It's what both a natural-
// language "dig a room WxLxH" command (digRoom, below) and the RED TERMINAL's
// visual area-selection tool (via the `digarea` chat command) end up calling —
// the latter needs no direction inference at all, since the UI already
// computed exact world coordinates.

const Vec3 = require('vec3');
const { goals: { GoalNear } } = require('../pathfinder-compat');
const state = require('../state');
const { setBehavior } = require('../behavior');
const { createMovements } = require('../movement');
const { MASTER } = require('../config');
const {
  healthOk, placeTorch, getBestPickaxe, leftOf, yawToCardinal,
  digColumn, DIG_MODES,
} = require('./dig-core');
const { scanAndMineVeins } = require('./oremine');

const DEFAULT_ROOM_DIMS = { width: 3, length: 5, height: 3 };

// Dig every block in the inclusive box [min,max]. One column per (x,z) cell,
// top-down (dig-core.js's digColumn), pathing to each column first. Manages
// its own behaviorMode ('boxdigging') for the duration, checks health and the
// stop-command each column, places a torch every `torchInterval` columns
// (only if opts.torchDir is given — the digRoom wrapper below sets it; the
// digarea chat command, with no meaningful "forward" direction, leaves
// torches off), and optionally branches off to mine ore veins.
async function digBox(bot, min, max, opts = {}) {
  const { chaseOre = false, torchInterval = 8, torchDir = null } = opts;

  if (DIG_MODES.has(state.behaviorMode)) {
    bot.chat('Already busy digging. Say stop to cancel.');
    return;
  }

  const pickaxe = getBestPickaxe(bot);
  if (!pickaxe) { bot.chat("I don't have a pickaxe."); return; }

  const lo = new Vec3(Math.min(min.x, max.x), Math.min(min.y, max.y), Math.min(min.z, max.z));
  const hi = new Vec3(Math.max(min.x, max.x), Math.max(min.y, max.y), Math.max(min.z, max.z));
  const total = (hi.x - lo.x + 1) * (hi.y - lo.y + 1) * (hi.z - lo.z + 1);

  bot.chat(`Digging out ${total} blocks. Say stop to cancel.`);
  setBehavior(bot, 'boxdigging', MASTER);

  let torchCounter = 0;

  outer:
  for (let z = lo.z; z <= hi.z; z++) {
    for (let x = lo.x; x <= hi.x; x++) {
      if (state.behaviorMode !== 'boxdigging') break outer;
      if (!healthOk(bot)) { bot.chat('Health critical — stopping dig!'); break outer; }

      try {
        bot.pathfinder.setMovements(createMovements(bot));
        await bot.pathfinder.goto(new GoalNear(x, hi.y, z, 2));
      } catch (_) { /* best-effort — safeDig force-digs regardless of range */ }

      await digColumn(bot, x, z, lo.y, hi.y, pickaxe);

      if (chaseOre) await scanAndMineVeins(bot, bot.entity.position, { maxWander: 8 });

      if (torchDir) {
        torchCounter++;
        if (torchCounter >= torchInterval) {
          torchCounter = 0;
          await placeTorch(bot, bot.entity.position.floored(), torchDir);
        }
      }
    }
  }

  if (state.behaviorMode === 'boxdigging') {
    setBehavior(bot, 'idle', MASTER);
    bot.chat('Dig complete.');
  }
}

// Natural-language wrapper: computes corners from MASTER's position + look
// direction + requested dims, then delegates to digBox. width splits across
// the perpendicular axis (left/right of the forward line), height extends up
// from foot level, length extends forward from one block ahead of the bot's
// feet (so the bot's own standing block isn't dug out from under it first).
async function digRoom(bot, dims = DEFAULT_ROOM_DIMS, opts = {}) {
  const masterEntity = bot.players[MASTER]?.entity;
  if (!masterEntity) { bot.chat("Can't see where you're looking."); return; }

  const { width, length, height } = { ...DEFAULT_ROOM_DIMS, ...dims };
  const dir  = yawToCardinal(masterEntity.yaw);
  const left = leftOf(dir);

  const feet  = bot.entity.position.floored();
  const start = feet.plus(dir);

  const leftSpan  = Math.floor((width - 1) / 2);
  const rightSpan = Math.ceil((width - 1) / 2);

  const a = start.plus(left.scaled(leftSpan));
  const b = start.minus(left.scaled(rightSpan)).plus(dir.scaled(length - 1));

  const min = new Vec3(Math.min(a.x, b.x), feet.y, Math.min(a.z, b.z));
  const max = new Vec3(Math.max(a.x, b.x), feet.y + height - 1, Math.max(a.z, b.z));

  return digBox(bot, min, max, { ...opts, torchDir: dir });
}

module.exports = { digBox, digRoom, DEFAULT_ROOM_DIMS };
