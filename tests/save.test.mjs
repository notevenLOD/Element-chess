import test from 'node:test';
import assert from 'node:assert/strict';
import { E } from './helpers.mjs';

function roundTrip(game) {
  const payload = JSON.parse(JSON.stringify(E.serialize(game)));
  const restored = E.deserialize(payload);
  assert.ok(restored, '反序列化失败');
  return { payload, restored };
}

test('存档：基本状态 / 建筑 / 卡牌 / 模式 / AI 标记完整往返', function () {
  const game = E.createGame({ mode: 'ai', rng: E.makeRng(1234) });
  E.rollDice(game);

  game.players[0].elements.fire = 9;
  game.players[0].magicCards = ['eye', 'wine'];
  game.tiles[3].building = { owner: 1, level: 3 };
  game.round = 7;
  const { payload, restored } = roundTrip(game);

  assert.equal(payload.version, E.SAVE_VERSION);
  assert.equal(typeof payload.rngState, 'number');
  assert.equal(payload.game.rng, undefined, '函数不应被写进存档');

  assert.equal(restored.phase, E.PHASES.SELECT);
  assert.deepEqual(restored.dice, game.dice);
  assert.deepEqual(restored.selectedOptions, game.selectedOptions);
  assert.equal(restored.round, 7);
  assert.equal(restored.mode, 'ai');
  assert.equal(restored.players[1].isAI, true);
  assert.equal(restored.players[1].controller, 'ai');
  assert.equal(restored.players[0].isAI, false);
  assert.equal(restored.players[0].controller, 'human');
  assert.deepEqual(restored.decks, game.decks, '两套牌堆完整保存');
  assert.equal(restored.localPlayerId, 0);
  assert.equal(restored.players[0].elements.fire, 9);
  assert.deepEqual(restored.players[0].magicCards, ['eye', 'wine']);
  assert.deepEqual(restored.tiles[3].building, { owner: 1, level: 3 });
  assert.equal(restored.logs.length, game.logs.length);

  restored.players[0].elements.fire = 1;
  assert.equal(game.players[0].elements.fire, 9, '深拷贝，不能共享引用');
});

test('存档：RNG 状态可以精确续上，读档后随机序列一致', function () {
  const game = E.createGame({ mode: 'ai', rng: E.makeRng(99) });
  E.rollDice(game);

  const { restored } = roundTrip(game);
  for (let i = 0; i < 20; i += 1) {
    assert.equal(restored.rng(), game.rng(), '第 ' + i + ' 个随机数不一致');
  }
});

test('存档：战斗中间状态可保存，战备 / 已出牌 / 结果都在', function () {
  const game = E.createGame({ rng: E.makeRng(5) });
  game.players[0].pos = 5;
  game.players[1].pos = 5;
  game.phase = E.PHASES.BATTLE_PROMPT;
  E.startBattle(game, 1);
  E.toggleBattleSelectA(game, 0);
  E.confirmAttackA(game);
  game.battle.selectedB = [0];

  const { restored } = roundTrip(game);
  assert.equal(restored.phase, E.PHASES.BATTLE_B_PICK);
  assert.deepEqual(restored.battle.reserveA, game.battle.reserveA);
  assert.deepEqual(restored.battle.reserveB, game.battle.reserveB);
  assert.deepEqual(restored.battle.playedA, game.battle.playedA);
  assert.deepEqual(restored.battle.selectedB, [0]);
});

test('存档：MOVING / TARGETING 等瞬时阶段归一为 TURN_END，避免读档卡死', function () {
  const game = E.createGame({ rng: E.makeRng(6) });

  game.phase = E.PHASES.MOVING;
  assert.equal(roundTrip(game).restored.phase, E.PHASES.TURN_END);

  game.phase = E.PHASES.TARGETING;
  game.turnContext = { hasAction: true };
  const { restored } = roundTrip(game);
  assert.equal(restored.phase, E.PHASES.TURN_END);
  assert.equal(restored.turnContext, null);
});

test('存档：损坏 / 旧版本 / 非法数据一律返回 null，不抛异常', function () {
  const game = E.createGame({ rng: E.makeRng(7) });
  const good = E.serialize(game);

  assert.equal(E.deserialize(null), null);
  assert.equal(E.deserialize({}), null);
  assert.equal(E.deserialize({ version: 999, game: good.game }), null);
  assert.equal(E.deserialize({ version: E.SAVE_VERSION }), null);

  const brokenPlayers = JSON.parse(JSON.stringify(good));
  brokenPlayers.game.players.pop();
  assert.equal(E.deserialize(brokenPlayers), null);

  const brokenTiles = JSON.parse(JSON.stringify(good));
  brokenTiles.game.tiles.pop();
  assert.equal(E.deserialize(brokenTiles), null);

  const badPhase = JSON.parse(JSON.stringify(good));
  badPhase.game.phase = 'NOT_A_PHASE';
  assert.equal(E.deserialize(badPhase), null);

  const negative = JSON.parse(JSON.stringify(good));
  negative.game.players[0].elements.fire = -3;
  assert.equal(E.deserialize(negative), null);

  const badPos = JSON.parse(JSON.stringify(good));
  badPos.game.players[0].pos = 99;
  assert.equal(E.deserialize(badPos), null);
});
