import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers.mjs';
import '../src/ai.js';

const R = globalThis.MonopolyRules;
const E = globalThis.MonopolyEngine;
const AI = globalThis.MonopolyAI;

function apply(game, decision) {
  switch (decision.type) {
    case 'roll':
      return E.rollDice(game);
    case 'card':
      return E.useCard(game, decision.index).ok;
    case 'move': {
      decision.options.forEach(function (option) {
        assert.equal(E.toggleOption(game, option), true, 'AI 选了非法选项：' + option);
      });
      const result = E.confirmMove(game);
      assert.equal(result.ok, true, 'AI 的组合不合法');
      if (result.mode === 'move') {
        for (let step = 0; step < result.steps; step += 1) E.moveStep(game);
        E.resolveLanding(game);
      }
      return true;
    }
    case 'teleport':
      return E.teleport(game, decision.index);
    case 'action':
      if (decision.action === 'skip') return E.skipAction(game);
      if (E[decision.action](game)) return true;
      return E.skipAction(game);
    case 'prayElement':
      return E.choosePrayElement(game, decision.element);
    case 'battle':
      return decision.defenderId === null
        ? E.skipBattle(game)
        : E.startBattle(game, decision.defenderId);
    case 'shield':
      return decision.use ? E.useShieldInBattle(game) : E.declineShield(game);
    case 'attack':
      decision.indices.forEach(function (index) { E.toggleBattleSelectA(game, index); });
      return E.confirmAttackA(game);
    case 'defense':
      if (!decision.indices) return E.giveUpDefenseB(game);
      decision.indices.forEach(function (index) { E.toggleBattleSelectB(game, index); });
      if (E.confirmDefenseB(game)) return true;
      return E.giveUpDefenseB(game);
    case 'finish':
      return E.finishBattlePhase(game);
    case 'end':
      return E.endTurn(game);
    default:
      return false;
  }
}

function aiGame(seed) {
  return E.createGame({
    mode: 'ai',
    aiPlayers: [0, 1, 2, 3],
    rng: E.makeRng(seed)
  });
}

test('AI：能完整打完 12 个随机种子，且所有决策都被引擎接受', function () {
  for (let seed = 1; seed <= 12; seed += 1) {
    const game = aiGame(seed);
    let steps = 0;

    while (game.phase !== E.PHASES.GAME_OVER && steps < 12000) {
      const decision = AI.decide(game);
      const accepted = apply(game, decision);
      if (decision.type !== 'noop') {
        assert.ok(accepted !== false, '种子 ' + seed + '：AI 决策被拒绝 ' + JSON.stringify(decision));
      }
      steps += 1;
    }

    assert.equal(game.phase, E.PHASES.GAME_OVER, '种子 ' + seed + ' 未结束');
    assert.ok(steps < 12000);
    assert.ok(game.players.filter(function (p) { return p.alive; }).length <= 1);
  }
});

test('AI：面对 1 血对手会开战，面对满血对手且自身元素不足会克制', function () {
  const game = E.createGame({ mode: 'ai', aiPlayers: [0, 1, 2, 3], rng: E.makeRng(7) });
  const ai = game.players[0];
  const enemy = game.players[1];

  ai.pos = 5;
  enemy.pos = 5;
  enemy.hp = 1;
  ai.elements = { fire: 2, water: 2, thunder: 2, wind: 2 };
  game.phase = E.PHASES.BATTLE_PROMPT;
  assert.equal(AI.decide(game).defenderId, enemy.id);

  enemy.hp = 4;
  ai.elements = { fire: 1, water: 0, thunder: 0, wind: 0 };
  game.phase = E.PHASES.BATTLE_PROMPT;
  assert.equal(AI.decide(game).defenderId, null, '元素不足时不应主动开战');
});

test('AI：生命低或没有元素时会使用战神之盾', function () {
  const game = E.createGame({ mode: 'ai', aiPlayers: [0, 1, 2, 3], rng: E.makeRng(8) });
  const defender = game.players[1];

  game.battle = {
    attackerId: 0, defenderId: 1,
    reserveA: [], reserveB: [], selectedA: [], selectedB: [],
    playedA: [], playedB: [], lastOutcome: null
  };
  game.phase = E.PHASES.BATTLE_SHIELD_PROMPT;

  defender.hp = 2;
  defender.elements = { fire: 1, water: 1, thunder: 1, wind: 1 };
  assert.equal(AI.decide(game).use, true);

  defender.hp = 4;
  defender.elements = { fire: 1, water: 1, thunder: 1, wind: 1 };
  assert.equal(AI.decide(game).use, false);

  defender.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  assert.equal(AI.decide(game).use, true);
});

test('AI：防守能精确匹配时优先匹配，匹配不到就放弃', function () {
  const game = E.createGame({ mode: 'ai', aiPlayers: [0, 1, 2, 3], rng: E.makeRng(9) });
  const defender = game.players[1];
  defender.hp = 2;

  game.battle = {
    attackerId: 0, defenderId: 1,
    reserveA: [], reserveB: ['fire', 'water', 'fire'],
    selectedA: [], selectedB: [],
    playedA: ['fire', 'water'], playedB: [], lastOutcome: null
  };
  game.phase = E.PHASES.BATTLE_B_PICK;

  const decision = AI.decide(game);
  assert.ok(decision.indices);
  assert.equal(decision.indices.length, 2);
  const matched = decision.indices.map(function (index) { return game.battle.reserveB[index]; }).sort();
  assert.deepEqual(matched, ['fire', 'water']);

  game.battle.playedA = ['fire', 'fire', 'thunder'];
  game.phase = E.PHASES.BATTLE_B_PICK;
  assert.equal(AI.decide(game).indices, null);
});

test('AI：出牌数量不会超过战备，且优先不同颜色', function () {
  const game = E.createGame({ mode: 'ai', aiPlayers: [0, 1, 2, 3], rng: E.makeRng(10) });
  const defender = game.players[1];
  defender.hp = 1;

  game.battle = {
    attackerId: 0, defenderId: 1,
    reserveA: ['fire', 'fire', 'water', 'wind'],
    reserveB: [], selectedA: [], selectedB: [],
    playedA: [], playedB: [], lastOutcome: null
  };
  game.phase = E.PHASES.BATTLE_A_PICK;

  const decision = AI.decide(game);
  assert.ok(decision.indices.length >= 2);
  assert.ok(decision.indices.length <= 4);
  const colors = decision.indices.map(function (index) { return game.battle.reserveA[index]; });
  assert.ok(new Set(colors).size >= 2, '应尽量打出不同颜色');
});

test('AI：决策不会抛异常，也不会修改状态', function () {
  const game = aiGame(11);
  for (let i = 0; i < 100 && game.phase !== E.PHASES.GAME_OVER; i += 1) {
    const before = JSON.stringify(E.serialize(game).game);
    AI.decide(game);
    const after = JSON.stringify(E.serialize(game).game);
    assert.equal(after, before, 'AI 决策不应修改游戏状态');
    apply(game, AI.decide(game));
  }
});
