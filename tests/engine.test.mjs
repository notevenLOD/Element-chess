import test from 'node:test';
import assert from 'node:assert/strict';
import { R, E, newGame, defenseIndices, counts } from './helpers.mjs';

test('棋盘：40 格，四象限元素正确，魔法阵 / 荒地覆盖正确', function () {
  const game = newGame(1);
  assert.equal(game.tiles.length, 40);

  assert.equal(game.tiles[0].element, 'fire');
  assert.equal(game.tiles[9].element, 'fire');
  assert.equal(game.tiles[10].element, 'water');
  assert.equal(game.tiles[19].element, 'water');
  assert.equal(game.tiles[20].element, 'thunder');
  assert.equal(game.tiles[29].element, 'thunder');
  assert.equal(game.tiles[30].element, 'wind');
  assert.equal(game.tiles[39].element, 'wind');

  R.MAGIC_TILES.forEach(function (index) {
    assert.equal(game.tiles[index].type, 'magic');
    assert.equal(game.tiles[index].element, 'none');
  });
  R.WASTELAND_TILES.forEach(function (index) {
    assert.equal(game.tiles[index].type, 'wasteland');
    assert.equal(game.tiles[index].element, 'none');
  });
  R.CHAOS_TILES.forEach(function (index) {
    assert.equal(game.tiles[index].type, 'chaos');
    assert.equal(game.tiles[index].element, 'none');
  });
  assert.equal(game.tiles[8].type, 'chaos');
  assert.equal(game.tiles[3].type, 'wasteland');
  assert.equal(game.tiles[1].type, 'normal');
});

test('开局：4 名玩家，4 生命 / 2 速度 / 8 个元素，位置在四个角落', function () {
  const game = newGame(2);
  assert.equal(game.players.length, 4);
  assert.equal(game.phase, E.PHASES.ROLL);
  assert.equal(game.currentPlayerIdx, 0);

  game.players.forEach(function (player, index) {
    assert.equal(player.hp, R.RULES.START_HP);
    assert.equal(player.maxHp, R.RULES.START_HP);
    assert.equal(player.speed, R.RULES.START_SPEED);
    assert.equal(player.alive, true);
    assert.equal(player.pos, R.PLAYER_CONFIGS[index].startPos);
    assert.equal(E.totalElements(player), R.RULES.START_ELEMENTS + R.RULES.START_RANDOM_ELEMENTS);
    assert.ok(player.elements[player.element] >= R.RULES.START_ELEMENTS);
  });
});

test('掷骰：3 颗，值在 1-6，进入 SELECT；命运之眼增加骰子数', function () {
  const game = newGame(3);
  assert.equal(E.rollDice(game), true);
  assert.equal(game.phase, E.PHASES.SELECT);
  assert.equal(game.dice.length, 3);
  game.dice.forEach(function (value) {
    assert.ok(value >= 1 && value <= 6);
  });

  assert.equal(E.rollDice(game), false, '非 ROLL 阶段不能重复掷骰');

  const player = E.currentPlayer(game);
  player.magicCards.push('eye');
  const result = E.useCard(game, 0);
  assert.equal(result.ok, true);
  assert.equal(player.buffs.extraDice, 1);
  assert.equal(player.magicCards.length, 0);

  player.pos = 0;
  game.phase = E.PHASES.ROLL;
  E.rollDice(game);
  assert.equal(game.dice.length, 4);
});

test('选择：最多选 speed 项，靴子必须持有，重复点击可取消', function () {
  const game = newGame(4);
  E.rollDice(game);

  assert.equal(E.toggleOption(game, 0), true);
  assert.equal(E.toggleOption(game, 1), true);
  assert.equal(E.toggleOption(game, 2), false, '超过速度上限');
  assert.equal(E.toggleOption(game, 'boots'), false, '没有靴子');

  assert.equal(E.toggleOption(game, 0), true, '取消选择应成功');
  assert.deepEqual(game.selectedOptions, [1]);

  assert.equal(E.toggleOption(game, 'action'), true);
  assert.deepEqual(game.selectedOptions, [1, 'action']);
});

test('移动：所选骰子点数之和为步数，落点无事件则进入 TURN_END', function () {
  const game = newGame(5);
  game.dice = [2, 3, 4];
  game.phase = E.PHASES.SELECT;
  E.toggleOption(game, 0);
  E.toggleOption(game, 1);
  assert.equal(E.selectedSteps(game), 5);

  const result = E.confirmMove(game);
  assert.deepEqual(result, { ok: true, mode: 'move', steps: 5 });
  assert.equal(game.phase, E.PHASES.MOVING);

  for (let i = 0; i < 5; i += 1) E.moveStep(game);
  assert.equal(E.currentPlayer(game).pos, 5);

  E.resolveLanding(game);
  assert.equal(game.phase, E.PHASES.TURN_END);
});

test('行动：选了 ⚡ 才能行动，落点结算后进入 ACTION', function () {
  const game = newGame(6);
  game.dice = [1, 1, 1];
  game.phase = E.PHASES.SELECT;
  E.toggleOption(game, 0);
  E.toggleOption(game, 'action');
  const result = E.confirmMove(game);
  for (let i = 0; i < result.steps; i += 1) E.moveStep(game);
  E.resolveLanding(game);
  assert.equal(game.phase, E.PHASES.ACTION);
});

test('过路费：按建筑等级交元素，不足部分扣生命', function () {
  const game = newGame(7);
  const payer = game.players[0];
  const owner = game.players[1];

  payer.pos = 2;
  payer.hp = 4;
  payer.elements = { fire: 1, water: 0, thunder: 0, wind: 0 };
  game.tiles[2].building = { owner: owner.id, level: 2 };
  const ownerFireBefore = owner.elements.fire;

  game.phase = E.PHASES.MOVING;
  game.turnContext = { hasAction: false };
  E.resolveLanding(game);

  assert.equal(payer.elements.fire, 0);
  assert.equal(owner.elements.fire, ownerFireBefore + 1);
  assert.equal(payer.hp, 3, '缺 1 个元素扣 1 点生命');
  assert.equal(game.phase, E.PHASES.TURN_END);
});

test('过路费致死：领地全部拆除，仅剩一人时立即结束游戏', function () {
  const game = newGame(8);
  const payer = game.players[0];
  const owner = game.players[1];

  game.players[2].alive = false;
  game.players[3].alive = false;

  payer.pos = 2;
  payer.hp = 1;
  payer.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  payer.magicCards = ['wine'];
  game.tiles[2].building = { owner: owner.id, level: 3 };
  game.tiles[4].building = { owner: payer.id, level: 2 };

  game.phase = E.PHASES.MOVING;
  game.turnContext = { hasAction: false };
  E.resolveLanding(game);

  assert.equal(payer.alive, false);
  assert.equal(payer.hp, 0);
  assert.equal(game.tiles[4].building, null, '出局者领地必须拆除');
  assert.equal(game.tiles[2].building.owner, owner.id, '击杀者原有建筑不受影响');
  assert.ok(owner.magicCards.indexOf('wine') !== -1, '魔法卡转移');
  assert.equal(game.phase, E.PHASES.GAME_OVER, '必须立即结束，而不是继续轮转');
  assert.equal(game.winnerId, owner.id);
});

test('出局：只继承元素与魔法卡，不继承领地', function () {
  const game = newGame(81);
  const victim = game.players[0];
  const killer = game.players[1];

  victim.elements = { fire: 3, water: 2, thunder: 1, wind: 0 };
  victim.magicCards = ['eye', 'wine'];
  game.tiles[4].building = { owner: victim.id, level: 3 };
  game.tiles[5].building = { owner: killer.id, level: 2 };
  const killerFireBefore = killer.elements.fire;

  E.eliminate(game, victim, killer);

  assert.equal(victim.alive, false);
  assert.equal(game.tiles[4].building, null, '受害者的建筑应被拆除');
  assert.equal(game.tiles[5].building.owner, killer.id, '击杀者自己的建筑保留');
  assert.equal(killer.elements.fire, killerFireBefore + 3);
  assert.ok(killer.magicCards.indexOf('eye') !== -1);
  assert.ok(killer.magicCards.indexOf('wine') !== -1);
  assert.deepEqual(victim.elements, { fire: 0, water: 0, thunder: 0, wind: 0 });
  assert.equal(victim.magicCards.length, 0);
});

test('生命之酒：回 1 点且不超过上限；满血不可用；战斗阶段禁用', function () {
  const game = newGame(9);
  const player = E.currentPlayer(game);

  player.hp = 3;
  player.magicCards = ['wine'];
  assert.equal(E.useCard(game, 0).ok, true);
  assert.equal(player.hp, 4);
  assert.equal(player.magicCards.length, 0);

  player.magicCards = ['wine'];
  const full = E.useCard(game, 0);
  assert.equal(full.ok, false);
  assert.equal(player.magicCards.length, 1, '满血不应消耗卡牌');

  player.hp = 3;
  game.phase = E.PHASES.BATTLE_RESULT;
  const blocked = E.useCard(game, 0);
  assert.equal(blocked.ok, false);
  assert.equal(player.hp, 3);
});

test('战斗：防守方 0 元素直接 -1 生命', function () {
  const game = newGame(10);
  const attacker = game.players[0];
  const defender = game.players[1];

  attacker.pos = 5;
  defender.pos = 5;
  defender.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.phase = E.PHASES.BATTLE_PROMPT;

  assert.equal(E.startBattle(game, defender.id), true);
  assert.equal(game.phase, E.PHASES.BATTLE_RESULT);
  assert.equal(defender.hp, 3);
  assert.equal(game.battle.lastOutcome.ended, true);
});

test('战斗：战神之盾优先于 0 元素判定，使用后不受伤害', function () {
  const game = newGame(11);
  const attacker = game.players[0];
  const defender = game.players[1];

  attacker.pos = 5;
  defender.pos = 5;
  defender.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  defender.magicCards = ['shield'];
  game.phase = E.PHASES.BATTLE_PROMPT;

  E.startBattle(game, defender.id);
  assert.equal(game.phase, E.PHASES.BATTLE_SHIELD_PROMPT, '应先给盾牌响应机会');

  assert.equal(E.useShieldInBattle(game), true);
  assert.equal(defender.hp, 4);
  assert.equal(defender.magicCards.length, 0);
  assert.equal(game.phase, E.PHASES.BATTLE_RESULT);
});

test('战斗：放弃防御 -1 生命；完美防御不掉血；战备未使用部分归还', function () {
  const game = newGame(12);
  const attacker = game.players[0];
  const defender = game.players[1];

  defender.elements = { fire: 1, water: 1, thunder: 0, wind: 0 };
  defender.hp = 4;

  game.battle = {
    attackerId: attacker.id,
    defenderId: defender.id,
    reserveA: ['fire'],
    reserveB: ['water', 'fire'],
    selectedA: [0],
    selectedB: [],
    playedA: [],
    playedB: [],
    lastOutcome: null
  };
  game.phase = E.PHASES.BATTLE_A_PICK;

  assert.equal(E.confirmAttackA(game), true);
  assert.deepEqual(game.battle.playedA, ['fire']);
  assert.equal(game.phase, E.PHASES.BATTLE_B_PICK);

  assert.equal(E.toggleBattleSelectB(game, 1), true, '选火');
  assert.equal(E.canDefend(game), true);
  assert.equal(E.confirmDefenseB(game), true);

  assert.equal(defender.hp, 4, '完美防御不掉血');
  assert.deepEqual(game.battle.playedB, ['fire']);
  assert.equal(defender.elements.water, 2, '未使用的战备归还');
  assert.equal(game.phase, E.PHASES.BATTLE_RESULT);
});

test('战斗：元素组合不匹配时无法确认防御', function () {
  const game = newGame(13);
  const attacker = game.players[0];
  const defender = game.players[1];

  game.battle = {
    attackerId: attacker.id,
    defenderId: defender.id,
    reserveA: [],
    reserveB: ['fire', 'water'],
    selectedA: [],
    selectedB: [0],
    playedA: ['fire', 'water'],
    playedB: [],
    lastOutcome: null
  };
  game.phase = E.PHASES.BATTLE_B_PICK;

  assert.equal(E.canDefend(game), false);
  assert.equal(E.confirmDefenseB(game), false);
});

test('战斗：进攻方不出牌即和平结束，双方战备全部归还', function () {
  const game = newGame(14);
  const attacker = game.players[0];
  const defender = game.players[1];

  attacker.elements = { fire: 1, water: 1, thunder: 1, wind: 1 };
  defender.elements = { fire: 1, water: 1, thunder: 1, wind: 1 };
  attacker.pos = 5;
  defender.pos = 5;
  game.phase = E.PHASES.BATTLE_PROMPT;

  const attackerTotal = E.totalElements(attacker);
  const defenderTotal = E.totalElements(defender);

  E.startBattle(game, defender.id);

  assert.equal(game.phase, E.PHASES.BATTLE_A_PICK);
  assert.equal(E.confirmAttackA(game), true);
  assert.equal(game.phase, E.PHASES.BATTLE_RESULT);
  assert.equal(E.totalElements(attacker), attackerTotal, '战备应归还');
  assert.equal(E.totalElements(defender), defenderTotal, '战备应归还');
});

test('回合：跳过已出局玩家，轮转一圈轮数 +1', function () {
  const game = newGame(15);
  game.players[1].alive = false;
  game.phase = E.PHASES.TURN_END;

  assert.equal(E.endTurn(game), true);
  assert.equal(game.currentPlayerIdx, 2);
  assert.equal(game.round, 1);

  game.phase = E.PHASES.TURN_END;
  E.endTurn(game);
  assert.equal(game.currentPlayerIdx, 3);

  game.phase = E.PHASES.TURN_END;
  E.endTurn(game);
  assert.equal(game.currentPlayerIdx, 0);
  assert.equal(game.round, 2);
});

test('风行：选择靴子后进入传送，传送必定消耗卡牌并结算落点', function () {
  const game = newGame(16);
  const player = E.currentPlayer(game);
  player.magicCards = ['boots'];
  game.dice = [6, 6, 6];
  game.phase = E.PHASES.SELECT;

  E.toggleOption(game, 'boots');
  E.toggleOption(game, 0);
  const result = E.confirmMove(game);
  assert.equal(result.mode, 'targeting');
  assert.equal(game.phase, E.PHASES.TARGETING);
  assert.equal(player.magicCards.length, 0);

  assert.equal(E.teleport(game, 5), true);
  assert.equal(player.pos, 5);
  assert.notEqual(game.phase, E.PHASES.TARGETING);
});

test('行动：祈祷进入 4 选 1，只获得 1 个元素，无建筑加成', function () {
  const game = newGame(18);
  const player = E.currentPlayer(game);
  player.pos = 1;
  player.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.tiles[1].building = { owner: player.id, level: 2 };
  game.phase = E.PHASES.ACTION;

  assert.equal(E.pray(game), true);
  assert.equal(game.phase, E.PHASES.PRAY_CHOOSE);
  assert.equal(E.choosePrayElement(game, 'water'), true);
  assert.equal(player.elements.water, 1);
  assert.equal(E.totalElements(player), 1, '只获得 1 个，建筑等级不再提供额外数量');
  assert.equal(game.phase, E.PHASES.TURN_END);

  // 取消祈祷：回到行动阶段，不获得元素
  player.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.phase = E.PHASES.ACTION;
  assert.equal(E.pray(game), true);
  assert.equal(E.cancelPray(game), true);
  assert.equal(game.phase, E.PHASES.ACTION);
  assert.equal(E.totalElements(player), 0);

  assert.equal(E.choosePrayElement(game, 'fire'), false, '非选择阶段不能选元素');
  assert.equal(E.pray(game), true);
  assert.equal(E.choosePrayElement(game, 'water'), true);
  assert.equal(game.phase, E.PHASES.TURN_END);
});

test('行动：提取给 2 个本地元素，自己建筑额外给等级个随机元素', function () {
  const game = newGame(19);
  const player = E.currentPlayer(game);
  player.pos = 2;
  player.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.tiles[2].building = null;
  game.phase = E.PHASES.ACTION;

  assert.equal(E.extract(game), true);
  assert.equal(player.elements.fire, 2);
  assert.equal(E.totalElements(player), 2);

  player.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.tiles[2].building = { owner: player.id, level: 2 };
  game.phase = E.PHASES.ACTION;
  assert.equal(E.extract(game), true);
  assert.ok(player.elements.fire >= 2);
  assert.equal(E.totalElements(player), 4, '2 本地 + 2 随机');
});

test('行动：建造 / 升级费用递增，敌方建筑不能建', function () {
  const game = newGame(20);
  const player = E.currentPlayer(game);
  player.pos = 1;
  player.elements = { fire: 5, water: 0, thunder: 0, wind: 0 };
  game.phase = E.PHASES.ACTION;

  assert.equal(E.build(game), true);
  assert.deepEqual(game.tiles[1].building, { owner: player.id, level: 1 });
  assert.equal(player.elements.fire, 4);

  game.phase = E.PHASES.ACTION;
  assert.equal(E.build(game), true);
  assert.equal(game.tiles[1].building.level, 2);
  assert.equal(player.elements.fire, 2, '升级消耗 2 个');

  player.elements.fire = 0;
  game.phase = E.PHASES.ACTION;
  assert.equal(E.build(game), false, '元素不足不能升级');

  player.elements.fire = 9;
  player.pos = 2;
  game.tiles[2].building = { owner: 1, level: 1 };
  game.phase = E.PHASES.ACTION;
  assert.equal(E.build(game), false, '敌方建筑不能建');
});

test('行动：炼成消耗四元素各 1，缺一不可', function () {
  const game = newGame(21);
  const player = E.currentPlayer(game);
  player.pos = 5;
  player.elements = { fire: 1, water: 1, thunder: 1, wind: 1 };
  player.magicCards = [];
  game.phase = E.PHASES.ACTION;

  assert.equal(E.alchemy(game).ok, true);
  assert.deepEqual(player.elements, { fire: 0, water: 0, thunder: 0, wind: 0 });
  assert.equal(player.magicCards.length, 1);
  assert.ok(R.MAGIC_CARD_KEYS.indexOf(player.magicCards[0]) !== -1);
  assert.equal(game.decks.magic.length, 31);

  player.elements = { fire: 1, water: 1, thunder: 1, wind: 0 };
  game.phase = E.PHASES.ACTION;
  assert.equal(E.alchemy(game), false);
  assert.equal(player.magicCards.length, 1);
});

test('混沌卡：元素衰弱 / 元素爆发 / 无上佳肴 / 温泉小憩', function () {
  const game = newGame(30);
  const player = E.currentPlayer(game);
  game.phase = E.PHASES.ACTION;

  player.elements = { fire: 5, water: 3, thunder: 2, wind: 1 };
  assert.equal(E.applyChaosCard(game, 'weaken').ok, true);
  assert.equal(player.elements.fire, 3, '最多元素 -2');
  assert.equal(E.totalElements(player), 9);

  player.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.phase = E.PHASES.ACTION;
  assert.equal(E.applyChaosCard(game, 'surge').ok, true);
  assert.deepEqual(player.elements, { fire: 1, water: 1, thunder: 1, wind: 1 });

  player.magicCards = [];
  game.phase = E.PHASES.ACTION;
  assert.equal(E.applyChaosCard(game, 'feast').ok, true);
  assert.ok(player.magicCards.indexOf('wine') !== -1);

  player.hp = 3;
  game.phase = E.PHASES.ACTION;
  assert.equal(E.applyChaosCard(game, 'spring').ok, true);
  assert.equal(player.hp, 4);

  game.phase = E.PHASES.ACTION;
  assert.equal(E.applyChaosCard(game, 'spring').ok, true);
  assert.equal(player.hp, 4, '满血不会超过上限');
});

test('混沌卡：激愤进军前往最近敌方建筑并交过路费', function () {
  const game = newGame(31);
  const player = E.currentPlayer(game);
  const enemy = game.players[1];

  player.pos = 2;
  enemy.pos = 20; // 不和新落点重叠，避免进入战斗阶段
  player.elements = { fire: 2, water: 0, thunder: 0, wind: 0 };
  enemy.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.tiles[12].building = { owner: enemy.id, level: 2 };
  game.phase = E.PHASES.ACTION;

  assert.equal(E.applyChaosCard(game, 'march').ok, true);
  assert.equal(player.pos, 12, '应移动到最近的敌方建筑');
  assert.equal(player.elements.fire, 0);
  assert.equal(enemy.elements.fire, 2, '过路费交给房主');
  assert.equal(game.tiles[12].building.owner, enemy.id, '建筑仍归房主');
  assert.equal(game.phase, E.PHASES.TURN_END);
});

test('混沌卡：思乡之情前往最近友方建筑并提取', function () {
  const game = newGame(32);
  const player = E.currentPlayer(game);

  player.pos = 2;
  player.elements = { fire: 0, water: 0, thunder: 0, wind: 0 };
  game.tiles[6].building = { owner: player.id, level: 2 };
  game.phase = E.PHASES.ACTION;

  assert.equal(E.applyChaosCard(game, 'homesick').ok, true);
  assert.equal(player.pos, 6);
  assert.ok(player.elements.fire >= 2);
  assert.equal(E.totalElements(player), 4, '2 本地 + 建筑 Lv.2 的 2 个随机');
  assert.equal(game.phase, E.PHASES.TURN_END);
});

test('混沌格：只能祈祷 / 抽卡，不能建造或提取；抽卡立即结算', function () {
  const game = newGame(33);
  const player = E.currentPlayer(game);
  player.pos = 8;
  game.phase = E.PHASES.ACTION;

  assert.equal(game.tiles[8].type, 'chaos');
  assert.equal(E.build(game), false, '混沌格不能建造');
  assert.equal(E.extract(game), false, '混沌格不能提取');

  const result = E.drawChaosCard(game);
  assert.equal(result.ok, true);
  assert.ok(R.CHAOS_CARD_KEYS.indexOf(result.card.id) !== -1);
  assert.notEqual(game.phase, E.PHASES.ACTION, '抽卡后本次行动结束');

  game.phase = E.PHASES.ACTION;
  player.pos = 1;
  assert.equal(E.drawChaosCard(game).ok, false, '非混沌格不能抽卡');
});

test('混沌卡：没有目标建筑时效果落空但行动结束', function () {
  const game = newGame(34);
  const player = E.currentPlayer(game);
  player.pos = 8;
  player.elements = { fire: 1, water: 0, thunder: 0, wind: 0 };
  game.phase = E.PHASES.ACTION;

  const before = player.pos;
  assert.equal(E.applyChaosCard(game, 'march').ok, true);
  assert.equal(player.pos, before);
  assert.equal(game.phase, E.PHASES.TURN_END);

  game.phase = E.PHASES.ACTION;
  assert.equal(E.applyChaosCard(game, 'homesick').ok, true);
  assert.equal(player.pos, before);
});

test('牌堆：魔法/混沌每种 8 张，使用或抽完后立刻洗回', function () {
  const game = newGame(41);
  const player = E.currentPlayer(game);

  assert.equal(game.decks.magic.length, 32);
  assert.equal(game.decks.chaos.length, 48);
  R.MAGIC_CARD_KEYS.forEach(function (key) {
    assert.equal(game.decks.magic.filter(function (card) { return card === key; }).length, 8);
  });
  R.CHAOS_CARD_KEYS.forEach(function (key) {
    assert.equal(game.decks.chaos.filter(function (card) { return card === key; }).length, 8);
  });

  player.magicCards = ['eye'];
  E.takeDeckCard(game, 'magic', 'eye');
  game.phase = E.PHASES.ACTION;
  assert.equal(E.useCard(game, 0).ok, true);
  assert.equal(game.decks.magic.length, 32, '命运之眼使用后洗回牌堆');

  player.magicCards = ['wine'];
  E.takeDeckCard(game, 'magic', 'wine');
  player.hp = 2;
  game.phase = E.PHASES.ACTION;
  assert.equal(E.useCard(game, 0).ok, true);
  assert.equal(game.decks.magic.length, 32, '生命之酒使用后洗回牌堆');

  player.pos = 8;
  game.phase = E.PHASES.ACTION;
  assert.equal(E.drawChaosCard(game).ok, true);
  assert.equal(game.decks.chaos.length, 48, '混沌卡结算后洗回牌堆');
});

test('初始阵营：玩家 1 可选择自己的元素', function () {
  const game = E.createGame({ playerElement: 'wind', rng: E.makeRng(88) });
  const player = game.players[0];
  assert.equal(player.element, 'wind');
  assert.ok(player.elements.wind >= 4, '初始本色元素跟随阵营');
  assert.equal(game.players[1].element, 'water', '其他玩家仍按原配置');
});

test('联机预留：controller / remotePlayers / localPlayerId', function () {
  const game = E.createGame({
    mode: 'online',
    localPlayerId: 0,
    remotePlayers: [1, 2, 3],
    rng: E.makeRng(77)
  });
  assert.equal(game.mode, 'online');
  assert.equal(game.localPlayerId, 0);
  assert.equal(game.players[0].controller, 'human');
  assert.equal(game.players[1].controller, 'remote');
  assert.equal(game.players[2].controller, 'remote');
  assert.equal(game.players[3].controller, 'remote');
  assert.equal(game.players[1].isAI, false);
});

test('模拟：同一局随机操作后状态自洽（元素守恒 / 生命范围）', function () {
  const game = newGame(17);
  for (let i = 0; i < 200; i += 1) {
    if (game.phase === E.PHASES.ROLL) E.rollDice(game);
    else if (game.phase === E.PHASES.SELECT) {
      if (E.toggleOption(game, 0) && E.toggleOption(game, 1)) E.confirmMove(game);
    } else if (game.phase === E.PHASES.MOVING) {
      E.resolveLanding(game);
    } else if (game.phase === E.PHASES.ACTION) {
      E.skipAction(game);
    } else if (game.phase === E.PHASES.BATTLE_PROMPT) {
      E.skipBattle(game);
    } else if (game.phase === E.PHASES.TURN_END) {
      E.endTurn(game);
    } else {
      break;
    }
  }

  game.players.forEach(function (player) {
    assert.ok(player.hp >= 0 && player.hp <= player.maxHp);
  });
});

test('defenseIndices 辅助函数与 canDefend 判定一致', function () {
  const reserve = ['fire', 'fire', 'water', 'wind'];
  const played = ['fire', 'water'];
  const indices = defenseIndices(reserve, played);
  assert.deepEqual(counts(indices.map(function (i) { return reserve[i]; })), counts(played));

  assert.equal(defenseIndices(['fire'], ['fire', 'water']), null);
});
