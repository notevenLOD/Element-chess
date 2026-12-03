/*
 * UI 冒烟测试（无浏览器）：用最小 DOM 桩执行 ui.js 的渲染与交互。
 * 运行：node tests/ui.smoke.mjs
 * 覆盖：开始界面、存档读档、AI 思考、战斗隐私遮罩、所有阶段模板。
 */
import assert from 'node:assert/strict';

class ClassList {
  constructor() { this.set = new Set(); }
  add(...names) { names.forEach((name) => this.set.add(name)); }
  remove(...names) { names.forEach((name) => this.set.delete(name)); }
  contains(name) { return this.set.has(name); }
}

class ElementStub {
  constructor(id) {
    this.id = id;
    this.innerHTML = '';
    this.textContent = '';
    this.classList = new ClassList();
    this.attributes = {};
  }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key]; }
}

const elements = new Map();
function el(id) {
  if (!elements.has(id)) elements.set(id, new ElementStub(id));
  return elements.get(id);
}

[
  'hud-0', 'hud-1', 'hud-2', 'hud-3', 'board', 'center-console', 'toast', 'rules-modal',
  'start-screen', 'continue-btn', 'privacy-mask', 'privacy-title', 'privacy-text', 'privacy-confirm'
].forEach((id) => el(id));
el('rules-modal').classList.add('hidden');
el('privacy-mask').classList.add('hidden');

// localStorage 内存桩
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
  removeItem: (key) => { store.delete(key); }
};

globalThis.window = globalThis;
globalThis.confirm = () => true;
globalThis.document = {
  readyState: 'complete',
  getElementById: (id) => (elements.has(id) ? elements.get(id) : null),
  addEventListener: () => {}
};

await import('../src/rules.js');
await import('../src/engine.js');
await import('../src/ai.js');
await import('../src/ui.js');

const UI = globalThis.MonopolyUI;
const E = globalThis.MonopolyEngine;
const P = E.PHASES;

function consoleHtml() { return el('center-console').innerHTML; }
function hudHtml(index) { return el('hud-' + index).innerHTML; }
function visible(id) { return !el(id).classList.contains('hidden'); }

function checkRender(label, expectedText) {
  UI.render();
  assert.ok(consoleHtml().length > 0, label + '：控制台为空');
  for (const text of expectedText) {
    assert.ok(consoleHtml().includes(text), label + '：缺少文案「' + text + '」');
  }
}

// 1. 开始界面 → 进入同屏模式
UI.start();
assert.ok(visible('start-screen'), '启动时应显示开始界面');
UI.startGame('hotseat');
assert.equal(visible('start-screen'), false, '开始游戏后应隐藏开始界面');

const game = UI.getState();
assert.equal(game.mode, 'hotseat');
assert.equal(game.phase, P.ROLL);
assert.equal((el('board').innerHTML.match(/class="tile /g) || []).length, 40, '应渲染 40 格');
assert.ok(hudHtml(0).includes('玩家 1'));
assert.ok(hudHtml(3).includes('玩家 4'));
assert.ok(consoleHtml().includes('掷骰子'));
assert.ok(consoleHtml().includes('存档'), '标题栏应有存档按钮');

// 2. 掷骰 / 选择
UI.rollDice();
assert.equal(game.phase, P.SELECT);
assert.equal((consoleHtml().match(/骰子 \d/g) || []).length, game.dice.length, '骰子数量不对');
UI.toggleOption(0);
UI.toggleOption(1);
assert.ok(consoleHtml().includes('总步数'));
assert.ok(consoleHtml().includes('已选 2 / 2'));

// 3. 移动动画（真实等待，覆盖 MOVING / 落点结算路径）
const steps = E.selectedSteps(game);
UI.confirmMove();
assert.equal(game.phase, P.MOVING);
await new Promise((resolve) => setTimeout(resolve, 170 * steps + 500));
assert.notEqual(game.phase, P.MOVING, '动画结束后不应停留在 MOVING');
assert.equal(game.players[0].pos, (0 + steps) % 40);

// 4. 行动阶段模板
game.currentPlayerIdx = 0;
game.players[0].pos = 1;
game.phase = P.ACTION;
checkRender('ACTION', ['建造 Lv.1', '祈祷', '提取']);

// 4.1 混沌格行动 + 祈祷 4 选 1
game.players[0].pos = 8;
game.phase = P.ACTION;
checkRender('ACTION_CHAOS', ['抽取混沌卡', '祈祷']);
UI.pray();
assert.equal(game.phase, P.PRAY_CHOOSE);
checkRender('PRAY_CHOOSE', ['选择 1 个元素', '取消']);
UI.choosePrayElement('water');
assert.equal(game.phase, P.TURN_END);

// 5. 战斗提示
game.players[0].pos = 1;
game.players[1].pos = 1;
game.phase = P.BATTLE_PROMPT;
checkRender('BATTLE_PROMPT', ['发起战斗', '不发起战斗']);

// 6. 同屏模式下开战 → 进攻方隐私遮罩
UI.startBattle(1);
assert.equal(game.phase, P.BATTLE_A_PICK);
assert.ok(visible('privacy-mask'), '开战后应弹隐私遮罩');
assert.ok(el('privacy-title').textContent.includes('进攻方'));
assert.ok(el('privacy-title').textContent.includes('玩家 1'));

UI.closePrivacy();
assert.equal(visible('privacy-mask'), false);
checkRender('BATTLE_A_PICK', ['选择任意张元素出牌', '确认攻击']);

// 7. 进攻方确认 → 防守方隐私遮罩
UI.toggleBattleSelectA(0);
UI.confirmAttackA();
assert.equal(game.phase, P.BATTLE_B_PICK);
assert.ok(visible('privacy-mask'), '防守方选择前应再次弹遮罩');
assert.ok(el('privacy-title').textContent.includes('防守方'));
assert.ok(el('privacy-title').textContent.includes('玩家 2'));
UI.closePrivacy();
checkRender('BATTLE_B_PICK', ['完全相同的元素', '放弃防御']);

// 8. 战神之盾响应模板
game.players[1].magicCards = ['shield'];
game.phase = P.BATTLE_SHIELD_PROMPT;
checkRender('BATTLE_SHIELD_PROMPT', ['战神之盾', '保留不用']);
game.players[1].magicCards = [];

// 9. 风行传送
game.phase = P.TARGETING;
checkRender('TARGETING', ['传送准备就绪']);
assert.ok(el('board').innerHTML.includes('targeting-cursor'), '传送阶段棋盘应可点击');

// 10. 战斗结算 / 回合结束 / 游戏结束
game.battle.lastOutcome = { ended: true, message: '测试结算文案' };
game.phase = P.BATTLE_RESULT;
checkRender('BATTLE_RESULT', ['测试结算文案', '结束战斗']);

game.battle = null;
game.phase = P.TURN_END;
checkRender('TURN_END', ['结束回合']);

game.winnerId = 0;
game.phase = P.GAME_OVER;
checkRender('GAME_OVER', ['获得最终胜利', '重新开始游戏']);

// 11. 规则弹窗
UI.showRules();
assert.equal(visible('rules-modal'), true);
UI.hideRules();
assert.equal(visible('rules-modal'), false);

// 12. 存档 / 读档往返
UI.startGame('hotseat');
const saved = UI.getState();
saved.players[0].pos = 7;
UI.saveGame(true);
saved.players[0].pos = 9;
UI.loadGame();
assert.equal(UI.getState().players[0].pos, 7, '读档应恢复存档位置');
assert.ok(store.size > 0, '存档应写入 localStorage');

// 13. 人机模式：AI 回合显示思考中，且不显示人类操作按钮
UI.startGame('ai');
const aiGame = UI.getState();
assert.equal(aiGame.players[1].isAI, true);
assert.equal(aiGame.players[0].isAI, false);
assert.ok(hudHtml(1).includes('AI'), 'AI 玩家应有 AI 标签');
aiGame.currentPlayerIdx = 1;
aiGame.phase = P.ROLL;
UI.render();
assert.ok(consoleHtml().includes('正在思考'), 'AI 回合应显示思考中');
assert.equal(consoleHtml().includes('掷骰子'), false, 'AI 回合不应显示人类掷骰按钮');
UI.startGame('hotseat'); // 清掉 AI 定时器

// 14. 人机模式：AI 进攻人类时，人类仍然可以防御（actor 不是 currentPlayer）
UI.startGame('ai');
const defenseGame = UI.getState();
defenseGame.players[0].pos = 1;
defenseGame.players[1].pos = 1;
defenseGame.currentPlayerIdx = 1;
defenseGame.phase = P.BATTLE_PROMPT;
E.startBattle(defenseGame, 0);
assert.equal(defenseGame.phase, P.BATTLE_A_PICK);
defenseGame.battle.selectedA = [0];
E.confirmAttackA(defenseGame);
assert.equal(defenseGame.phase, P.BATTLE_B_PICK);
UI.render();
assert.ok(consoleHtml().includes('放弃防御'), '人类作为防守方时应看到防御按钮');
assert.ok(consoleHtml().includes('玩家 1'), '界面应显示防守方玩家 1');
UI.giveUpDefenseB();
assert.equal(defenseGame.phase, P.BATTLE_RESULT, '人类防守操作应被接受');

// 15. 人机模式：人类进攻 AI，AI 会自动防御 / 放弃
UI.startGame('ai');
const attackGame = UI.getState();
attackGame.players[0].pos = 1;
attackGame.players[1].pos = 1;
attackGame.currentPlayerIdx = 0;
attackGame.phase = P.BATTLE_PROMPT;
UI.startBattle(1);
assert.equal(attackGame.phase, P.BATTLE_A_PICK);
UI.toggleBattleSelectA(0);
UI.confirmAttackA();
assert.equal(attackGame.phase, P.BATTLE_B_PICK);
await new Promise((resolve) => setTimeout(resolve, 1500));
assert.notEqual(attackGame.phase, P.BATTLE_B_PICK, 'AI 防守方应自动完成决策');
UI.startGame('hotseat'); // 清理 AI 定时器

// 16. 满血用生命之酒：应提示而不是消耗
const fresh = UI.getState();
fresh.players[0].magicCards = ['wine'];
UI.useCard(0);
assert.equal(fresh.players[0].magicCards.length, 1, '满血不应消耗生命之酒');
assert.ok(el('toast').textContent.includes('生命值已满'), '应提示生命值已满');

console.log('UI 冒烟测试通过：开始界面 / 存档读档 / AI 思考与攻防 / 隐私遮罩 / 全阶段渲染');
