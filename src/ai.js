/*
 * 四元素大富翁 · 电脑玩家（启发式，不读隐藏信息）
 * ------------------------------------------------------------------
 * 只通过 engine 的公开状态做决策：
 *   - 可以看到所有玩家的生命、元素数量、位置、建筑（HUD 本来就公开）
 *   - 不查看对手手牌 / 对手战备
 *   - 决策只返回“想做什么”，由 ui.js 调 engine 执行
 */
(function (root) {
  'use strict';

  const R = root.MonopolyRules;
  const E = root.MonopolyEngine;
  const P = E.PHASES;

  function total(player) { return E.totalElements(player); }

  function canAlchemy(player) {
    return R.ELEMENT_KEYS.every(function (key) { return player.elements[key] >= 1; });
  }

  function enemiesOn(game, player) {
    return game.players.filter(function (other) {
      return other.alive && other.id !== player.id && other.pos === player.pos;
    });
  }

  function combinations(items, count) {
    const result = [];
    const current = [];
    function walk(start) {
      if (current.length === count) { result.push(current.slice()); return; }
      for (let i = start; i < items.length; i += 1) {
        current.push(items[i]);
        walk(i + 1);
        current.pop();
      }
    }
    walk(0);
    return result;
  }

  /** 落点本身的价值（不含行动）。 */
  function landingScore(game, player, tileIndex) {
    const tile = game.tiles[tileIndex];
    let score = 0;

    if (tile.type === 'normal') {
      if (tile.building) {
        if (tile.building.owner === player.id) {
          score += 5 + Math.min(4, tile.building.level);
        } else {
          const toll = tile.building.level;
          const damage = Math.max(0, toll - total(player));
          // 元素很多时过路费只是“花钱”，不应该让它完全不敢踩敌人；
          // 残血 / 缺元素时才重罚。
          score -= 1 + Math.min(4, toll * 0.3) + damage * 2.5;
          if (damage >= player.hp) score -= 50;
        }
      } else {
        score += 2;
        if (tile.element === player.element) score += 0.7;
      }
    } else if (tile.type === 'magic') {
      score += canAlchemy(player) ? 5 : 1.5;
    } else if (tile.type === 'chaos') {
      score += 1.6;
    } else {
      score += 0.6;
    }

    const enemies = game.players.filter(function (other) {
      return other.alive && other.id !== player.id && other.pos === tileIndex;
    });
    const aliveCount = game.players.filter(function (other) { return other.alive; }).length;
    if (aliveCount <= 2) {
      // 只剩两人时主动“追人”：朝对手方向靠拢，避免双方各自绕圈到天荒地老。
      const opponent = game.players.filter(function (other) {
        return other.alive && other.id !== player.id;
      })[0];
      if (opponent) {
        const diff = Math.abs(tileIndex - opponent.pos);
        const distance = Math.min(diff, R.BOARD_SIZE - diff);
        score += (R.BOARD_SIZE - distance) * 0.8;
      }
    } else {
      // 3 人以上时也给一点“靠近对手”的倾向，避免所有人各自在领地刷元素。
      const opponents = game.players.filter(function (other) {
        return other.alive && other.id !== player.id;
      });
      let nearest = R.BOARD_SIZE;
      opponents.forEach(function (other) {
        const diff = Math.abs(tileIndex - other.pos);
        nearest = Math.min(nearest, Math.min(diff, R.BOARD_SIZE - diff));
      });
      const weight = aliveCount === 3 ? 0.35 : 0.08;
      score += (R.BOARD_SIZE - nearest) * weight;
    }

    if (enemies.length > 0) {
      const weakest = enemies.reduce(function (a, b) { return a.hp <= b.hp ? a : b; });
      score += aliveCount <= 2 ? 6 : 2.5;
      if (total(player) >= 8) score += 2;
      if (weakest.hp <= 2) score += 1.5;
      if (total(weakest) === 0) score += 1.5;
      if (total(player) <= 1) score -= 2;
    }

    return score;
  }

  /** 落点后如果带 ⚡，行动的价值。 */
  function actionScore(game, player, tileIndex, hasAction) {
    if (!hasAction) return 0;
    const tile = game.tiles[tileIndex];
    let score = 0;

    if (tile.type === 'normal') {
      const own = tile.building && tile.building.owner === player.id;
      const empty = !tile.building;
      const cost = (own ? tile.building.level : 0) + 1;
      if ((empty || own) && player.elements[tile.element] >= cost) {
        score += 2.4;
        if (own) score += 0.8;
        if (total(player) - cost >= 2) score += 1.5;
      } else {
        score += 0.6;
      }
    } else if (tile.type === 'magic') {
      score += canAlchemy(player) && player.magicCards.length < 5 ? 4.5 : 0.8;
    } else if (tile.type === 'chaos') {
      score += 2.4;
    } else {
      score += 0.9;
    }
    return score;
  }

  /** 靴子传送目标：综合落点与行动价值。 */
  function chooseTeleportTarget(game, player) {
    let best = player.pos;
    let bestScore = -Infinity;
    for (let index = 0; index < R.BOARD_SIZE; index += 1) {
      const score = landingScore(game, player, index) +
        actionScore(game, player, index, true) + game.rng() * 0.05;
      if (score > bestScore) { bestScore = score; best = index; }
    }
    return best;
  }

  function evaluateMove(game, player, combo, teleportTarget) {
    let target = player.pos;
    let score = 0;
    const hasAction = combo.indexOf('action') !== -1;
    const hasBoots = combo.indexOf('boots') !== -1;

    if (hasBoots) {
      target = teleportTarget;
      score += 3.2; // 机动性
      score -= 1.6; // 消耗一张卡
    } else {
      let steps = 0;
      combo.forEach(function (option) {
        if (typeof option === 'number') steps += game.dice[option];
      });
      target = (player.pos + steps) % R.BOARD_SIZE;
      if (steps === 0) score -= 2;
    }

    score += landingScore(game, player, target);
    score += actionScore(game, player, target, hasAction);
    return { combo: combo, score: score + game.rng() * 0.15, target: target };
  }

  function decideMove(game) {
    const player = E.currentPlayer(game);
    const slots = player.speed;
    const options = game.dice.map(function (_, index) { return index; });
    options.push('action');
    if (player.magicCards.indexOf('boots') !== -1) options.push('boots');

    const teleportTarget = chooseTeleportTarget(game, player);
    let best = null;
    combinations(options, slots).forEach(function (combo) {
      const evaluated = evaluateMove(game, player, combo, teleportTarget);
      if (!best || evaluated.score > best.score) best = evaluated;
    });

    if (!best) {
      return { type: 'move', options: game.dice.slice(0, slots).map(function (_, i) { return i; }) };
    }
    return { type: 'move', options: best.combo };
  }

  function decideAction(game) {
    const player = E.currentPlayer(game);
    const tile = game.tiles[player.pos];
    const totalElements = total(player);
    const candidates = [];

    if (tile.type === 'normal') {
      const own = tile.building && tile.building.owner === player.id;
      const empty = !tile.building;
      if (empty || own) {
        const cost = (own ? tile.building.level : 0) + 1;
        if (player.elements[tile.element] >= cost && totalElements - cost >= 1) {
          candidates.push({ action: 'build', score: 3.2 + (own ? 0.5 : 1) });
        }
      }
      if (!tile.building || own) {
        candidates.push({
          action: 'extract',
          score: 1.6 + (tile.element === player.element ? 0.6 : 0) + (own ? 0.5 : 0)
        });
      }
      candidates.push({ action: 'pray', score: 1.1 });
    } else if (tile.type === 'chaos') {
      candidates.push({ action: 'drawChaosCard', score: 3.4 });
      candidates.push({ action: 'pray', score: 0.9 });
    } else if (tile.type === 'magic') {
      if (canAlchemy(player) && player.magicCards.length < 5) {
        candidates.push({ action: 'alchemy', score: 4.2 });
      }
      candidates.push({ action: 'pray', score: 1.1 });
    } else {
      candidates.push({ action: 'pray', score: 1.0 });
    }

    candidates.sort(function (a, b) { return b.score - a.score; });
    return candidates.length > 0 ? candidates[0].action : 'skip';
  }

  function decideDefender(game) {
    const player = E.currentPlayer(game);
    const enemies = enemiesOn(game, player);
    if (enemies.length === 0) return null;
    if (total(player) < 2) return null;

    let best = null;
    enemies.forEach(function (enemy) {
      // 基础进攻性：只要元素不算少，就倾向于开战，避免四个 AI 互相观望到天荒地老。
      let score = 2.2 + (4 - enemy.hp) * 1.1;
      if (total(player) >= 3) score += 0.6;
      if (total(player) >= 6) score += 0.6;
      if (enemy.hp <= 2) score += 1.5;
      if (total(enemy) === 0) score += 3;
      if (total(player) < 3) score -= 2;
      if (player.hp <= 1) score -= 1.2;
      if (!best || score > best.score) best = { id: enemy.id, score: score };
    });

    if (!best || best.score < 2.4) return null;
    return best.id;
  }

  function decideShield(game) {
    const player = game.players[game.battle.defenderId];
    if (player.hp <= 2) return true;
    if (total(player) === 0) return true;
    return false;
  }

  /** 攻方出牌：优先打出不同颜色，提高对手“完全匹配”的难度。 */
  function decideAttack(game) {
    const battle = game.battle;
    const defender = game.players[battle.defenderId];
    const reserve = battle.reserveA;
    if (reserve.length === 0) return [];

    const distinct = [];
    const seen = {};
    reserve.forEach(function (key, index) {
      if (!seen[key]) { seen[key] = true; distinct.push(index); }
    });

    const wanted = 4;
    const target = Math.min(wanted, reserve.length);
    const picked = distinct.slice(0, target);

    for (let i = 0; i < reserve.length && picked.length < target; i += 1) {
      if (picked.indexOf(i) === -1) picked.push(i);
    }

    return picked.sort(function (a, b) { return a - b; });
  }

  /** 在 reserve 中找能完全匹配 played 的索引；找不到返回 null。 */
  function findDefenseIndices(reserve, played) {
    const need = {};
    played.forEach(function (key) { need[key] = (need[key] || 0) + 1; });

    const used = {};
    const indices = [];
    const keys = Object.keys(need);
    for (let k = 0; k < keys.length; k += 1) {
      const key = keys[k];
      for (let i = 0; i < reserve.length; i += 1) {
        if (used[i] || reserve[i] !== key) continue;
        used[i] = true;
        indices.push(i);
        need[key] -= 1;
        if (need[key] === 0) break;
      }
      if (need[key] !== 0) return null;
    }
    return indices;
  }

  function decideDefense(game) {
    const battle = game.battle;
    const player = game.players[battle.defenderId];
    const indices = findDefenseIndices(battle.reserveB, battle.playedA);
    if (!indices) return null;

    if (player.hp <= 2) return indices;
    if (total(player) - indices.length >= 2) return indices;
    return game.rng() < 0.5 ? indices : null;
  }

  /** 祈祷 4 选 1：优先补本色（用于建造），否则补最少的元素。 */
  function decidePrayElement(game) {
    const player = E.currentPlayer(game);
    if (player.elements[player.element] <= 1) return player.element;

    let best = R.ELEMENT_KEYS[0];
    R.ELEMENT_KEYS.forEach(function (key) {
      if (player.elements[key] < player.elements[best]) best = key;
    });
    return best;
  }

  /** 统一入口。 */
  function decide(game) {
    const player = E.currentPlayer(game);

    // 背包里的 eye / wine 不占速度，先处理掉，避免 AI 攒一堆卡不用。
    if ([P.ROLL, P.SELECT, P.ACTION, P.TURN_END].indexOf(game.phase) !== -1) {
      const wineIndex = player.magicCards.indexOf('wine');
      const eyeIndex = player.magicCards.indexOf('eye');
      if (wineIndex !== -1 && player.hp < player.maxHp && player.hp <= 2) {
        return { type: 'card', index: wineIndex };
      }
      if (eyeIndex !== -1) {
        return { type: 'card', index: eyeIndex };
      }
      if (wineIndex !== -1 && player.hp < player.maxHp) {
        return { type: 'card', index: wineIndex };
      }
    }

    switch (game.phase) {
      case P.ROLL:
        return { type: 'roll' };
      case P.SELECT:
        return decideMove(game);
      case P.TARGETING:
        return { type: 'teleport', index: chooseTeleportTarget(game, player) };
      case P.ACTION:
        return { type: 'action', action: decideAction(game) };
      case P.PRAY_CHOOSE:
        return { type: 'prayElement', element: decidePrayElement(game) };
      case P.BATTLE_PROMPT:
        return { type: 'battle', defenderId: decideDefender(game) };
      case P.BATTLE_SHIELD_PROMPT:
        return { type: 'shield', use: decideShield(game) };
      case P.BATTLE_A_PICK:
        return { type: 'attack', indices: decideAttack(game) };
      case P.BATTLE_B_PICK:
        return { type: 'defense', indices: decideDefense(game) };
      case P.BATTLE_RESULT:
        return { type: 'finish' };
      case P.TURN_END:
        return { type: 'end' };
      default:
        return { type: 'noop' };
    }
  }

  root.MonopolyAI = {
    decide: decide,
    landingScore: landingScore,
    actionScore: actionScore,
    chooseTeleportTarget: chooseTeleportTarget,
    findDefenseIndices: findDefenseIndices
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
