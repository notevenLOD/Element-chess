import '../src/rules.js';
import '../src/engine.js';

export const R = globalThis.MonopolyRules;
export const E = globalThis.MonopolyEngine;

/** mulberry32：可复现的随机数，方便复现 bug。 */
export function seeded(seed) {
  let state = seed >>> 0;
  return function () {
    state += 0x6D2B79F5;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function newGame(seed = 1) {
  return E.createGame({ rng: seeded(seed) });
}

export function counts(list) {
  const result = {};
  list.forEach(function (key) { result[key] = (result[key] || 0) + 1; });
  return result;
}

/** 在 reserveB 中找出能防住 playedA 的索引；找不到返回 null。 */
export function defenseIndices(reserveB, playedA) {
  const need = counts(playedA);
  const used = new Set();
  const indices = [];

  for (const key of Object.keys(need)) {
    for (let i = 0; i < reserveB.length; i += 1) {
      if (used.has(i) || reserveB[i] !== key) continue;
      used.add(i);
      indices.push(i);
      need[key] -= 1;
      if (need[key] === 0) break;
    }
    if (need[key] !== 0) return null;
  }
  return indices;
}

/**
 * 随机对局驱动器：所有分支都走引擎公开 API，用来发现崩溃 / 死循环。
 * 返回执行的动作步数。
 */
export function playRandom(game, maxActions = 30000) {
  const rng = game.rng;
  let actions = 0;

  while (game.phase !== 'GAME_OVER' && actions < maxActions) {
    actions += 1;

    if (game.phase === 'ROLL') {
      E.rollDice(game);
      continue;
    }

    if (game.phase === 'SELECT') {
      const player = E.currentPlayer(game);
      const picks = [];
      const slots = player.speed;

      if (rng() < 0.55) picks.push('action');
      if (player.magicCards.indexOf('boots') !== -1 && rng() < 0.2 && picks.length < slots) {
        picks.push('boots');
      }

      const diceIndices = game.dice.map(function (_, index) { return index; });
      for (let i = diceIndices.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = diceIndices[i]; diceIndices[i] = diceIndices[j]; diceIndices[j] = tmp;
      }
      let cursor = 0;
      while (picks.length < slots) {
        picks.push(diceIndices[cursor % diceIndices.length]);
        cursor += 1;
      }

      picks.forEach(function (option) { E.toggleOption(game, option); });

      const result = E.confirmMove(game);
      if (result.mode === 'move') {
        for (let step = 0; step < result.steps; step += 1) E.moveStep(game);
        E.resolveLanding(game);
      }
      continue;
    }

    if (game.phase === 'TARGETING') {
      E.teleport(game, Math.floor(rng() * R.BOARD_SIZE));
      continue;
    }

    if (game.phase === 'ACTION') {
      const options = ['build', 'extract', 'pray', 'alchemy', 'chaos'];
      for (let i = options.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = options[i]; options[i] = options[j]; options[j] = tmp;
      }
      let acted = false;
      for (const option of options) {
        if (option === 'build' && E.build(game)) { acted = true; break; }
        if (option === 'extract' && E.extract(game)) { acted = true; break; }
        if (option === 'pray' && E.pray(game)) { acted = true; break; }
        if (option === 'alchemy' && E.alchemy(game)) { acted = true; break; }
        if (option === 'chaos' && E.drawChaosCard(game).ok) { acted = true; break; }
      }
      if (!acted) E.skipAction(game);
      continue;
    }

    if (game.phase === 'PRAY_CHOOSE') {
      E.choosePrayElement(game, R.ELEMENT_KEYS[Math.floor(rng() * R.ELEMENT_KEYS.length)]);
      continue;
    }

    if (game.phase === 'BATTLE_PROMPT') {
      const player = E.currentPlayer(game);
      const enemies = E.getEnemiesOnTile(game, player);
      if (enemies.length > 0 && rng() < 0.85) {
        E.startBattle(game, enemies[Math.floor(rng() * enemies.length)].id);
      } else {
        E.skipBattle(game);
      }
      continue;
    }

    if (game.phase === 'BATTLE_SHIELD_PROMPT') {
      if (rng() < 0.5) E.useShieldInBattle(game);
      else E.declineShield(game);
      continue;
    }

    if (game.phase === 'BATTLE_A_PICK') {
      const battle = game.battle;
      const total = battle.reserveA.length;
      const wanted = Math.floor(rng() * (total + 1));
      const indices = battle.reserveA.map(function (_, index) { return index; });
      for (let i = indices.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = indices[i]; indices[i] = indices[j]; indices[j] = tmp;
      }
      indices.slice(0, wanted).forEach(function (index) { E.toggleBattleSelectA(game, index); });
      E.confirmAttackA(game);
      continue;
    }

    if (game.phase === 'BATTLE_B_PICK') {
      const battle = game.battle;
      const indices = defenseIndices(battle.reserveB, battle.playedA);
      if (indices && rng() < 0.9) {
        indices.forEach(function (index) { E.toggleBattleSelectB(game, index); });
        const ok = E.confirmDefenseB(game);
        if (!ok) throw new Error('canDefend 与 confirmDefenseB 不一致');
      } else {
        E.giveUpDefenseB(game);
      }
      continue;
    }

    if (game.phase === 'BATTLE_RESULT') {
      E.finishBattlePhase(game);
      continue;
    }

    if (game.phase === 'TURN_END') {
      E.endTurn(game);
      continue;
    }

    throw new Error('未知阶段：' + game.phase);
  }

  return actions;
}
