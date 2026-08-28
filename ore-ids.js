// ore-ids.js — shared ore-block classification
//
// A static, registry-resolved name list (this server runs decorative/retexture
// mods, not ore-adding mods, so keyword-matching like movement.js's
// buildOpenableIds/buildClimbableIds isn't needed here — a fixed vanilla list,
// resolved to this server's actual numeric IDs at spawn time, is sufficient
// and matches skills/find_valuable_blocks.js's existing precedent).

const ORE_NAMES = [
  'coal_ore', 'deepslate_coal_ore',
  'iron_ore', 'deepslate_iron_ore',
  'copper_ore', 'deepslate_copper_ore',
  'gold_ore', 'deepslate_gold_ore',
  'redstone_ore', 'deepslate_redstone_ore',
  'lapis_ore', 'deepslate_lapis_ore',
  'diamond_ore', 'deepslate_diamond_ore',
  'emerald_ore', 'deepslate_emerald_ore',
  'nether_gold_ore', 'nether_quartz_ore', 'ancient_debris',
];

// Resolve ORE_NAMES to this server's actual numeric block IDs. Call once at
// spawn (mirrors movement.js's buildOpenableIds/buildClimbableIds) and cache
// on bot._oreIds — registry IDs can differ per server/version.
function buildOreIds(bot) {
  const ids = new Set();
  for (const name of ORE_NAMES) {
    const id = bot.registry.blocksByName[name]?.id;
    if (id !== undefined) ids.add(id);
  }
  return ids;
}

function isOre(bot, block) {
  return !!(block && bot._oreIds && bot._oreIds.has(block.type));
}

module.exports = { ORE_NAMES, buildOreIds, isOre };
