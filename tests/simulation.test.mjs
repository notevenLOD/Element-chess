import test from 'node:test';
import assert from 'node:assert/strict';
import { E, newGame, playRandom } from './helpers.mjs';

test('随机对局：12 个随机种子都能在有限步内正常结束', function () {
  for (let seed = 1; seed <= 12; seed += 1) {
    const game = newGame(seed);
    const actions = playRandom(game, 40000);

    assert.equal(game.phase, E.PHASES.GAME_OVER, '种子 ' + seed + ' 未在 40000 步内结束');
    assert.ok(actions < 40000);

    const alive = game.players.filter(function (player) { return player.alive; });
    assert.ok(alive.length <= 1, '游戏结束后最多只能有 1 名玩家存活');
    assert.equal(game.winnerId, alive.length === 1 ? alive[0].id : null);

    game.players.forEach(function (player) {
      assert.ok(player.hp >= 0 && player.hp <= player.maxHp, '生命值越界');
      assert.ok(player.pos >= 0 && player.pos < 40, '位置越界');
    });
  }
});

test('随机对局：全程不会出现未知阶段或负数资源', function () {
  const game = newGame(99);
  const valid = new Set(Object.values(E.PHASES));

  for (let i = 0; i < 500; i += 1) {
    assert.ok(valid.has(game.phase), '非法阶段：' + game.phase);
    game.players.forEach(function (player) {
      Object.keys(player.elements).forEach(function (key) {
        assert.ok(player.elements[key] >= 0, '元素出现负数');
      });
    });

    if (game.phase === E.PHASES.GAME_OVER) break;
    playRandom(game, 1);
  }
});
