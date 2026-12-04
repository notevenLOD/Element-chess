/*
 * 四元素大富翁 · 游戏引擎（纯逻辑，不碰 DOM）
 * ------------------------------------------------------------------
 * 设计约定：
 *   1. 所有状态都在一个普通对象 game 里，可序列化（rng 函数除外）。
 *   2. 每个动作先校验阶段，校验失败返回 false / {ok:false}，绝不抛异常。
 *   3. 引擎只负责“发生了什么”，动画和提示由 ui.js 负责。
 *   4. 随机数统一走 game.rng()，测试时可以注入种子。
 */
(function (root) {
  'use strict';

  const R = root.MonopolyRules;
  if (!R) throw new Error('MonopolyRules 未加载：请先引入 src/rules.js');

  const PHASES = Object.freeze({
    ROLL: 'ROLL',
    SELECT: 'SELECT',
    TARGETING: 'TARGETING',
    MOVING: 'MOVING',
    ACTION: 'ACTION',
    PRAY_CHOOSE: 'PRAY_CHOOSE',
    BATTLE_PROMPT: 'BATTLE_PROMPT',
    BATTLE_SHIELD_PROMPT: 'BATTLE_SHIELD_PROMPT',
    BATTLE_A_PICK: 'BATTLE_A_PICK',
    BATTLE_B_PICK: 'BATTLE_B_PICK',
    BATTLE_RESULT: 'BATTLE_RESULT',
    TURN_END: 'TURN_END',
    GAME_OVER: 'GAME_OVER'
  });

  const CARD_PHASES = [PHASES.ROLL, PHASES.SELECT, PHASES.ACTION, PHASES.TURN_END];

  const SAVE_VERSION = 3;

  // ---------------------------------------------------------------- 随机数

  /**
   * 可保存状态的 32 位随机数（mulberry32）。
   * getState / setState 让存档可以精确续上后续随机序列。
   */
  function makeRng(seed) {
    let state = (seed === undefined || seed === null) ? 0x9e3779b9 : (seed >>> 0);

    function rng() {
      state = (state + 0x6D2B79F5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), 1 | value);
      value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    }

    rng.getState = function () { return state >>> 0; };
    rng.setState = function (next) { state = next >>> 0; };
    return rng;
  }

  // ---------------------------------------------------------------- 基础工具

  function emptyElements() {
    return { fire: 0, water: 0, thunder: 0, wind: 0 };
  }

  function totalElements(player) {
    return R.ELEMENT_KEYS.reduce(function (sum, key) { return sum + player.elements[key]; }, 0);
  }

  function currentPlayer(game) {
    return game.players[game.currentPlayerIdx];
  }

  function alivePlayers(game) {
    return game.players.filter(function (p) { return p.alive; });
  }

  function pickRandom(game, list) {
    return list[Math.floor(game.rng() * list.length)];
  }

  function addLog(game, text, actorName) {
    // actorName 省略 -> 当前玩家；传空字符串 -> 系统日志（无前缀）
    const name = actorName === undefined
      ? (currentPlayer(game) ? currentPlayer(game).name : '')
      : actorName;
    const line = name ? '[' + name + '] ' + text : text;
    game.logs.unshift(line);
    while (game.logs.length > R.RULES.MAX_LOGS) game.logs.pop();
  }

  function buildTiles() {
    return Array.from({ length: R.BOARD_SIZE }, function (_, index) {
      let type = 'normal';
      let element = R.elementForIndex(index);

      if (R.isMagicTile(index)) { type = 'magic'; element = 'none'; }
      else if (R.isChaosTile(index)) { type = 'chaos'; element = 'none'; }
      else if (R.isWastelandTile(index)) { type = 'wasteland'; element = 'none'; }

      return { index: index, type: type, element: element, building: null };
    });
  }

  // ---------------------------------------------------------------- 初始化

  function shuffleInPlace(game, list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(game.rng() * (i + 1));
      const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    return list;
  }

  function createDeck(game, keys) {
    const deck = [];
    keys.forEach(function (key) {
      for (let i = 0; i < R.RULES.DECK_COPIES; i += 1) deck.push(key);
    });
    return shuffleInPlace(game, deck);
  }

  function drawDeckCard(game, kind) {
    const deck = game.decks && game.decks[kind];
    if (!deck || deck.length === 0) return null;
    return deck.pop();
  }

  function returnDeckCard(game, kind, cardId) {
    const deck = game.decks && game.decks[kind];
    if (!deck) return false;
    deck.push(cardId);
    shuffleInPlace(game, deck);
    return true;
  }

  /** 从牌堆中取出一张指定卡（用于“无上佳肴”这种指定牌）。 */
  function takeDeckCard(game, kind, cardId) {
    const deck = game.decks && game.decks[kind];
    if (!deck) return false;
    const index = deck.indexOf(cardId);
    if (index === -1) return false;
    deck.splice(index, 1);
    return true;
  }

  /**
   * @param {{rng?: () => number, mode?: 'ai'|'online', aiPlayers?: number[], remotePlayers?: number[], localPlayerId?: number, playerElement?: string}} [options]
   */
  function createGame(options) {
    const opts = options || {};
    const rng = opts.rng || makeRng((Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0);
    const mode = opts.mode === 'online' ? 'online' : 'ai';
    const aiPlayers = Array.isArray(opts.aiPlayers)
      ? opts.aiPlayers.slice()
      : (mode === 'ai' ? [1, 2, 3] : []);
    const remotePlayers = Array.isArray(opts.remotePlayers) ? opts.remotePlayers.slice() : [];
    const localPlayerId = Number.isInteger(opts.localPlayerId) ? opts.localPlayerId : 0;
    const chosenElement = R.ELEMENT_KEYS.indexOf(opts.playerElement) !== -1 ? opts.playerElement : 'fire';

    const players = R.PLAYER_CONFIGS.map(function (cfg) {
      const element = cfg.id === 0 ? chosenElement : cfg.element;
      const elements = emptyElements();
      elements[element] += R.RULES.START_ELEMENTS;
      for (let i = 0; i < R.RULES.START_RANDOM_ELEMENTS; i += 1) {
        elements[pickRandom({ rng: rng }, R.ELEMENT_KEYS)] += 1;
      }
      const isAI = aiPlayers.indexOf(cfg.id) !== -1;
      const isRemote = !isAI && remotePlayers.indexOf(cfg.id) !== -1;
      return {
        id: cfg.id,
        name: cfg.name,
        element: element,
        startPos: cfg.startPos,
        pos: cfg.startPos,
        hp: R.RULES.START_HP,
        maxHp: R.RULES.START_HP,
        speed: R.RULES.START_SPEED,
        alive: true,
        isAI: isAI,
        controller: isAI ? 'ai' : (isRemote ? 'remote' : 'human'),
        elements: elements,
        magicCards: [],
        buffs: { extraDice: 0 }
      };
    });

    const game = {
      players: players,
      tiles: buildTiles(),
      currentPlayerIdx: 0,
      localPlayerId: localPlayerId,
      phase: PHASES.ROLL,
      dice: [],
      selectedOptions: [],
      turnContext: null,
      battle: null,
      logs: [],
      round: 1,
      winnerId: null,
      mode: mode,
      rng: rng,
      decks: null
    };

    game.decks = {
      magic: createDeck(game, R.MAGIC_CARD_KEYS),
      chaos: createDeck(game, R.CHAOS_CARD_KEYS)
    };

    addLog(game, '游戏开始！你是玩家 1，三位电脑对手已就位。', '');
    return game;
  }

  // ---------------------------------------------------------------- 存档

  function isKnownPhase(value) {
    return Object.keys(PHASES).some(function (key) { return PHASES[key] === value; });
  }

  /** 序列化为可 JSON 化、可 localStorage 保存的结构。 */
  function serialize(game) {
    const plain = JSON.parse(JSON.stringify(game));
    const rngState = game.rng && typeof game.rng.getState === 'function' ? game.rng.getState() : null;
    delete plain.rng;

    return {
      version: SAVE_VERSION,
      savedAt: new Date().toISOString(),
      mode: game.mode === 'online' ? 'online' : 'ai',
      rngState: rngState,
      game: plain
    };
  }

  /**
   * 反序列化并做基本合法性校验；失败返回 null，绝不抛异常。
   * 移动动画中的瞬时状态会被归一到 TURN_END，避免读档后卡住。
   */
  function deserialize(payload) {
    if (!payload || typeof payload !== 'object') return null;
    if (payload.version !== SAVE_VERSION) return null;

    const data = payload.game;
    if (!data || typeof data !== 'object') return null;
    if (!Array.isArray(data.players) || data.players.length !== R.PLAYER_CONFIGS.length) return null;
    if (!Array.isArray(data.tiles) || data.tiles.length !== R.BOARD_SIZE) return null;
    if (!Number.isInteger(data.currentPlayerIdx) ||
        data.currentPlayerIdx < 0 || data.currentPlayerIdx >= data.players.length) return null;
    if (!isKnownPhase(data.phase)) return null;

    const playersValid = data.players.every(function (player, index) {
      if (!player || player.id !== index || typeof player.name !== 'string') return false;
      if (!Number.isInteger(player.pos) || player.pos < 0 || player.pos >= R.BOARD_SIZE) return false;
      if (!Number.isFinite(player.hp) || !Number.isFinite(player.maxHp)) return false;
      if (player.hp < 0 || player.maxHp <= 0) return false;
      if (!player.elements || typeof player.elements !== 'object') return false;
      if (!R.ELEMENT_KEYS.every(function (key) {
        return Number.isFinite(player.elements[key]) && player.elements[key] >= 0;
      })) return false;
      if (!Array.isArray(player.magicCards)) return false;
      if (!player.buffs || !Number.isFinite(player.buffs.extraDice || 0)) return false;
      return true;
    });
    if (!playersValid) return null;

    const tilesValid = data.tiles.every(function (tile) {
      return tile && Number.isInteger(tile.index) &&
        tile.index >= 0 && tile.index < R.BOARD_SIZE &&
        typeof tile.type === 'string';
    });
    if (!tilesValid) return null;
    if (!Array.isArray(data.logs)) return null;
    if (!Array.isArray(data.dice) || !Array.isArray(data.selectedOptions)) return null;

    const game = JSON.parse(JSON.stringify(data));
    game.rng = makeRng(payload.rngState != null ? payload.rngState : (Date.now() >>> 0));
    game.mode = (payload.mode === 'online' || game.mode === 'online') ? 'online' : 'ai';
    game.localPlayerId = Number.isInteger(game.localPlayerId) && game.localPlayerId >= 0 && game.localPlayerId < game.players.length
      ? game.localPlayerId
      : 0;
    game.round = Number.isInteger(game.round) && game.round > 0 ? game.round : 1;
    game.winnerId = Number.isInteger(game.winnerId) ? game.winnerId : null;
    game.turnContext = game.turnContext || null;
    game.battle = game.battle || null;

    game.players.forEach(function (player) {
      player.isAI = player.controller === 'ai' || player.isAI === true;
      player.controller = player.isAI ? 'ai' : (player.controller === 'remote' ? 'remote' : 'human');
    });

    if (!game.decks || !Array.isArray(game.decks.magic) || !Array.isArray(game.decks.chaos)) {
      return null;
    }

    if (game.phase === PHASES.MOVING || game.phase === PHASES.TARGETING) {
      game.phase = PHASES.TURN_END;
      game.turnContext = null;
    }
    if (game.phase.indexOf('BATTLE') === 0) {
      const battle = game.battle;
      const validBattle = battle &&
        Number.isInteger(battle.attackerId) && battle.attackerId >= 0 && battle.attackerId < game.players.length &&
        Number.isInteger(battle.defenderId) && battle.defenderId >= 0 && battle.defenderId < game.players.length &&
        Array.isArray(battle.reserveA) && Array.isArray(battle.reserveB) &&
        Array.isArray(battle.selectedA) && Array.isArray(battle.selectedB) &&
        Array.isArray(battle.playedA) && Array.isArray(battle.playedB);
      if (!validBattle) {
        game.battle = null;
        game.phase = PHASES.TURN_END;
      } else if (game.phase === PHASES.BATTLE_RESULT) {
        if (!battle.lastOutcome || typeof battle.lastOutcome.message !== 'string') {
          battle.lastOutcome = { ended: true, message: '战斗已结束。' };
        }
      }
    }
    return game;
  }

  // ---------------------------------------------------------------- 掷骰与选择

  function rollDice(game) {
    if (game.phase !== PHASES.ROLL) return false;
    const player = currentPlayer(game);
    const count = R.RULES.DICE_COUNT + (player.buffs.extraDice || 0);
    game.dice = Array.from({ length: count }, function () {
      return Math.floor(game.rng() * 6) + 1;
    });
    game.selectedOptions = [];
    game.phase = PHASES.SELECT;
    addLog(game, '掷出了 [' + game.dice.join(', ') + ']，请选择 ' + player.speed + ' 项（骰子、行动或道具）。');
    return true;
  }

  function toggleOption(game, option) {
    if (game.phase !== PHASES.SELECT) return false;
    const player = currentPlayer(game);

    const existing = game.selectedOptions.indexOf(option);
    if (existing !== -1) {
      game.selectedOptions.splice(existing, 1);
      return true;
    }

    if (game.selectedOptions.length >= player.speed) return false;

    if (typeof option === 'number') {
      if (!Number.isInteger(option) || option < 0 || option >= game.dice.length) return false;
    } else if (option !== 'action' && option !== 'boots') {
      return false;
    }
    if (option === 'boots' && player.magicCards.indexOf('boots') === -1) return false;

    game.selectedOptions.push(option);
    return true;
  }

  function selectedSteps(game) {
    return game.selectedOptions.reduce(function (sum, option) {
      if (typeof option === 'number') return sum + game.dice[option];
      return sum;
    }, 0);
  }

  // ---------------------------------------------------------------- 移动

  /**
   * 确认组合。
   * @returns {{ok:boolean, mode?:'move'|'targeting', steps?:number}}
   */
  function confirmMove(game) {
    if (game.phase !== PHASES.SELECT) return { ok: false };
    const player = currentPlayer(game);
    if (game.selectedOptions.length !== player.speed) return { ok: false };

    const hasAction = game.selectedOptions.indexOf('action') !== -1;
    const hasBoots = game.selectedOptions.indexOf('boots') !== -1;

    if (hasBoots) {
      const cardIndex = player.magicCards.indexOf('boots');
      if (cardIndex === -1) return { ok: false };
      player.magicCards.splice(cardIndex, 1);
      returnDeckCard(game, 'magic', 'boots');
      game.selectedOptions = [];
      game.turnContext = { hasAction: hasAction, viaBoots: true, steps: 0 };
      game.phase = PHASES.TARGETING;
      addLog(game, '使用了【风行之靴】！请点击棋盘上的任意格子进行传送。');
      return { ok: true, mode: 'targeting' };
    }

    const steps = selectedSteps(game);
    game.selectedOptions = [];
    game.turnContext = { hasAction: hasAction, viaBoots: false, steps: steps };
    game.phase = PHASES.MOVING;
    addLog(game, '选择前进 ' + steps + ' 步' + (hasAction ? '（附带 ⚡ 行动）' : '') + '。');
    return { ok: true, mode: 'move', steps: steps };
  }

  /** UI 逐格移动用：走一格。 */
  function moveStep(game) {
    if (game.phase !== PHASES.MOVING) return false;
    const player = currentPlayer(game);
    player.pos = (player.pos + 1) % R.BOARD_SIZE;
    return player.pos;
  }

  /** 风行之靴：传送到指定格并立即结算落点。 */
  function teleport(game, index) {
    if (game.phase !== PHASES.TARGETING) return false;
    if (!Number.isInteger(index) || index < 0 || index >= R.BOARD_SIZE) return false;
    const player = currentPlayer(game);
    player.pos = index;
    game.phase = PHASES.MOVING;
    addLog(game, '传送到了 #' + index + '！');
    resolveLanding(game);
    return true;
  }

  /** 移动结束：结算过路费 -> 行动 / 遭遇战 / 结束回合。 */
  function resolveLanding(game) {
    if (game.phase !== PHASES.MOVING) return false;
    const player = currentPlayer(game);
    const tile = game.tiles[player.pos];
    const context = game.turnContext || { hasAction: false };

    if (tile.type === 'normal' && tile.building && tile.building.owner !== player.id) {
      payToll(game, player, tile);
    }

    if (!player.alive) {
      game.turnContext = null;
      game.phase = PHASES.TURN_END;
      checkGameOver(game);
      return true;
    }

    if (context.hasAction) {
      game.phase = PHASES.ACTION;
    } else {
      proceedToBattleCheck(game);
    }
    game.turnContext = null;
    return true;
  }

  // ---------------------------------------------------------------- 过路费与出局

  /** 过路费：每级建筑收 1 个元素（随机从付款方取），不足部分每 1 个扣 1 点生命。 */
  function payToll(game, payer, tile) {
    const owner = game.players[tile.building.owner];
    if (!owner || !owner.alive) return;

    let remaining = tile.building.level * R.RULES.TOLL_PER_LEVEL;
    let paidCount = 0;
    const paidNames = [];

    while (remaining > 0) {
      const available = R.ELEMENT_KEYS.filter(function (key) { return payer.elements[key] > 0; });
      if (available.length === 0) break;

      const key = pickRandom(game, available);
      payer.elements[key] -= 1;
      owner.elements[key] += 1;
      paidNames.push(R.ELEMENTS[key].name);
      paidCount += 1;
      remaining -= 1;
    }

    if (paidCount > 0) {
      addLog(game, '进入 ' + owner.name + ' 的建筑，缴纳了 ' + paidCount +
        ' 个元素（' + paidNames.join('、') + '）作为过路费！');
    }

    if (remaining > 0) {
      payer.hp -= remaining;
      addLog(game, '<span style="color:#ef4444;font-weight:bold;">🚨 元素不足！缺少 ' + remaining +
        ' 个元素，受到 ' + remaining + ' 点破产伤害！</span>');

      if (payer.hp <= 0) {
        payer.hp = 0;
        eliminate(game, payer, owner);
        addLog(game, '💀 ' + payer.name + ' 破产致死，已出局！' + owner.name +
          ' 继承了其元素与魔法卡，' + payer.name + ' 的领地全部拆除。');
      }
    }
  }

  /** 出局：元素、魔法卡归击杀者；领地全部拆除（防止滚雪球）。 */
  function eliminate(game, victim, killer) {
    victim.alive = false;
    game.tiles.forEach(function (tile) {
      if (tile.building && tile.building.owner === victim.id) tile.building = null;
    });
    R.ELEMENT_KEYS.forEach(function (key) {
      killer.elements[key] += victim.elements[key];
      victim.elements[key] = 0;
    });
    victim.magicCards.forEach(function (card) { killer.magicCards.push(card); });
    victim.magicCards = [];
  }

  /** 只剩 1 人（或更少）时结束游戏。 */
  function checkGameOver(game) {
    if (game.phase === PHASES.GAME_OVER) return true;
    const alive = alivePlayers(game);
    if (alive.length > 1) return false;

    game.phase = PHASES.GAME_OVER;
    game.winnerId = alive.length > 0 ? alive[0].id : null;
    game.battle = null;
    addLog(game, '🏆 游戏结束！获胜者是 ' + (alive.length > 0 ? alive[0].name : '无人') + '！', '');
    return true;
  }

  // ---------------------------------------------------------------- 行动

  function proceedToBattleCheck(game) {
    const player = currentPlayer(game);
    const enemies = getEnemiesOnTile(game, player);
    game.phase = enemies.length > 0 ? PHASES.BATTLE_PROMPT : PHASES.TURN_END;
  }

  function getEnemiesOnTile(game, player) {
    return game.players.filter(function (p) {
      return p.alive && p.id !== player.id && p.pos === player.pos;
    });
  }

  function build(game) {
    if (game.phase !== PHASES.ACTION) return false;
    const player = currentPlayer(game);
    const tile = game.tiles[player.pos];
    if (tile.type !== 'normal') return false;
    if (tile.building && tile.building.owner !== player.id) return false;

    const currentLevel = tile.building ? tile.building.level : 0;
    const cost = currentLevel + 1;
    const element = tile.element;
    if (player.elements[element] < cost) return false;

    player.elements[element] -= cost;
    if (!tile.building) {
      tile.building = { owner: player.id, level: 1 };
      addLog(game, '消耗 1 个[' + R.ELEMENTS[element].name + ']，在 #' + tile.index + ' 建造了 Lv.1 建筑！');
    } else {
      tile.building.level += 1;
      addLog(game, '消耗 ' + cost + ' 个[' + R.ELEMENTS[element].name + ']，将 #' + tile.index +
        ' 建筑升级至 Lv.' + tile.building.level + '！');
    }
    proceedToBattleCheck(game);
    return true;
  }

  /** 祈祷：进入 4 选 1 的元素选择阶段。 */
  function pray(game) {
    if (game.phase !== PHASES.ACTION) return false;
    game.phase = PHASES.PRAY_CHOOSE;
    addLog(game, '执行「祈祷」：请选择 1 个元素（4 选 1）。');
    return true;
  }

  function choosePrayElement(game, element) {
    if (game.phase !== PHASES.PRAY_CHOOSE) return false;
    if (R.ELEMENT_KEYS.indexOf(element) === -1) return false;

    const player = currentPlayer(game);
    player.elements[element] += 1;
    addLog(game, '祈祷获得了 1 个[' + R.ELEMENTS[element].name + ']元素。');
    proceedToBattleCheck(game);
    return true;
  }

  function cancelPray(game) {
    if (game.phase !== PHASES.PRAY_CHOOSE) return false;
    game.phase = PHASES.ACTION;
    addLog(game, '取消了祈祷。');
    return true;
  }

  /** 提取的公共结算：2 个本地元素 + 自己建筑等级的随机元素。 */
  function grantExtract(game, player, tile) {
    player.elements[tile.element] += 2;
    const bonus = (tile.building && tile.building.owner === player.id) ? tile.building.level : 0;
    const bonusNames = [];
    for (let i = 0; i < bonus; i += 1) {
      const key = pickRandom(game, R.ELEMENT_KEYS);
      player.elements[key] += 1;
      bonusNames.push(R.ELEMENTS[key].name);
    }
    return { bonus: bonus, bonusNames: bonusNames };
  }

  function extract(game) {
    if (game.phase !== PHASES.ACTION) return false;
    const player = currentPlayer(game);
    const tile = game.tiles[player.pos];
    if (tile.type !== 'normal') return false;

    const result = grantExtract(game, player, tile);
    addLog(game, '执行「提取」获得了 2 个[' + R.ELEMENTS[tile.element].name + ']' +
      (result.bonus > 0 ? '，并因建筑加成额外获得随机元素（' + result.bonusNames.join('、') + '）' : '') + '。');
    proceedToBattleCheck(game);
    return true;
  }

  function alchemy(game) {
    if (game.phase !== PHASES.ACTION) return false;
    const player = currentPlayer(game);
    const tile = game.tiles[player.pos];
    if (tile.type !== 'magic') return false;
    if (!R.ELEMENT_KEYS.every(function (key) { return player.elements[key] >= 1; })) return false;

    const cardKey = drawDeckCard(game, 'magic');
    if (!cardKey) {
      addLog(game, '魔法牌堆已空，炼成失败。');
      return { ok: false };
    }
    R.ELEMENT_KEYS.forEach(function (key) { player.elements[key] -= 1; });
    player.magicCards.push(cardKey);
    addLog(game, '执行「炼成」！消耗所有元素各 1 个，获得了魔法卡【' + R.MAGIC_CARDS[cardKey].name + '】！');
    proceedToBattleCheck(game);
    return { ok: true, card: R.MAGIC_CARDS[cardKey] };
  }

  function skipAction(game) {
    if (game.phase !== PHASES.ACTION) return false;
    addLog(game, '跳过了行动阶段。');
    proceedToBattleCheck(game);
    return true;
  }

  // ---------------------------------------------------------------- 混沌格

  function ringDistance(a, b) {
    const diff = Math.abs(a - b);
    return Math.min(diff, R.BOARD_SIZE - diff);
  }

  /** 找到离玩家最近的敌方 / 友方建筑（环形距离，平手取编号小的）。 */
  function nearestBuilding(game, player, friendly) {
    let best = null;
    let bestDistance = Infinity;

    game.tiles.forEach(function (tile) {
      if (!tile.building) return;
      const owner = game.players[tile.building.owner];
      if (!owner || !owner.alive) return;
      const isFriendly = tile.building.owner === player.id;
      if (friendly ? !isFriendly : isFriendly) return;

      const distance = ringDistance(player.pos, tile.index);
      if (distance < bestDistance ||
          (distance === bestDistance && (!best || tile.index < best.index))) {
        best = tile;
        bestDistance = distance;
      }
    });

    return best;
  }

  /**
   * 立即结算一张混沌卡。抽卡时由 drawChaosCard 调用；测试也可直接调用。
   * @returns {{ok:boolean, card?:object}}
   */
  function applyChaosCard(game, cardKey) {
    const card = R.CHAOS_CARDS[cardKey];
    if (!card) return { ok: false };
    const player = currentPlayer(game);

    addLog(game, '混沌卡【' + card.name + '】：' + card.desc);
    let movementResolved = false;

    if (cardKey === 'weaken') {
      let max = 0;
      R.ELEMENT_KEYS.forEach(function (key) {
        if (player.elements[key] > max) max = player.elements[key];
      });
      if (max === 0) {
        addLog(game, '混沌能量找不到可以衰弱的元素，效果落空。');
      } else {
        const candidates = R.ELEMENT_KEYS.filter(function (key) { return player.elements[key] === max; });
        const key = pickRandom(game, candidates);
        const loss = Math.min(2, player.elements[key]);
        player.elements[key] -= loss;
        addLog(game, '[' + R.ELEMENTS[key].name + ']元素 -' + loss + '（当前 ' + player.elements[key] + '）。');
      }
    } else if (cardKey === 'surge') {
      R.ELEMENT_KEYS.forEach(function (key) { player.elements[key] += 1; });
      addLog(game, '四元素同时 +1。');
    } else if (cardKey === 'march') {
      const target = nearestBuilding(game, player, false);
      if (!target) {
        addLog(game, '附近没有敌方建筑，混沌能量消散。');
      } else {
        const owner = game.players[target.building.owner];
        player.pos = target.index;
        addLog(game, '被混沌力量推向 #' + target.index + '（' + owner.name + ' 的建筑）。');
        payToll(game, player, target);
        if (!player.alive) {
          game.phase = PHASES.TURN_END;
          checkGameOver(game);
          movementResolved = true;
        } else {
          proceedToBattleCheck(game);
          movementResolved = true;
        }
      }
    } else if (cardKey === 'homesick') {
      const target = nearestBuilding(game, player, true);
      if (!target) {
        addLog(game, '附近没有友方建筑，思乡之情落空。');
      } else {
        player.pos = target.index;
        addLog(game, '回到了 #' + target.index + ' 的友方建筑。');
        const extracted = grantExtract(game, player, target);
        addLog(game, '思乡之情触发了一次提取：+2 [' + R.ELEMENTS[target.element].name + ']' +
          (extracted.bonus > 0 ? '，建筑加成额外获得（' + extracted.bonusNames.join('、') + '）' : '') + '。');
        proceedToBattleCheck(game);
        movementResolved = true;
      }
    } else if (cardKey === 'feast') {
      takeDeckCard(game, 'magic', 'wine');
      player.magicCards.push('wine');
      addLog(game, '获得了一张【生命之酒】。');
    } else if (cardKey === 'spring') {
      if (player.hp < player.maxHp) {
        player.hp = Math.min(player.maxHp, player.hp + 1);
        addLog(game, '温泉治愈，恢复了 1 点生命（❤️' + player.hp + '）。');
      } else {
        addLog(game, '生命值已满，温泉没有额外效果。');
      }
    }

    if (!movementResolved) proceedToBattleCheck(game);
    return { ok: true, card: card };
  }

  /** 混沌格行动：抽 1 张混沌卡并立即生效。 */
  function drawChaosCard(game) {
    if (game.phase !== PHASES.ACTION) return { ok: false };
    const player = currentPlayer(game);
    const tile = game.tiles[player.pos];
    if (tile.type !== 'chaos') return { ok: false };

    const cardKey = drawDeckCard(game, 'chaos');
    if (!cardKey) return { ok: false };
    const result = applyChaosCard(game, cardKey);
    returnDeckCard(game, 'chaos', cardKey);
    return result;
  }

  // ---------------------------------------------------------------- 背包 / 魔法卡

  /**
   * 从背包使用卡牌（只允许 eye / wine）。
   * @returns {{ok:boolean, reason?:string}}
   */
  function useCard(game, index) {
    if (CARD_PHASES.indexOf(game.phase) === -1) {
      return { ok: false, reason: '当前阶段不能使用道具' };
    }
    const player = currentPlayer(game);
    if (!player.alive) return { ok: false, reason: '你已出局' };

    const cardId = player.magicCards[index];
    if (!cardId) return { ok: false, reason: '道具不存在' };
    const card = R.MAGIC_CARDS[cardId];

    if (cardId === 'eye') {
      player.magicCards.splice(index, 1);
      returnDeckCard(game, 'magic', 'eye');
      player.buffs.extraDice = (player.buffs.extraDice || 0) + 1;
      addLog(game, '使用了【' + card.name + '】，永久增加 1 个投掷骰子！');
      return { ok: true };
    }

    if (cardId === 'wine') {
      if (player.hp >= player.maxHp) return { ok: false, reason: '生命值已满，暂时不需要' };
      player.magicCards.splice(index, 1);
      returnDeckCard(game, 'magic', 'wine');
      player.hp = Math.min(player.maxHp, player.hp + 1);
      addLog(game, '使用了【' + card.name + '】，恢复了 1 点生命值！（当前 ❤️' + player.hp + '）');
      return { ok: true };
    }

    return { ok: false, reason: '该道具需要在对应时机使用' };
  }

  // ---------------------------------------------------------------- 战斗

  function createBattle(attacker, defender) {
    return {
      attackerId: attacker.id,
      defenderId: defender.id,
      reserveA: [],
      reserveB: [],
      selectedA: [],
      selectedB: [],
      playedA: [],
      playedB: [],
      lastOutcome: null
    };
  }

  function startBattle(game, defenderId) {
    if (game.phase !== PHASES.BATTLE_PROMPT) return false;
    const attacker = currentPlayer(game);
    const defender = game.players[defenderId];

    if (!defender || !defender.alive) return false;
    if (defender.id === attacker.id) return false;
    if (defender.pos !== attacker.pos) return false;

    game.battle = createBattle(attacker, defender);

    // 先给战神之盾机会，即使防守方元素为 0。
    if (defender.magicCards.indexOf('shield') !== -1) {
      game.phase = PHASES.BATTLE_SHIELD_PROMPT;
      return true;
    }

    if (totalElements(defender) === 0) {
      resolveZeroElementDefense(game);
      return true;
    }

    initBattleDraws(game);
    return true;
  }

  function resolveZeroElementDefense(game) {
    const battle = game.battle;
    const attacker = game.players[battle.attackerId];
    const defender = game.players[battle.defenderId];

    defender.hp = Math.max(0, defender.hp - 1);
    let message = defender.name + ' 持有元素为 0，跳过判定直接失去 1 点生命值！';
    if (defender.hp === 0) {
      eliminate(game, defender, attacker);
      message += ' 💀 ' + defender.name + ' 生命值归零！' + attacker.name +
        ' 继承了其元素与魔法卡，领地已拆除！';
    }
    addLog(game, message, defender.name);
    battle.lastOutcome = { ended: true, message: message };
    game.phase = PHASES.BATTLE_RESULT;
  }

  function initBattleDraws(game) {
    const attacker = game.players[game.battle.attackerId];
    const defender = game.players[game.battle.defenderId];
    game.battle.reserveA = drawReservePool(game, attacker);
    game.battle.reserveB = drawReservePool(game, defender);
    game.phase = PHASES.BATTLE_A_PICK;
    addLog(game, '向 ' + defender.name + ' 发起了战斗！各自抽取最多 ' + R.RULES.RESERVE_SIZE + ' 张战备。');
  }

  function drawReservePool(game, player) {
    const pool = [];
    R.ELEMENT_KEYS.forEach(function (key) {
      for (let i = 0; i < player.elements[key]; i += 1) pool.push(key);
    });
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(game.rng() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    const drawn = pool.slice(0, Math.min(R.RULES.RESERVE_SIZE, pool.length));
    drawn.forEach(function (key) { player.elements[key] -= 1; });
    return drawn;
  }

  function returnRemainingReserves(game) {
    if (!game.battle) return;
    const battle = game.battle;
    battle.reserveA.forEach(function (key) { game.players[battle.attackerId].elements[key] += 1; });
    battle.reserveB.forEach(function (key) { game.players[battle.defenderId].elements[key] += 1; });
    battle.reserveA = [];
    battle.reserveB = [];
  }

  function useShieldInBattle(game) {
    if (game.phase !== PHASES.BATTLE_SHIELD_PROMPT || !game.battle) return false;
    const defender = game.players[game.battle.defenderId];
    const index = defender.magicCards.indexOf('shield');
    if (index === -1) return false;

    defender.magicCards.splice(index, 1);
    returnDeckCard(game, 'magic', 'shield');
    const message = defender.name + ' 使用了战神之盾，防御了所有攻击！';
    addLog(game, '🛡️ ' + message, defender.name);
    game.battle.lastOutcome = { ended: true, message: message };
    game.phase = PHASES.BATTLE_RESULT;
    return true;
  }

  function declineShield(game) {
    if (game.phase !== PHASES.BATTLE_SHIELD_PROMPT || !game.battle) return false;
    const defender = game.players[game.battle.defenderId];
    if (totalElements(defender) === 0) {
      resolveZeroElementDefense(game);
    } else {
      initBattleDraws(game);
    }
    return true;
  }

  function skipBattle(game) {
    if (game.phase !== PHASES.BATTLE_PROMPT) return false;
    addLog(game, '选择不发起战斗。');
    game.phase = PHASES.TURN_END;
    return true;
  }

  function toggleBattleSelectA(game, index) {
    if (game.phase !== PHASES.BATTLE_A_PICK || !game.battle) return false;
    if (!Number.isInteger(index) || index < 0 || index >= game.battle.reserveA.length) return false;
    const battle = game.battle;
    const pos = battle.selectedA.indexOf(index);
    if (pos === -1) battle.selectedA.push(index);
    else battle.selectedA.splice(pos, 1);
    return true;
  }

  function confirmAttackA(game) {
    if (game.phase !== PHASES.BATTLE_A_PICK || !game.battle) return false;
    const battle = game.battle;

    if (battle.selectedA.length === 0) {
      returnRemainingReserves(game);
      const message = '进攻方放弃出牌，战斗和平结束。';
      battle.lastOutcome = { ended: true, message: message };
      addLog(game, message);
      game.phase = PHASES.BATTLE_RESULT;
      return true;
    }

    // 倒序 splice，保证索引不串位。
    battle.selectedA.slice().sort(function (x, y) { return y - x; }).forEach(function (idx) {
      battle.playedA.push(battle.reserveA.splice(idx, 1)[0]);
    });
    battle.selectedA = [];
    game.phase = PHASES.BATTLE_B_PICK;
    return true;
  }

  function toggleBattleSelectB(game, index) {
    if (game.phase !== PHASES.BATTLE_B_PICK || !game.battle) return false;
    if (!Number.isInteger(index) || index < 0 || index >= game.battle.reserveB.length) return false;
    const battle = game.battle;
    const pos = battle.selectedB.indexOf(index);
    if (pos === -1) battle.selectedB.push(index);
    else battle.selectedB.splice(pos, 1);
    return true;
  }

  /** 防守方选中的元素是否与进攻方打出的完全一致（多重集合相等）。 */
  function canDefend(game) {
    const battle = game.battle;
    if (!battle) return false;
    if (battle.selectedB.length !== battle.playedA.length) return false;

    const aCounts = {};
    const bCounts = {};
    battle.playedA.forEach(function (key) { aCounts[key] = (aCounts[key] || 0) + 1; });
    battle.selectedB.forEach(function (idx) {
      const key = battle.reserveB[idx];
      bCounts[key] = (bCounts[key] || 0) + 1;
    });
    return R.ELEMENT_KEYS.every(function (key) {
      return (aCounts[key] || 0) === (bCounts[key] || 0);
    });
  }

  function confirmDefenseB(game) {
    if (game.phase !== PHASES.BATTLE_B_PICK || !canDefend(game)) return false;
    const battle = game.battle;
    const attacker = game.players[battle.attackerId];
    const defender = game.players[battle.defenderId];

    battle.selectedB.slice().sort(function (x, y) { return y - x; }).forEach(function (idx) {
      battle.playedB.push(battle.reserveB.splice(idx, 1)[0]);
    });
    returnRemainingReserves(game);

    const message = defender.name + ' 完美防御了 ' + attacker.name + ' 的攻击！未受到伤害。';
    addLog(game, message, defender.name);
    battle.lastOutcome = { ended: true, message: message };
    game.phase = PHASES.BATTLE_RESULT;
    return true;
  }

  function giveUpDefenseB(game) {
    if (game.phase !== PHASES.BATTLE_B_PICK || !game.battle) return false;
    const battle = game.battle;
    const attacker = game.players[battle.attackerId];
    const defender = game.players[battle.defenderId];

    defender.hp = Math.max(0, defender.hp - 1);
    returnRemainingReserves(game);

    let message = defender.name + ' 无法防御 ' + attacker.name + ' 的攻击，失去 1 点生命值！';
    if (defender.hp === 0) {
      eliminate(game, defender, attacker);
      message += ' 💀 ' + defender.name + ' 生命值归零出局！' + attacker.name +
        ' 继承了其元素与魔法卡，领地已拆除！';
    }
    addLog(game, message, defender.name);
    battle.lastOutcome = { ended: true, message: message };
    game.phase = PHASES.BATTLE_RESULT;
    return true;
  }

  function finishBattlePhase(game) {
    if (game.phase !== PHASES.BATTLE_RESULT) return false;
    game.battle = null;
    if (!checkGameOver(game)) {
      game.phase = PHASES.TURN_END;
    }
    return true;
  }

  // ---------------------------------------------------------------- 回合

  function endTurn(game) {
    if (game.phase !== PHASES.TURN_END) return false;
    if (checkGameOver(game)) return true;

    const count = game.players.length;
    let nextIdx = game.currentPlayerIdx;
    for (let guard = 0; guard < count; guard += 1) {
      nextIdx = (nextIdx + 1) % count;
      if (game.players[nextIdx].alive) break;
    }
    if (!game.players[nextIdx].alive) return false; // 理论上不会发生

    if (nextIdx <= game.currentPlayerIdx) game.round += 1;
    game.currentPlayerIdx = nextIdx;
    game.phase = PHASES.ROLL;
    game.dice = [];
    game.selectedOptions = [];
    game.turnContext = null;
    game.battle = null;
    addLog(game, '轮到 ' + game.players[nextIdx].name + ' 行动。', '');
    return true;
  }

  // ---------------------------------------------------------------- 导出

  root.MonopolyEngine = {
    PHASES: PHASES,
    SAVE_VERSION: SAVE_VERSION,
    makeRng: makeRng,
    createGame: createGame,
    serialize: serialize,
    deserialize: deserialize,
    createDeck: createDeck,
    drawDeckCard: drawDeckCard,
    returnDeckCard: returnDeckCard,
    takeDeckCard: takeDeckCard,
    currentPlayer: currentPlayer,
    alivePlayers: alivePlayers,
    totalElements: totalElements,
    buildTiles: buildTiles,
    rollDice: rollDice,
    toggleOption: toggleOption,
    selectedSteps: selectedSteps,
    confirmMove: confirmMove,
    moveStep: moveStep,
    teleport: teleport,
    resolveLanding: resolveLanding,
    payToll: payToll,
    eliminate: eliminate,
    checkGameOver: checkGameOver,
    build: build,
    pray: pray,
    choosePrayElement: choosePrayElement,
    cancelPray: cancelPray,
    extract: extract,
    alchemy: alchemy,
    skipAction: skipAction,
    drawChaosCard: drawChaosCard,
    applyChaosCard: applyChaosCard,
    nearestBuilding: nearestBuilding,
    useCard: useCard,
    getEnemiesOnTile: getEnemiesOnTile,
    proceedToBattleCheck: proceedToBattleCheck,
    startBattle: startBattle,
    initBattleDraws: initBattleDraws,
    drawReservePool: drawReservePool,
    useShieldInBattle: useShieldInBattle,
    declineShield: declineShield,
    skipBattle: skipBattle,
    toggleBattleSelectA: toggleBattleSelectA,
    toggleBattleSelectB: toggleBattleSelectB,
    confirmAttackA: confirmAttackA,
    canDefend: canDefend,
    confirmDefenseB: confirmDefenseB,
    giveUpDefenseB: giveUpDefenseB,
    finishBattlePhase: finishBattlePhase,
    endTurn: endTurn
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
