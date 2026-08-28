// tunnel.js — tunnel mining in MASTER's look direction
//
// Digs a tunnel forward (default 1-wide 2-tall, configurable). Hazard
// handling (lava/water sealing, falling blocks, torches, health-abort) lives
// in dig-core.js, shared with skills/roomdig.js and skills/oremine.js.
//
// Commands (wired in commands/activities.js):
//   "dig a tunnel", "mine forward", "tunnel [N]", "bore a tunnel"
//   "stop tunneling", "stop digging", "stop mining"

const { goals: { GoalBlock } } = require('../pathfinder-compat');
const state = require('../state');
const { setBehavior } = require('../behavior');
const { createMovements } = require('../movement');
const { MASTER } = require('../config');
const {
  yawToCardinal, dirName, leftOf, getBestPickaxe, healthOk, placeTorch,
  digColumn, DIG_MODES,
} = require('./dig-core');
const { scanAndMineVeins } = require('./oremine');

const DEFAULT_LENGTH = 32;
const TORCH_INTERVAL  = 8;   // place a torch every N steps

// ── Forward movement ──────────────────────────────────────────────────────────

async function stepForward(bot, targetPos) {
  try {
    const mv = createMovements(bot);
    bot.pathfinder.setMovements(mv);
    await bot.pathfinder.goto(new GoalBlock(targetPos.x, targetPos.y, targetPos.z));
  } catch {
    // Pathfinder failed — nudge forward with control states
    bot.clearControlStates();
    bot.setControlState('forward', true);
    await new Promise(r => setTimeout(r, 500));
    bot.clearControlStates();
  }
}

// ── Main tunnel function ──────────────────────────────────────────────────────

// opts.width/opts.height default to state.tunnelWidth/state.tunnelHeight
// (persisted, see state.js/persist.js) which themselves default to 1/2 —
// i.e. unchanged from the tunnel's original fixed 1-wide 2-tall behavior.
async function startTunnel(bot, length = DEFAULT_LENGTH, opts = {}) {
  if (DIG_MODES.has(state.behaviorMode)) {
    bot.chat('Already busy digging. Say stop to cancel.');
    return;
  }

  const width    = opts.width  ?? state.tunnelWidth  ?? 1;
  const height   = opts.height ?? state.tunnelHeight ?? 2;
  const chaseOre = opts.chaseOre ?? state.oreMiningEnabled ?? false;

  const masterEntity = bot.players[MASTER]?.entity;
  if (!masterEntity) { bot.chat("Can't see where you're looking."); return; }

  const dir  = yawToCardinal(masterEntity.yaw);
  const name = dirName(dir);
  const left = leftOf(dir);

  const pickaxe = getBestPickaxe(bot);
  if (!pickaxe) { bot.chat("I don't have a pickaxe."); return; }

  const leftSpan  = Math.floor((width - 1) / 2);
  const rightSpan = Math.ceil((width - 1) / 2);

  bot.chat(`Tunneling ${name} — ${length} blocks (${width}x${height}). Say stop to cancel.`);
  setBehavior(bot, 'tunneling', MASTER);
  bot.pathfinder.setGoal(null);

  let torchCounter = 0;

  for (let i = 0; i < length; i++) {
    if (state.behaviorMode !== 'tunneling') break;

    if (!healthOk(bot)) {
      bot.chat('Health critical — stopping tunnel!');
      break;
    }

    const feet         = bot.entity.position.floored();
    const centerTarget = feet.plus(dir); // 1 block ahead, feet level

    // ── Dig every column across the tunnel's width, feet to head-room ──────
    for (let w = -leftSpan; w <= rightSpan; w++) {
      const col = centerTarget.plus(left.scaled(w));
      await digColumn(bot, col.x, col.z, feet.y, feet.y + height - 1, pickaxe);
      if (state.behaviorMode !== 'tunneling') break;
    }
    if (state.behaviorMode !== 'tunneling') break;

    // ── Chase any ore vein within reach before moving on ───────────────────
    if (chaseOre) await scanAndMineVeins(bot, bot.entity.position, { maxWander: 8 });
    if (state.behaviorMode !== 'tunneling') break;

    // ── Step forward ────────────────────────────────────────────────────────
    await stepForward(bot, centerTarget);

    // ── Torch placement ────────────────────────────────────────────────────
    torchCounter++;
    if (torchCounter >= TORCH_INTERVAL) {
      torchCounter = 0;
      await placeTorch(bot, bot.entity.position.floored(), dir);
    }
  }

  if (state.behaviorMode === 'tunneling') {
    setBehavior(bot, 'idle', MASTER);
    bot.chat(`Tunnel complete — ${name}.`);
  }
}

module.exports = { startTunnel };
