/*
 * 四元素大富翁 · 界面层
 * ------------------------------------------------------------------
 * 职责：把 engine 的状态画到 DOM 上，并把点击翻译成 engine 调用。
 * 所有规则判断都在 engine 里；这里只做“禁用按钮”和“提示”。
 */
(function (root) {
  'use strict';

  const R = root.MonopolyRules;
  const E = root.MonopolyEngine;
  const AI = root.MonopolyAI;
  const P = E.PHASES;

  const SAVE_KEY = 'elemental-monopoly-save-v2';
  const AI_DELAY = 450;

  let game = null;
  let animationToken = 0;
  let toastTimer = null;
  let aiTimer = null;
  let aiBusy = false;
  let startOpen = true;
  let privacyOpen = false;

  const PHASE_LABELS = {
    ROLL: '掷骰阶段',
    SELECT: '选择组合',
    TARGETING: '风行传送',
    MOVING: '移动中…',
    ACTION: '行动时间',
    PRAY_CHOOSE: '选择元素',
    BATTLE_PROMPT: '遭遇玩家',
    BATTLE_SHIELD_PROMPT: '战神之盾响应',
    BATTLE_A_PICK: '战斗 · 进攻方出牌',
    BATTLE_B_PICK: '战斗 · 防守方出牌',
    BATTLE_RESULT: '战斗结算',
    TURN_END: '回合结束',
    GAME_OVER: '游戏结束'
  };

  const BACKPACK_PHASES = [P.ROLL, P.SELECT, P.ACTION, P.TURN_END];

  function $(id) { return document.getElementById(id); }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  // ---------------------------------------------------------------- 启动 / 模式 / 重置

  function start() {
    game = E.createGame({ mode: 'hotseat' });
    renderAll();
    bindGlobalKeys();
    showStartScreen();
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('beforeunload', function () { persist(); });
    }
  }

  function startGame(mode) {
    const nextMode = mode === 'ai' ? 'ai' : 'hotseat';
    animationToken += 1;
    clearAITimer();
    hidePrivacy();
    hideRules();
    hideStartScreen();

    game = E.createGame({ mode: nextMode });
    startOpen = false;
    renderAll();
    saveGame(false);
    toast(nextMode === 'ai'
      ? '人机对战开始：你是玩家 1，其余三位由电脑控制'
      : '4 人同屏开始：请轮流操作，战斗时会弹出隐私遮罩');
    scheduleAI(900);
  }

  function newGame() {
    startGame(game ? game.mode : 'ai');
  }

  function restart() {
    if (!window.confirm('回到开始界面？当前进度已自动保存，可点“继续上次进度”。')) return;
    animationToken += 1;
    clearAITimer();
    showStartScreen();
  }

  function showStartScreen() {
    startOpen = true;
    clearAITimer();
    animationToken += 1;
    hidePrivacy();
    refreshSaveInfo();
    const screen = $('start-screen');
    if (screen) screen.classList.remove('hidden');
  }

  function hideStartScreen() {
    startOpen = false;
    const screen = $('start-screen');
    if (screen) screen.classList.add('hidden');
  }

  function continueGame() {
    const entry = readSave();
    if (!entry) {
      refreshSaveInfo();
      toast('没有可读取的存档');
      return;
    }
    animationToken += 1;
    clearAITimer();
    hidePrivacy();
    hideStartScreen();
    game = entry.game;
    startOpen = false;
    renderAll();
    toast('已继续上次进度');
    maybeShowBattlePrivacy();
    scheduleAI(900);
  }

  function bindGlobalKeys() {
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') hideRules();
    });
  }

  // ---------------------------------------------------------------- 存档

  function storageOk() {
    return typeof localStorage !== 'undefined';
  }

  function readSave() {
    if (!storageOk()) return null;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const payload = JSON.parse(raw);
      const restored = E.deserialize(payload);
      if (!restored) {
        localStorage.removeItem(SAVE_KEY);
        return null;
      }
      return { payload: payload, game: restored };
    } catch (error) {
      return null;
    }
  }

  function refreshSaveInfo() {
    const button = $('continue-btn');
    if (!button) return;
    const entry = readSave();
    if (!entry) {
      button.classList.add('hidden');
      button.textContent = '';
      return;
    }

    const savedAt = entry.payload.savedAt ? new Date(entry.payload.savedAt) : null;
    const time = savedAt && !Number.isNaN(savedAt.getTime())
      ? savedAt.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : '未知时间';
    const modeText = entry.game.mode === 'ai' ? '人机' : '同屏';
    button.textContent = '继续上次进度 · ' + modeText + ' · ' + time;
    button.classList.remove('hidden');
  }

  function saveGame(manual) {
    if (!game) return false;
    if (game.phase === P.MOVING || game.phase === P.TARGETING) {
      if (manual) toast('移动动画中，稍后再保存');
      return false;
    }
    if (!storageOk()) {
      if (manual) toast('当前浏览器不允许本地存储');
      return false;
    }
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(E.serialize(game)));
      if (manual) toast('已保存到本机浏览器');
      return true;
    } catch (error) {
      if (manual) toast('保存失败：' + (error && error.name ? error.name : '未知错误'));
      return false;
    }
  }

  function persist() {
    if (!game || startOpen) return;
    saveGame(false);
  }

  function clearSave() {
    if (!storageOk()) return;
    try { localStorage.removeItem(SAVE_KEY); } catch (error) { /* ignore */ }
  }

  function loadGame() {
    const entry = readSave();
    if (!entry) {
      toast('没有可读取的存档');
      return;
    }
    if (!window.confirm('读取上次存档？当前进度会被覆盖。')) return;

    animationToken += 1;
    clearAITimer();
    hidePrivacy();
    hideStartScreen();
    game = entry.game;
    startOpen = false;
    renderAll();
    toast('已读取存档');
    maybeShowBattlePrivacy();
    scheduleAI(900);
  }

  // ---------------------------------------------------------------- 小工具

  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function elementName(key) { return R.ELEMENTS[key].name; }

  function playerById(id) { return game.players[id]; }

  function canHumanAct() {
    if (!game || startOpen || privacyOpen) return false;
    if (game.phase === P.GAME_OVER) return false;
    const player = actorForPhase();
    return !!player && !player.isAI;
  }

  /** 当前阶段该由谁操作：战斗中的防守方不一定是 currentPlayerIdx。 */
  function actorForPhase() {
    if (!game) return null;
    const battle = game.battle;
    if (battle) {
      if (game.phase === P.BATTLE_SHIELD_PROMPT || game.phase === P.BATTLE_B_PICK) {
        return game.players[battle.defenderId] || null;
      }
      if (game.phase === P.BATTLE_A_PICK) {
        return game.players[battle.attackerId] || null;
      }
    }
    return E.currentPlayer(game);
  }

  /**
   * 执行一个 engine 动作并重绘。
   * @param {Function} fn
   * @param {'all'|'console'} scope
   */
  function act(fn, scope) {
    if (!canHumanAct()) return false;
    const result = fn(game);
    if (result === false) return false;
    if (result && result.ok === false) {
      if (result.reason) toast(result.reason);
      return false;
    }
    if (scope === 'console') renderConsole();
    else renderAll();
    persist();
    scheduleAI(300);
    return true;
  }

  // ---------------------------------------------------------------- 移动动画

  function confirmMove() {
    if (!canHumanAct()) return;
    const result = E.confirmMove(game);
    if (!result.ok) return;
    renderAll();
    if (result.mode === 'move') {
      animateMove(result.steps);
      return;
    }
    persist();
  }

  async function animateMove(steps, done, fast) {
    const myGame = game;
    const token = animationToken;
    const stepDelay = fast ? 80 : 170;

    for (let step = 0; step < steps; step += 1) {
      await sleep(stepDelay);
      if (myGame !== game || token !== animationToken) return;
      E.moveStep(myGame);
      renderBoard();
      renderHUDs();
    }

    await sleep(fast ? 60 : 90);
    if (myGame !== game || token !== animationToken) return;
    E.resolveLanding(myGame);
    renderAll();
    persist();
    if (typeof done === 'function') done();
    scheduleAI(220);
  }

  // ---------------------------------------------------------------- 电脑玩家

  function isAiTurn() {
    if (!game || startOpen || privacyOpen) return false;
    if (game.phase === P.GAME_OVER) return false;
    const player = actorForPhase();
    return !!player && player.alive && player.isAI;
  }

  function clearAITimer() {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function scheduleAI(delay) {
    clearAITimer();
    if (!isAiTurn()) return;
    aiTimer = setTimeout(function () {
      aiTimer = null;
      runAIStep();
    }, delay || AI_DELAY);
  }

  function runAIStep() {
    if (aiBusy || !isAiTurn()) return;
    aiBusy = true;
    try {
      applyAIDecision(AI.decide(game));
    } catch (error) {
      toast('电脑玩家出错：' + (error && error.message ? error.message : error));
    } finally {
      aiBusy = false;
    }
  }

  function applyAIDecision(decision) {
    const player = E.currentPlayer(game);

    switch (decision.type) {
      case 'roll':
        E.rollDice(game);
        break;

      case 'card':
        E.useCard(game, decision.index);
        break;

      case 'move': {
        let toggled = true;
        decision.options.forEach(function (option) {
          if (!E.toggleOption(game, option)) toggled = false;
        });
        let result = toggled ? E.confirmMove(game) : { ok: false };

        if (!result.ok) {
          // 理论上不会发生；清空选择后用最快的骰子兜底，避免 AI 卡死。
          game.selectedOptions.slice().forEach(function (option) { E.toggleOption(game, option); });
          const fallback = game.dice.slice(0, player.speed).map(function (_, index) { return index; });
          fallback.forEach(function (index) { E.toggleOption(game, index); });
          result = E.confirmMove(game);
        }

        renderAll();
        persist();
        if (result.ok && result.mode === 'move') {
          animateMove(result.steps, null, true);
          return;
        }
        break;
      }

      case 'teleport':
        E.teleport(game, decision.index);
        break;

      case 'action': {
        const fn = decision.action === 'skip' ? E.skipAction : E[decision.action];
        if (typeof fn !== 'function' || !fn(game)) E.skipAction(game);
        break;
      }

      case 'prayElement':
        E.choosePrayElement(game, decision.element);
        break;

      case 'battle': {
        const ok = decision.defenderId === null
          ? E.skipBattle(game)
          : E.startBattle(game, decision.defenderId);
        if (!ok) E.skipBattle(game);
        break;
      }

      case 'shield':
        if (decision.use) E.useShieldInBattle(game);
        else E.declineShield(game);
        break;

      case 'attack':
        decision.indices.forEach(function (index) { E.toggleBattleSelectA(game, index); });
        E.confirmAttackA(game);
        break;

      case 'defense':
        if (!decision.indices) {
          E.giveUpDefenseB(game);
        } else {
          decision.indices.forEach(function (index) { E.toggleBattleSelectB(game, index); });
          if (!E.confirmDefenseB(game)) E.giveUpDefenseB(game);
        }
        break;

      case 'finish':
        E.finishBattlePhase(game);
        break;

      case 'end':
        E.endTurn(game);
        break;

      default:
        break;
    }

    renderAll();
    persist();
    scheduleAI(AI_DELAY);
  }

  // ---------------------------------------------------------------- 战斗隐私遮罩

  function showPrivacy(playerId, role) {
    if (!game || game.mode !== 'hotseat' || startOpen) return;
    const player = game.players[playerId];
    const mask = $('privacy-mask');
    if (!player || !mask) return;

    privacyOpen = true;
    clearAITimer();

    const title = $('privacy-title');
    const text = $('privacy-text');
    const button = $('privacy-confirm');

    if (title) title.textContent = '请将设备交给' + role + ' · ' + player.name;
    if (text) {
      text.textContent = role === '防守方'
        ? '确认进攻方看不到屏幕后，再查看战备并选择防御元素。'
        : '确认其他玩家看不到屏幕后，再查看战备并出牌。';
    }
    if (button) button.textContent = '我是 ' + player.name + '，继续';
    mask.classList.remove('hidden');
    mask.setAttribute('aria-hidden', 'false');
  }

  function hidePrivacy() {
    privacyOpen = false;
    const mask = $('privacy-mask');
    if (!mask) return;
    mask.classList.add('hidden');
    mask.setAttribute('aria-hidden', 'true');
  }

  function closePrivacy() {
    if (!privacyOpen) return;
    hidePrivacy();
    renderAll();
    persist();
    scheduleAI(300);
  }

  function maybeShowBattlePrivacy() {
    if (!game || game.mode !== 'hotseat' || startOpen || !game.battle) return;
    if (game.phase === P.BATTLE_SHIELD_PROMPT) {
      showPrivacy(game.battle.defenderId, '防守方');
    } else if (game.phase === P.BATTLE_A_PICK) {
      showPrivacy(game.currentPlayerIdx, '进攻方');
    } else if (game.phase === P.BATTLE_B_PICK) {
      showPrivacy(game.battle.defenderId, '防守方');
    }
  }

  // ---------------------------------------------------------------- 渲染：玩家 HUD

  function renderHUDs() {
    game.players.forEach(function (player, index) {
      const container = $('hud-' + index);
      if (!container) return;

      const elementInfo = R.ELEMENTS[player.element];
      const isTurn = index === game.currentPlayerIdx && game.phase !== P.GAME_OVER;
      const isHorizontal = index === 0 || index === 2;

      let hearts = '';
      for (let h = 0; h < player.maxHp; h += 1) {
        hearts += h < player.hp ? '❤️' : '🖤';
      }

      const cardsHtml = player.magicCards.map(function (cardId) {
        const card = R.MAGIC_CARDS[cardId];
        return '<span class="magic-card-chip" title="' + card.desc + '">' + card.icon + ' ' + card.name + '</span>';
      }).join('');

      container.innerHTML =
        '<div class="player-card ' + (isHorizontal ? 'horizontal' : 'vertical') +
          (isTurn ? ' active-turn' : '') + (player.alive ? '' : ' eliminated') +
          '" style="border-color:' + (isTurn ? elementInfo.hex : 'var(--border-subtle)') + ';">' +
          '<div style="flex:1; min-width:0;">' +
            '<div class="player-header">' +
              '<span class="player-badge" style="background:' + elementInfo.hex + ';"></span>' +
              '<span class="player-name" style="color:' + elementInfo.hex + ';">' + player.name + '</span>' +
              (player.isAI ? '<span class="ai-tag">AI</span>' : '') +
              (isTurn ? '<span class="turn-tag">当前回合</span>' : '') +
              (player.alive ? '' : '<span class="turn-tag" style="background:#64748b;color:#fff;">已出局</span>') +
            '</div>' +
            '<div class="hud-meta">' +
              '<div class="hp-bar"><span class="hp-label">生命</span>' + hearts + '</div>' +
              '<div class="player-pos">速度 ' + player.speed + '</div>' +
              '<div class="player-pos">位置 #' + player.pos + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="hud-elements">' +
            '<div class="elements-row">' +
              '<span class="elem-chip elem-fire">🔥×' + player.elements.fire + '</span>' +
              '<span class="elem-chip elem-water">💧×' + player.elements.water + '</span>' +
              '<span class="elem-chip elem-thunder">⚡×' + player.elements.thunder + '</span>' +
              '<span class="elem-chip elem-wind">🌪️×' + player.elements.wind + '</span>' +
            '</div>' +
            (cardsHtml ? '<div class="elements-row">' + cardsHtml + '</div>' : '') +
          '</div>' +
        '</div>';
    });
  }

  // ---------------------------------------------------------------- 渲染：棋盘

  function getGridPosition(index) {
    if (index >= 0 && index <= 9) return { row: 11, col: 11 - index };
    if (index >= 10 && index <= 19) return { row: 11 - (index - 10), col: 1 };
    if (index >= 20 && index <= 29) return { row: 1, col: 1 + (index - 20) };
    return { row: 1 + (index - 30), col: 11 };
  }

  function renderBoard() {
    const boardEl = $('board');
    if (!boardEl) return;
    const activePlayer = E.currentPlayer(game);
    const isTargeting = game.phase === P.TARGETING;

    let tilesHtml = '';
    game.tiles.forEach(function (tile) {
      const pos = getGridPosition(tile.index);
      const elementInfo = R.ELEMENTS[tile.element];
      const tileIcon = tile.type === 'chaos' ? '🎴' : elementInfo.icon;
      const isCorner = R.isCornerTile(tile.index);
      const isCurrent = activePlayer && activePlayer.pos === tile.index;
      const pawnsHere = game.players.filter(function (p) {
        return p.alive && p.pos === tile.index;
      });
      const pawnsHtml = pawnsHere.map(function (p) {
        return '<span class="pawn ' + (p.id === game.currentPlayerIdx ? 'active-pawn' : '') +
          '" style="background:' + R.ELEMENTS[p.element].hex + ';" title="' + p.name + '"></span>';
      }).join('');

      let buildingHtml = '';
      if (tile.type === 'normal' && tile.building) {
        const owner = playerById(tile.building.owner);
        const color = owner ? R.ELEMENTS[owner.element].hex : '#64748b';
        buildingHtml = '<div class="tile-building" style="background:' + color +
          ';" title="' + (owner ? owner.name : '') + ' 的领地">🏰Lv.' + tile.building.level + '</div>';
      }

      const click = isTargeting
        ? ' onclick="MonopolyUI.tileClick(' + tile.index + ')" role="button" tabindex="0"'
        : '';

      tilesHtml +=
        '<div class="tile ' + tile.type + ' ' + tile.element + (isCorner ? ' corner' : '') +
          (isCurrent ? ' current-highlight' : '') + (isTargeting ? ' targeting-cursor' : '') +
          '" style="grid-row:' + pos.row + '; grid-column:' + pos.col + ';"' + click + '>' +
          '<div class="tile-top"><span class="tile-idx">#' + tile.index + '</span><span>' + tileIcon + '</span></div>' +
          buildingHtml +
          '<div class="pawns-grid">' + pawnsHtml + '</div>' +
        '</div>';
    });

    boardEl.innerHTML = tilesHtml + '<div class="center-console" id="center-console"></div>';
    renderConsole();
  }

  // ---------------------------------------------------------------- 渲染：中央控制台

  function diceDots(value) {
    const layouts = {
      1: [4], 2: [0, 8], 3: [0, 4, 8],
      4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
    };
    let html = '<div class="dice-face">';
    for (let i = 0; i < 9; i += 1) {
      html += '<div class="dice-dot" style="opacity:' + (layouts[value].indexOf(i) !== -1 ? 1 : 0) + '"></div>';
    }
    return html + '</div>';
  }

  function renderBackpack(player) {
    if (player.isAI) return '';
    if (player.magicCards.length === 0) return '';
    const canUse = BACKPACK_PHASES.indexOf(game.phase) !== -1;

    const buttons = player.magicCards.map(function (cardId, index) {
      const card = R.MAGIC_CARDS[cardId];

      if (cardId === 'boots') {
        return '<button class="btn btn-ghost card-chip-btn" disabled title="掷骰后，在组合里选择【风行之靴】使用">' +
          card.icon + ' ' + card.name + '</button>';
      }
      if (cardId === 'shield') {
        return '<button class="btn btn-ghost card-chip-btn" disabled title="被发起战斗时自动提示使用">' +
          card.icon + ' ' + card.name + '</button>';
      }

      let disabled = !canUse;
      let title = card.desc;
      if (cardId === 'wine' && player.hp >= player.maxHp) {
        disabled = true;
        title = '生命值已满';
      }
      if (!canUse) title = '当前阶段不能使用道具';

      return '<button class="btn btn-ghost card-chip-btn card-usable" ' + (disabled ? 'disabled' : '') +
        ' title="' + title + '" onclick="MonopolyUI.useCard(' + index + ')">' +
        card.icon + ' ' + card.name + '</button>';
    }).join('');

    return '<div class="backpack-row">' +
      '<span class="backpack-label">背包</span>' + buttons + '</div>';
  }

  function tileTypeLabel(tile) {
    if (tile.type === 'magic') return '魔法阵';
    if (tile.type === 'chaos') return '混沌格';
    if (tile.type === 'wasteland') return '荒地';
    return '元素地';
  }

  function renderConsole() {
    const consoleEl = $('center-console');
    if (!consoleEl) return;

    const player = actorForPhase();
    if (!player) return;
    const tile = game.tiles[player.pos];
    const playerElement = R.ELEMENTS[player.element];
    const tileElement = R.ELEMENTS[tile.element];
    const phaseLabel = PHASE_LABELS[game.phase] || game.phase;

    let bodyHtml = '';

    if (player.isAI && game.phase !== P.GAME_OVER) {
      bodyHtml =
        '<div class="ai-thinking"><span class="ai-spinner"></span>🤖 <strong>' + player.name +
          '</strong> 正在思考…</div>' +
        '<div class="console-hint">当前阶段：' + phaseLabel + ' · 电脑玩家会自动完成操作</div>';
    } else if (game.phase === P.ROLL) {
      bodyHtml =
        '<div class="console-hint">当前位于 <strong style="color:' +
          (tile.type === 'normal' ? tileElement.hex : '#c084fc') + ';">#' + tile.index +
          '（' + tileTypeLabel(tile) + '）</strong></div>' +
        '<button class="btn btn-primary btn-big" onclick="MonopolyUI.rollDice()">🎲 掷骰子</button>';
    } else if (game.phase === P.SELECT) {
      const diceCards = game.dice.map(function (value, index) {
        const selected = game.selectedOptions.indexOf(index) !== -1;
        return '<div class="pick-card' + (selected ? ' selected' : '') +
          '" onclick="MonopolyUI.toggleOption(' + index + ')">' +
          diceDots(value) + '<div class="pick-label">骰子 ' + (index + 1) + '</div></div>';
      }).join('');

      const hasAction = game.selectedOptions.indexOf('action') !== -1;
      const hasBoots = game.selectedOptions.indexOf('boots') !== -1;

      let bootsCard = '';
      if (player.magicCards.indexOf('boots') !== -1) {
        bootsCard = '<div class="pick-card boots-option-card' + (hasBoots ? ' selected' : '') +
          '" onclick="MonopolyUI.toggleOption(\'boots\')">' +
          '<div class="dice-num" style="font-size:22px;">👢</div>' +
          '<div class="pick-label" style="color:#6ee7b7;">风行之靴</div></div>';
      }

      const steps = hasBoots ? 0 : E.selectedSteps(game);
      const stepText = hasBoots ? '⚡ 传送到地图任意一格' : '总步数：' + steps + ' 步';

      bodyHtml =
        '<div class="dice-action-row">' + diceCards +
          '<div class="pick-card action-option-card' + (hasAction ? ' selected' : '') +
            '" onclick="MonopolyUI.toggleOption(\'action\')">' +
            '<div class="dice-num" style="font-size:22px;">⚡</div>' +
            '<div class="pick-label" style="color:#e9d5ff;">行动</div></div>' +
          bootsCard +
        '</div>' +
        '<div class="steps-display" style="' + (hasBoots ? 'color:#34d399' : '') + '">' + stepText + '</div>' +
        '<div class="select-footer">已选 ' + game.selectedOptions.length + ' / ' + player.speed +
          ' 项<button class="btn btn-success" ' +
          (game.selectedOptions.length !== player.speed ? 'disabled' : '') +
          ' onclick="MonopolyUI.confirmMove()">确认</button></div>';
    } else if (game.phase === P.TARGETING) {
      bodyHtml =
        '<div class="console-hint" style="color:#34d399;font-weight:700;font-size:15px;">💫 传送准备就绪</div>' +
        '<div class="console-hint">请直接点击棋盘上任意一个格子进行传送。</div>';
    } else if (game.phase === P.MOVING) {
      bodyHtml = '<div class="moving-text">棋子移动中…</div>';
    } else if (game.phase === P.ACTION) {
      let buttons = '';

      if (tile.type === 'normal') {
        const isEmpty = !tile.building;
        const isOwn = tile.building && tile.building.owner === player.id;
        const ownLevel = isOwn ? tile.building.level : 0;
        const buildCost = ownLevel + 1;

        if (isEmpty || isOwn) {
          buttons += '<button class="action-choice-btn" ' +
            (player.elements[tile.element] < buildCost ? 'disabled' : '') +
            ' onclick="MonopolyUI.build()">' +
            '<div class="action-choice-title">🏗️ ' + (isEmpty ? '建造 Lv.1' : '升级建筑') + '</div>' +
            '<div class="action-choice-desc">消耗 <strong style="color:#f8fafc;">' + buildCost +
              '</strong> 个[' + elementName(tile.element) + ']<br/>' +
              (isEmpty ? '占领空地' : '升至 Lv.' + (ownLevel + 1)) + '</div></button>';
        }
        buttons +=
          '<button class="action-choice-btn" onclick="MonopolyUI.pray()">' +
            '<div class="action-choice-title">🙏 祈祷</div>' +
            '<div class="action-choice-desc">选择 1 个元素<br/>（4 选 1）</div></button>' +
          '<button class="action-choice-btn" onclick="MonopolyUI.extract()">' +
            '<div class="action-choice-title">⛏️ 提取</div>' +
            '<div class="action-choice-desc">获得 2 个[' + elementName(tile.element) + ']' +
              (isOwn ? '<br/>建筑 Lv.' + ownLevel + ' 额外加成' : '') + '</div></button>';
      } else if (tile.type === 'wasteland') {
        buttons +=
          '<button class="action-choice-btn" onclick="MonopolyUI.pray()">' +
            '<div class="action-choice-title">🙏 祈祷</div>' +
            '<div class="action-choice-desc">选择 1 个元素（4 选 1）</div></button>';
      } else if (tile.type === 'chaos') {
        buttons +=
          '<button class="action-choice-btn chaos-choice" onclick="MonopolyUI.drawChaos()">' +
            '<div class="action-choice-title">🎴 抽取混沌卡</div>' +
            '<div class="action-choice-desc">随机 1 张<br/>立即生效</div></button>' +
          '<button class="action-choice-btn" onclick="MonopolyUI.pray()">' +
            '<div class="action-choice-title">🙏 祈祷</div>' +
            '<div class="action-choice-desc">选择 1 个元素（4 选 1）</div></button>';
      } else if (tile.type === 'magic') {
        const hasAll = R.ELEMENT_KEYS.every(function (key) { return player.elements[key] >= 1; });
        buttons +=
          '<button class="action-choice-btn" onclick="MonopolyUI.pray()">' +
            '<div class="action-choice-title">🙏 祈祷</div>' +
            '<div class="action-choice-desc">选择 1 个元素（4 选 1）</div></button>' +
          '<button class="action-choice-btn" style="border-color:#a855f7;" ' +
            (hasAll ? '' : 'disabled ') + 'onclick="MonopolyUI.alchemy()">' +
            '<div class="action-choice-title">🔮 炼成</div>' +
            '<div class="action-choice-desc">消耗四元素各 1 个<br/>随机获得 1 张魔法卡</div></button>';
      }

      bodyHtml =
        '<div class="console-hint">行动时间：<strong style="color:' +
          (tile.type === 'normal' ? tileElement.hex : '#c084fc') + ';">#' + tile.index +
          ' [' + tileTypeLabel(tile) + ']</strong></div>' +
        '<div class="action-choices">' + buttons + '</div>' +
        '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.skipAction()">跳过行动</button>';
    } else if (game.phase === P.PRAY_CHOOSE) {
      const elementButtons = R.ELEMENT_KEYS.map(function (key) {
        const info = R.ELEMENTS[key];
        return '<button class="pray-pick elem-' + key + '" onclick="MonopolyUI.choosePrayElement(\'' + key + '\')">' +
          '<span class="pray-icon">' + info.icon + '</span>' +
          '<span class="pray-name">' + info.name + '</span>' +
          '<span class="pray-count">×' + player.elements[key] + '</span></button>';
      }).join('');

      bodyHtml =
        '<div class="console-hint" style="font-size:14px;color:#f8fafc;">🙏 祈祷：选择 1 个元素</div>' +
        '<div class="pray-row">' + elementButtons + '</div>' +
        '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.cancelPray()">取消</button>';
    } else if (game.phase === P.BATTLE_PROMPT) {
      const enemies = E.getEnemiesOnTile(game, player);
      const enemyButtons = enemies.map(function (enemy) {
        return '<button class="btn btn-danger" onclick="MonopolyUI.startBattle(' + enemy.id + ')">' +
          '⚔️ 对 ' + enemy.name + '（❤️' + enemy.hp + '）发起战斗</button>';
      }).join('');

      bodyHtml =
        '<div class="battle-box">' +
          '<div class="battle-title">遭遇其他玩家！可以发起战斗：</div>' +
          '<div class="battle-buttons">' + enemyButtons + '</div>' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.skipBattle()">不发起战斗</button>' +
        '</div>';
    } else if (game.phase === P.BATTLE_SHIELD_PROMPT) {
      const defender = game.players[game.battle.defenderId];
      bodyHtml =
        '<div class="battle-box">' +
          '<div class="battle-title" style="color:#6ee7b7;">🛡️ 防守方 ' + defender.name + ' 持有【战神之盾】！</div>' +
          '<div class="console-hint">是否使用战神之盾直接结束战斗并免受伤害？</div>' +
          '<div class="battle-buttons">' +
            '<button class="btn btn-success" onclick="MonopolyUI.useShield()">使用战神之盾</button>' +
            '<button class="btn btn-ghost" onclick="MonopolyUI.declineShield()">保留不用</button>' +
          '</div>' +
        '</div>';
    } else if (game.phase === P.BATTLE_A_PICK || game.phase === P.BATTLE_B_PICK ||
               game.phase === P.BATTLE_RESULT) {
      bodyHtml = renderBattleBody();
    } else if (game.phase === P.TURN_END) {
      if (!player.alive) {
        bodyHtml = '<div class="console-hint" style="color:#fca5a5;">💀 你已出局，本回合结束。</div>' +
          '<button class="btn btn-warning btn-big" onclick="MonopolyUI.endTurn()">结束回合 ➔</button>';
      } else {
        bodyHtml = '<div class="console-hint">' + player.name + ' 的本回合操作已完成。</div>' +
          '<button class="btn btn-warning btn-big" onclick="MonopolyUI.endTurn()">结束回合 ➔</button>';
      }
    } else if (game.phase === P.GAME_OVER) {
      const winner = game.winnerId === null ? null : game.players[game.winnerId];
      bodyHtml =
        '<div class="gameover-box">' +
          '<div class="gameover-title">🏆 ' + (winner ? winner.name : '无人') + ' 获得最终胜利！</div>' +
          '<button class="btn btn-primary" onclick="MonopolyUI.newGame()">重新开始游戏</button>' +
        '</div>';
    }

    const logsHtml = game.logs.map(function (line) {
      return '<div class="log-entry">' + line + '</div>';
    }).join('');

    consoleEl.innerHTML =
      '<div class="console-header">' +
        '<div class="console-title">' +
          '<span style="color:' + playerElement.hex + ';">● ' + player.name + '</span>' +
          '<span class="phase-pill">' + phaseLabel + '</span>' +
          '<span class="round-pill">' + (game.mode === 'ai' ? '人机' : '同屏') + ' · 第 ' + game.round + ' 轮</span>' +
        '</div>' +
        '<div class="console-tools">' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.showRules()">规则</button>' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.saveGame(true)">存档</button>' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.loadGame()">读档</button>' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.restart()">重置</button>' +
        '</div>' +
      '</div>' +
      renderBackpack(player) +
      '<div class="console-body">' + bodyHtml + '</div>' +
      '<div class="log-box">' + logsHtml + '</div>';
  }

  function renderBattleBody() {
    const battle = game.battle;
    const attacker = game.players[battle.attackerId];
    const defender = game.players[battle.defenderId];

    const versus =
      '<div class="battle-versus">' +
        '<span style="color:' + R.ELEMENTS[attacker.element].hex + ';">⚔️ 进攻：' +
          attacker.name + '（❤️' + attacker.hp + '）</span>' +
        '<span>VS</span>' +
        '<span style="color:' + R.ELEMENTS[defender.element].hex + ';">🛡️ 防守：' +
          defender.name + '（❤️' + defender.hp + '）</span>' +
      '</div>';

    let stage = '';

    if (game.phase === P.BATTLE_A_PICK) {
      const cardsA = battle.reserveA.map(function (key, index) {
        const selected = battle.selectedA.indexOf(index) !== -1;
        return '<button class="reserve-card elem-' + key + (selected ? ' selected' : '') +
          '" onclick="MonopolyUI.toggleBattleSelectA(' + index + ')">' +
          R.ELEMENTS[key].icon + ' ' + R.ELEMENTS[key].name + '</button>';
      }).join('');
      const hiddenB = battle.reserveB.map(function () {
        return '<div class="reserve-card facedown">🂠 战备</div>';
      }).join('');

      stage =
        '<div class="console-hint" style="color:#93c5fd;">请 <strong>' + attacker.name +
          '</strong> 选择任意张元素出牌（点击选中 / 取消）：</div>' +
        '<div class="reserve-cards">' + cardsA + '</div>' +
        '<button class="btn btn-danger" onclick="MonopolyUI.confirmAttackA()">⚔️ 确认攻击 / 放弃攻击</button>' +
        '<div class="console-hint" style="margin-top:8px;">防守方 ' + defender.name +
          ' 的战备：</div>' +
        '<div class="reserve-cards">' + hiddenB + '</div>';
    } else if (game.phase === P.BATTLE_B_PICK) {
      const playedA = battle.playedA.map(function (key) {
        return '<span class="elem-chip elem-' + key + '">' + R.ELEMENTS[key].icon + ' ' +
          R.ELEMENTS[key].name + '</span>';
      }).join('');
      const cardsB = battle.reserveB.map(function (key, index) {
        const selected = battle.selectedB.indexOf(index) !== -1;
        return '<button class="reserve-card elem-' + key + (selected ? ' selected' : '') +
          '" onclick="MonopolyUI.toggleBattleSelectB(' + index + ')">' +
          R.ELEMENTS[key].icon + ' ' + R.ELEMENTS[key].name + '</button>';
      }).join('');

      stage =
        '<div class="clash-stage"><span>' + attacker.name + ' 打出了：</span>' +
          '<div class="chip-row">' + playedA + '</div></div>' +
        '<div class="console-hint" style="color:#fde047;">请 <strong>' + defender.name +
          '</strong> 选择完全相同的元素进行防御：</div>' +
        '<div class="reserve-cards">' + cardsB + '</div>' +
        '<div class="battle-buttons">' +
          '<button class="btn btn-success" ' + (E.canDefend(game) ? '' : 'disabled') +
            ' onclick="MonopolyUI.confirmDefenseB()">🛡️ 确认防御</button>' +
          '<button class="btn btn-ghost" onclick="MonopolyUI.giveUpDefenseB()">放弃防御（-1 生命）</button>' +
        '</div>';
    } else if (game.phase === P.BATTLE_RESULT) {
      const playedA = battle.playedA.map(function (key) {
        return '<span class="elem-chip elem-' + key + '">' + R.ELEMENTS[key].icon + ' ' +
          R.ELEMENTS[key].name + '</span>';
      }).join('');
      const playedB = battle.playedB.map(function (key) {
        return '<span class="elem-chip elem-' + key + '">' + R.ELEMENTS[key].icon + ' ' +
          R.ELEMENTS[key].name + '</span>';
      }).join('');

      const clash = (battle.playedA.length > 0 || battle.playedB.length > 0)
        ? '<div class="clash-stage"><div class="chip-row">' + (playedA || '放弃出牌') +
            '</div><span class="vs-mark">VS</span><div class="chip-row">' +
            (playedB || '未出牌') + '</div></div>'
        : '';

      stage = clash +
        '<div class="battle-message">' + battle.lastOutcome.message + '</div>' +
        '<button class="btn btn-primary" onclick="MonopolyUI.finishBattle()">结束战斗</button>';
    }

    return '<div class="battle-box">' + versus + stage + '</div>';
  }

  function renderAll() {
    renderHUDs();
    renderBoard();
  }

  // ---------------------------------------------------------------- 规则面板

  function showRules() {
    const modal = $('rules-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
  }

  function hideRules() {
    const modal = $('rules-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
  }

  // ---------------------------------------------------------------- 对外 API（给 inline onclick 用）

  const UI = {
    start: start,
    startGame: startGame,
    continueGame: continueGame,
    newGame: newGame,
    restart: restart,
    saveGame: saveGame,
    loadGame: loadGame,
    closePrivacy: closePrivacy,
    showRules: showRules,
    hideRules: hideRules,
    // 调试 / 自动化测试用：拿到当前状态并强制重绘。
    getState: function () { return game; },
    render: function () { renderAll(); },
    useCard: function (index) {
      if (!canHumanAct()) return;
      const result = E.useCard(game, index);
      if (!result.ok) {
        toast(result.reason || '现在不能使用');
        return;
      }
      renderAll();
      persist();
    },
    rollDice: function () { act(E.rollDice); },
    toggleOption: function (option) {
      if (!canHumanAct()) return;
      if (E.toggleOption(game, option)) renderConsole();
    },
    confirmMove: confirmMove,
    tileClick: function (index) {
      if (!canHumanAct()) return;
      if (E.teleport(game, index)) {
        renderAll();
        persist();
        maybeShowBattlePrivacy();
      }
    },
    build: function () { act(E.build); },
    pray: function () { act(E.pray); },
    choosePrayElement: function (element) {
      if (!canHumanAct()) return;
      if (!E.choosePrayElement(game, element)) return;
      renderAll();
      persist();
      scheduleAI(300);
    },
    cancelPray: function () {
      if (!canHumanAct()) return;
      if (!E.cancelPray(game)) return;
      renderAll();
      persist();
    },
    drawChaos: function () {
      if (!canHumanAct()) return;
      const result = E.drawChaosCard(game);
      if (!result || result.ok === false) return;
      if (result.card) toast('混沌卡：' + result.card.name + ' · ' + result.card.desc);
      renderAll();
      persist();
      scheduleAI(300);
    },
    extract: function () { act(E.extract); },
    alchemy: function () { act(E.alchemy); },
    skipAction: function () { act(E.skipAction); },
    startBattle: function (defenderId) {
      if (!canHumanAct()) return;
      if (!E.startBattle(game, defenderId)) return;
      renderAll();
      persist();
      maybeShowBattlePrivacy();
      scheduleAI(500);
    },
    useShield: function () {
      if (!canHumanAct()) return;
      if (!E.useShieldInBattle(game)) return;
      renderAll();
      persist();
      scheduleAI(500);
    },
    declineShield: function () {
      if (!canHumanAct()) return;
      if (!E.declineShield(game)) return;
      renderAll();
      persist();
      maybeShowBattlePrivacy();
      scheduleAI(500);
    },
    skipBattle: function () { act(E.skipBattle); },
    toggleBattleSelectA: function (index) {
      if (!canHumanAct()) return;
      if (E.toggleBattleSelectA(game, index)) renderConsole();
    },
    toggleBattleSelectB: function (index) {
      if (!canHumanAct()) return;
      if (E.toggleBattleSelectB(game, index)) renderConsole();
    },
    confirmAttackA: function () {
      if (!canHumanAct()) return;
      if (!E.confirmAttackA(game)) return;
      renderAll();
      persist();
      maybeShowBattlePrivacy();
      scheduleAI(500);
    },
    confirmDefenseB: function () {
      if (!canHumanAct()) return;
      if (!E.confirmDefenseB(game)) return;
      renderAll();
      persist();
      scheduleAI(500);
    },
    giveUpDefenseB: function () {
      if (!canHumanAct()) return;
      if (!E.giveUpDefenseB(game)) return;
      renderAll();
      persist();
      scheduleAI(500);
    },
    finishBattle: function () {
      if (!canHumanAct()) return;
      if (!E.finishBattlePhase(game)) return;
      renderAll();
      persist();
      scheduleAI(400);
    },
    endTurn: function () { act(E.endTurn); }
  };

  root.MonopolyUI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
