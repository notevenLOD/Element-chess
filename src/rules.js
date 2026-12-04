/*
 * 四元素大富翁 · 规则常量
 * ------------------------------------------------------------------
 * 这里只放“数据”，不放流程。改数值、加卡牌、改棋盘布局都从本文件开始。
 * 以经典 <script> 方式加载，挂到 globalThis.MonopolyRules。
 */
(function (root) {
  'use strict';

  const ELEMENTS = {
    fire:    { key: 'fire',    name: '火', colorName: '红色', icon: '🔥', hex: '#ef4444' },
    water:   { key: 'water',   name: '水', colorName: '蓝色', icon: '💧', hex: '#3b82f6' },
    thunder: { key: 'thunder', name: '雷', colorName: '黄色', icon: '🌩️', hex: '#eab308' },
    wind:    { key: 'wind',    name: '风', colorName: '绿色', icon: '🌪️', hex: '#22c55e' },
    none:    { key: 'none',    name: '无', colorName: '无色', icon: '⚪', hex: '#94a3b8' }
  };

  const ELEMENT_KEYS = ['fire', 'water', 'thunder', 'wind'];

  const MAGIC_CARDS = {
    eye:    { id: 'eye',    name: '命运之眼', desc: '永久增加 1 个投掷骰子数量。', icon: '👁️' },
    wine:   { id: 'wine',   name: '生命之酒', desc: '恢复 1 点生命值（不超过上限）。', icon: '🍷' },
    boots:  { id: 'boots',  name: '风行之靴', desc: '掷骰后使用（占 1 速度），移动到任意格。', icon: '👢' },
    shield: { id: 'shield', name: '战神之盾', desc: '被发起战斗时使用，跳过战备抽取并直接结束战斗。', icon: '🛡️' }
  };

  const MAGIC_CARD_KEYS = ['eye', 'wine', 'boots', 'shield'];

  const CHAOS_CARDS = {
    weaken: {
      id: 'weaken', name: '元素衰弱', icon: '📉',
      desc: '数量最多的元素 -2。'
    },
    surge: {
      id: 'surge', name: '元素爆发', icon: '📈',
      desc: '所有元素 +1。'
    },
    march: {
      id: 'march', name: '激愤进军', icon: '⚔️',
      desc: '立刻前进至最近的敌方建筑，并结算过路费。'
    },
    homesick: {
      id: 'homesick', name: '思乡之情', icon: '🏠',
      desc: '立刻前进至最近的友方建筑，并进行一次提取。'
    },
    feast: {
      id: 'feast', name: '无上佳肴', icon: '🍷',
      desc: '获得一张生命之酒。'
    },
    spring: {
      id: 'spring', name: '温泉小憩', icon: '♨️',
      desc: '若生命值未满，恢复 1 点生命。'
    }
  };

  const CHAOS_CARD_KEYS = ['weaken', 'surge', 'march', 'homesick', 'feast', 'spring'];

  /** 棋盘总格数（环形）。 */
  const BOARD_SIZE = 40;

  /** 四角起点所在格；同时用于棋盘着色分段：0-9 火、10-19 水、20-29 雷、30-39 风。 */
  const START_POSITIONS = [0, 10, 20, 30];

  const MAGIC_TILES = [5, 15, 25, 35];
  const WASTELAND_TILES = [3, 13, 23, 33];
  const CHAOS_TILES = [8, 18, 28, 38];

  const PLAYER_CONFIGS = [
    { id: 0, name: '玩家 1', element: 'fire',    startPos: 0  },
    { id: 1, name: '玩家 2', element: 'water',   startPos: 10 },
    { id: 2, name: '玩家 3', element: 'thunder', startPos: 20 },
    { id: 3, name: '玩家 4', element: 'wind',    startPos: 30 }
  ];

  /** 数值平衡集中在这里，方便后续调整。 */
  const RULES = {
    START_HP: 4,
    START_SPEED: 2,
    DICE_COUNT: 3,
    START_ELEMENTS: 4,        // 本色元素
    START_RANDOM_ELEMENTS: 4, // 额外随机元素
    RESERVE_SIZE: 4,          // 战斗时最多抽取的战备数量
    DECK_COPIES: 8,           // 每种魔法卡 / 混沌卡的副本数
    TOLL_PER_LEVEL: 1,        // 每级建筑收几个元素（暂为 1）
    MAX_LOGS: 50
  };

  /** 返回某格所属象限的元素（未考虑荒地 / 魔法阵覆盖）。 */
  function elementForIndex(index) {
    if (index < 10) return 'fire';
    if (index < 20) return 'water';
    if (index < 30) return 'thunder';
    return 'wind';
  }

  function isMagicTile(index) { return MAGIC_TILES.indexOf(index) !== -1; }
  function isWastelandTile(index) { return WASTELAND_TILES.indexOf(index) !== -1; }
  function isChaosTile(index) { return CHAOS_TILES.indexOf(index) !== -1; }
  function isCornerTile(index) { return index % 10 === 0; }

  root.MonopolyRules = {
    ELEMENTS: ELEMENTS,
    ELEMENT_KEYS: ELEMENT_KEYS,
    MAGIC_CARDS: MAGIC_CARDS,
    MAGIC_CARD_KEYS: MAGIC_CARD_KEYS,
    CHAOS_CARDS: CHAOS_CARDS,
    CHAOS_CARD_KEYS: CHAOS_CARD_KEYS,
    BOARD_SIZE: BOARD_SIZE,
    START_POSITIONS: START_POSITIONS,
    MAGIC_TILES: MAGIC_TILES,
    WASTELAND_TILES: WASTELAND_TILES,
    CHAOS_TILES: CHAOS_TILES,
    PLAYER_CONFIGS: PLAYER_CONFIGS,
    RULES: RULES,
    elementForIndex: elementForIndex,
    isMagicTile: isMagicTile,
    isWastelandTile: isWastelandTile,
    isChaosTile: isChaosTile,
    isCornerTile: isCornerTile
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
