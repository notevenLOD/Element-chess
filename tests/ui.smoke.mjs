/*
 * UI 冒烟测试（无浏览器）：用最小 DOM 桩执行 ui.js 的渲染与交互。
 * 运行：node tests/ui.smoke.mjs
 * 覆盖：开始界面、单机牌桌、牌堆、抽牌、战斗拖拽接口、所有阶段模板、存档读档、AI。
 */
import assert from 'node:assert/strict';

class ClassList {
  constructor() { this.set = new Set(); }
  add(...names) { names.forEach((name) => this.set.add(name)); }
  remove(...names) { names.forEach((name) => this.set.delete(name)); }
  toggle(name, force) {
    const next = force === undefined ? !this.set.has(name) : !!force;
    if (next) this.set.add(name); else this.set.delete(name);
    return next;
  }
  contains(name) { return this.set.has(name); }
}

class ElementStub {
  constructor(id) {
    this.id = id;
    this.innerHTML = '';
    this.textContent = '';
    this.style = {};
    this.classList = new ClassList();
    this.attributes = {};
    this.children = [];
  }
  get className() { return Array.from(this.classList.set).join(' '); }
  set className(value) {
    this.classList = new ClassList();
    String(value || '').split(/\s+/).filter(Boolean).forEach((name) => this.classList.add(name));
  }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key]; }
  appendChild(child) { this.children.push(child); return child; }
  remove() {}
  animate() { return { finished: Promise.resolve() }; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
}

const elements = new Map();
function el(id) {
  if (!elements.has(id)) elements.set(id, new ElementStub(id));
  return elements.get(id);
}

[
  'app', 'board', 'control-panel', 'toast', 'rules-modal', 'start-screen',
  'continue-btn', 'top-meta', 'opponents', 'own-panel', 'own-summary', 'log-list',
  'log-count', 'card-layer', 'board-toggle'
].forEach((id) => el(id));
el('rules-modal').classList.add('hidden');

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
  removeItem: (key) => { store.delete(key); }
};

globalThis.window = globalThis;
globalThis.innerWidth = 1600;
globalThis.innerHeight = 1000;
globalThis.confirm = () => true;
globalThis.document = {
  readyState: 'complete',
  getElementById: (id) => (elements.has(id) ? elements.get(id) : null),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => new ElementStub(tag),
  addEventListener: () => {}
};

await import('../src/rules.js');
await import('../src/engine.js');
await import('../src/ai.js');
await import('../src/ui.js');

const UI = globalThis.MonopolyUI;
const E = globalThis.MonopolyEngine;
const P = E.PHASES;

function consoleHtml() { return el('control-panel').innerHTML; }
function ownHtml() { return el('own-summary').innerHTML; }
function opponentHtml() { return el('opponents').innerHTML; }
function visible(id) { return !el(id).classList.contains('hidden'); }

function checkRender(label, expectedText) {
  UI.render();
  assert.ok(consoleHtml().length > 0, label + '：控制台为空');
  for (const text of expectedText) {
    assert.ok(consoleHtml().includes(text), label + '：缺少文案「' + text + '」');
  }
}

// 1. 开始界面 → 人机对战
UI.start();
assert.ok(visible('start-screen'), '启动时应显示开始界面');
UI.startGame();
assert.equal(visible('start-screen'), false, '开始游戏后应隐藏开始界面');

const game = UI.getState();
assert.equal(game.mode, 'ai');
assert.equal(game.phase, P.ROLL);
assert.equal(game.localPlayerId, 0);
assert.equal(game.players[0].controller, 'human');
assert.equal(game.players[1].controller, 'ai');
const localTileCount = (el('board').innerHTML.match(/data-index="/g) || []).length;
assert.equal(localTileCount, 40, '局部视角应渲染完整 40 格棋盘');
assert.ok(el('board').innerHTML.includes('near-tile'), '应高亮玩家附近格子');
assert.ok(el('board').innerHTML.includes('far-tile'), '应压暗远处格子');
UI.focusBoard();
UI.zoomBoard(-0.15);
UI.fitBoard();
assert.ok(el('board').classList.contains('local-board'), '默认应为伪 3D 本地棋盘');
assert.ok(ownHtml().includes('玩家 1'), '己方详情应显示玩家 1');
assert.ok(ownHtml().includes('CHARACTER'), '己方应有占位人物卡');
assert.ok(ownHtml().includes('魔法牌堆'), '己方应显示魔法牌堆');
assert.ok(ownHtml().includes('混沌牌堆'), '己方应显示混沌牌堆');
assert.ok(ownHtml().includes('32'), '魔法牌堆初始 32 张');
assert.ok(ownHtml().includes('48'), '混沌牌堆初始 48 张');
assert.equal((opponentHtml().match(/class="opponent/g) || []).length, 3, '应显示 3 个对手');
assert.ok(opponentHtml().includes('AI') === false, '对手卡不显示完整手牌');
assert.ok(el('top-meta').innerHTML.includes('人机对战'));
assert.ok(consoleHtml().includes('掷骰子'));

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

// 4.2 炼成抽牌（魔法牌堆数量变化 + 飞牌层不报错）
game.players[0].pos = 5;
game.players[0].elements = { fire: 1, water: 1, thunder: 1, wind: 1 };
game.phase = P.ACTION;
const beforeMagicDeck = game.decks.magic.length;
UI.alchemy();
assert.equal(game.decks.magic.length, beforeMagicDeck - 1, '炼成应从魔法牌堆抽 1 张');
assert.ok(ownHtml().includes('魔法手牌'), '己方应显示魔法手牌区域');

// 5. 战斗提示
game.players[0].pos = 1;
game.players[1].pos = 1;
game.players[0].elements = { fire: 2, water: 1, thunder: 1, wind: 0 };
game.phase = P.BATTLE_PROMPT;
checkRender('BATTLE_PROMPT', ['发起战斗', '不发起战斗']);

// 6. 人机对战开战 → 无隐私遮罩，进入拖拽战斗
UI.startBattle(1);
assert.equal(game.phase, P.BATTLE_A_PICK);
checkRender('BATTLE_A_PICK', ['攻击区', '确认攻击', '你的元素手牌']);
assert.ok(consoleHtml().includes('draggable="true"'), '战备手牌应可拖拽');
assert.ok(consoleHtml().includes('drop-zone'), '应有拖拽放置区');

// 7. 拖拽 API：把 0 号手牌拖入攻击区
const fakeEvent = {
  preventDefault() {},
  currentTarget: new ElementStub('zone'),
  dataTransfer: { setData() {}, effectAllowed: '' }
};
UI.battleDragStart(fakeEvent, 'A', 0);
UI.battleDrop(fakeEvent, 'A');
assert.ok(game.battle.selectedA.includes(0), '拖拽后应选中 0 号战备');
assert.ok(!consoleHtml().includes('data-reserve-index="0"'), '选中的牌应从战备手牌消失');
checkRender('BATTLE_A_PICK_SELECTED', ['攻击区']);

// 7.1 从攻击区拖回战备区应取消选择
UI.battleDragBackStart(fakeEvent, 'A', 0);
UI.battleDropReserve(fakeEvent, 'A');
assert.ok(!game.battle.selectedA.includes(0), '拖回后应取消选择');
assert.ok(consoleHtml().includes('data-reserve-index="0"'), '拖回后应重新出现在战备手牌');

// 再次拖入，继续战斗流程
UI.battleDragStart(fakeEvent, 'A', 0);
UI.battleDrop(fakeEvent, 'A');
assert.ok(game.battle.selectedA.includes(0), '再次拖入攻击区');

UI.confirmAttackA();
assert.equal(game.phase, P.BATTLE_B_PICK);

// 8. 战神之盾响应模板（临时把玩家 2 设为人类以查看响应界面）
game.players[1].magicCards = ['shield'];
game.players[1].controller = 'human';
game.players[1].isAI = false;
game.phase = P.BATTLE_SHIELD_PROMPT;
checkRender('BATTLE_SHIELD_PROMPT', ['战神之盾', '保留不用']);
game.players[1].magicCards = [];
game.players[1].controller = 'ai';
game.players[1].isAI = true;

// 9. 风行传送
game.phase = P.TARGETING;
checkRender('TARGETING', ['传送准备就绪']);
assert.ok(el('board').innerHTML.includes('targeting-cursor'), '传送阶段本地棋盘应可点击');
UI.toggleBoardMode(true);
assert.ok(el('board').classList.contains('overview-board'), '大按钮应切换到传统总览');
assert.equal((el('board').innerHTML.match(/class="tile /g) || []).length, 40, '总览应渲染 40 格');
game.tiles[1].building = { owner: 1, level: 2 };
UI.render();
assert.ok(el('board').innerHTML.includes('Lv.2'), '全图总览应显示建筑等级');
UI.toggleBoardMode(false);
assert.ok(el('board').classList.contains('local-board'), '再次切换应回本地视野');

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
UI.startGame();
const saved = UI.getState();
saved.players[0].pos = 7;
UI.saveGame(true);
saved.players[0].pos = 9;
UI.loadGame();
assert.equal(UI.getState().players[0].pos, 7, '读档应恢复存档位置');
assert.ok(store.size > 0, '存档应写入 localStorage');

// 13. AI 回合显示思考中
UI.startGame();
const aiGame = UI.getState();
aiGame.currentPlayerIdx = 1;
aiGame.phase = P.ROLL;
UI.render();
assert.ok(consoleHtml().includes('正在思考'), 'AI 回合应显示思考中');
assert.equal(consoleHtml().includes('掷骰子'), false, 'AI 回合不应显示人类掷骰按钮');

// 14. AI 进攻人类时，人类仍然可以防御（actor 不是 currentPlayer）
UI.startGame();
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
UI.startGame(); // 清理 AI 定时器

// 15. 满血用生命之酒：应提示而不是消耗
const fresh = UI.getState();
fresh.players[0].magicCards = ['wine'];
UI.useCard(0);
assert.equal(fresh.players[0].magicCards.length, 1, '满血不应消耗生命之酒');
assert.ok(el('toast').textContent.includes('生命值已满'), '应提示生命值已满');

// 16. 初始阵营选择
UI.chooseFaction('wind');
UI.startGame();
const factionGame = UI.getState();
assert.equal(factionGame.players[0].element, 'wind', '玩家 1 应使用选择的阵营');
assert.equal(factionGame.players[1].element, 'water', '其他玩家元素不变');

console.log('UI 冒烟测试通过：单机牌桌 / 牌堆 / 抽牌 / 拖拽战斗 / 存读档 / 全阶段渲染');
