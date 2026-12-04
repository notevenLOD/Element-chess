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

  const SAVE_KEY = 'elemental-monopoly-save-v3';
  const AI_DELAY = 450;

  let game = null;
  let animationToken = 0;
  let toastTimer = null;
  let aiTimer = null;
  let aiBusy = false;
  let startOpen = true;
  let battleDrag = null;
  let lastBattleKey = null;
  let overviewMode = false;
  let selectedFaction = 'fire';
  let boardRotationZ = -7;
  let boardScale = 1;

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

  function $(id) { return document.getElementById(id); }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function isCompactLandscape() {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
  }
  function clearCardLayer() {
    const layer = $('card-layer');
    if (layer) layer.innerHTML = '';
  }

  // ---------------------------------------------------------------- 启动 / 模式 / 重置

  function start() {
    game = E.createGame({ mode: 'ai' });
    renderAll();
    bindGlobalKeys();
    bindBoardRotation();
    showStartScreen();
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('beforeunload', function () { persist(); });
      window.addEventListener('resize', function () {
        if (!game) return;
        if (isCompactLandscape() && boardScale === 1) boardScale = 1.55;
        else if (!isCompactLandscape() && boardScale === 1.55) boardScale = 1;
        if (!overviewMode) renderBoard();
      });
    }
  }

  function chooseFaction(element) {
    if (R.ELEMENT_KEYS.indexOf(element) === -1) return;
    selectedFaction = element;
    const buttons = document.querySelectorAll('.faction-pick');
    for (let i = 0; i < buttons.length; i += 1) {
      buttons[i].classList.toggle('selected', buttons[i].getAttribute('data-element') === element);
    }
  }

  function startGame(playerElement) {
    if (R.ELEMENT_KEYS.indexOf(playerElement) !== -1) selectedFaction = playerElement;
    animationToken += 1;
    clearAITimer();
    clearCardLayer();
    hideRules();
    hideStartScreen();

    game = E.createGame({ mode: 'ai', playerElement: selectedFaction });
    overviewMode = false;
    boardRotationZ = -7;
    boardScale = isCompactLandscape() ? 1.55 : 1;
    startOpen = false;
    renderAll();
    saveGame(false);
    toast('人机对战开始：你使用' + R.ELEMENTS[selectedFaction].name + '元素阵营，对抗三位电脑玩家');
    scheduleAI(900);
  }

  function newGame() {
    startGame();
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
    clearCardLayer();
    overviewMode = false;
    refreshSaveInfo();
    chooseFaction(selectedFaction);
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
    hideStartScreen();
    game = entry.game;
    overviewMode = false;
    boardRotationZ = -7;
    boardScale = isCompactLandscape() ? 1.55 : 1;
    startOpen = false;
    renderAll();
    toast('已继续上次进度');
    scheduleAI(900);
  }

  function bindGlobalKeys() {
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        hideRules();
        overviewMode = false;
        if (game) {
          renderBoard();
          renderToggle();
        }
      }
    });
  }

  function clampRotation(value) {
    return Math.max(-32, Math.min(32, value));
  }

  function currentLocalPlayer() {
    return game ? (game.players[game.localPlayerId] || game.players[0]) : null;
  }

  function applyBoardRotation() {
    const boardEl = $('board');
    if (!boardEl) return;
    if (boardEl.style && typeof boardEl.style.setProperty === 'function') {
      boardEl.style.setProperty('--board-z', boardRotationZ.toFixed(1) + 'deg');
    }
    const handle = $('board-rotate');
    if (handle) {
      handle.textContent = isCompactLandscape()
        ? '↔ ' + Math.round(boardRotationZ) + '°'
        : '↔ 旋转 ' + Math.round(boardRotationZ) + '°';
    }
  }

  function clampScale(value) {
    return Math.max(0.75, Math.min(2.2, value));
  }

  function applyBoardScale() {
    const boardEl = $('board');
    if (boardEl && boardEl.style && typeof boardEl.style.setProperty === 'function') {
      boardEl.style.setProperty('--board-scale', boardScale.toFixed(2));
    }
    const label = $('board-zoom-label');
    if (label) label.textContent = Math.round(boardScale * 100) + '%';
  }

  function setBoardScale(value, updateTokens) {
    boardScale = clampScale(value);
    applyBoardScale();
    if (updateTokens && game && !overviewMode) {
      const me = currentLocalPlayer();
      if (me) {
        recenterBoard(me);
        renderTokenLayer(me);
      }
    }
  }

  function recenterBoard(me) {
    const boardEl = $('board');
    if (!boardEl || overviewMode) return;
    if (boardEl.style) {
      boardEl.style.left = '0px';
      boardEl.style.top = '0px';
    }
    if (boardScale <= 1.01 || !boardEl.querySelector) return;

    const tileEl = boardEl.querySelector('[data-index="' + me.pos + '"]');
    if (!tileEl) return;
    const tileRect = tileEl.getBoundingClientRect();
    const tableRect = boardEl.parentElement.getBoundingClientRect();
    const dx = tableRect.left + tableRect.width / 2 - (tileRect.left + tileRect.width / 2);
    const dy = tableRect.top + tableRect.height / 2 - (tileRect.top + tileRect.height / 2);
    boardEl.style.left = dx.toFixed(1) + 'px';
    boardEl.style.top = dy.toFixed(1) + 'px';
  }

  function zoomBoard(delta) {
    if (overviewMode) return;
    setBoardScale(boardScale + delta, true);
  }

  function fitBoard() {
    if (overviewMode) return;
    setBoardScale(1, true);
  }

  function focusBoard() {
    if (overviewMode) return;
    setBoardScale(1.65, true);
  }

  function setBoardRotation(value, updateTokens) {
    boardRotationZ = clampRotation(value);
    applyBoardRotation();
    if (updateTokens && game && !overviewMode) {
      const me = currentLocalPlayer();
      if (me) renderTokenLayer(me);
    }
  }

  function bindBoardRotation() {
    const boardEl = $('board');
    const handle = $('board-rotate');
    if (!boardEl || !handle || typeof boardEl.addEventListener !== 'function') return;

    let drag = null;

    function beginDrag(event) {
      if (overviewMode) return;
      if (event.button !== undefined && event.button !== 0) return;
      drag = { x: event.clientX, z: boardRotationZ };
      handle.classList.add('dragging');
      document.body.classList.add('rotating-board');
      if (event.preventDefault) event.preventDefault();
      window.addEventListener('pointermove', moveDrag);
      window.addEventListener('pointerup', endDrag, { once: true });
    }

    function moveDrag(event) {
      if (!drag) return;
      const dx = event.clientX - drag.x;
      setBoardRotation(drag.z + dx * 0.16, true);
    }

    function endDrag() {
      drag = null;
      handle.classList.remove('dragging');
      document.body.classList.remove('rotating-board');
      window.removeEventListener('pointermove', moveDrag);
    }

    handle.addEventListener('pointerdown', beginDrag);
    boardEl.addEventListener('pointerdown', function (event) {
      const target = event.target;
      const isBackground = target === boardEl ||
        (target && target.classList && target.classList.contains('empty-cell'));
      if (isBackground) beginDrag(event);
    });
    boardEl.addEventListener('wheel', function (event) {
      if (overviewMode) return;
      event.preventDefault();
      setBoardScale(boardScale + (event.deltaY < 0 ? 0.08 : -0.08), true);
    }, { passive: false });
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
    const modeText = '人机';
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
    hideStartScreen();
    game = entry.game;
    startOpen = false;
    renderAll();
    toast('已读取存档');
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
    if (!game || startOpen) return false;
    if (game.phase === P.GAME_OVER) return false;
    const player = actorForPhase();
    return !!player && player.alive && player.controller === 'human';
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
      renderFrames();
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
    if (!game || startOpen) return false;
    if (game.phase === P.GAME_OVER) return false;
    const player = actorForPhase();
    return !!player && player.alive && player.controller === 'ai';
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
        const result = typeof fn === 'function' ? fn(game) : false;
        if (!result) {
          E.skipAction(game);
        } else if (result.card) {
          playDrawAnimation(result.card, decision.action === 'alchemy' ? 'magic' : 'chaos');
        }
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

  // ---------------------------------------------------------------- 渲染：牌桌外围

  function heartsFor(player) {
    let hearts = '';
    for (let h = 0; h < player.maxHp; h += 1) hearts += h < player.hp ? '❤️' : '🖤';
    return hearts;
  }

  function diceCount(player) {
    return R.RULES.DICE_COUNT + (player.buffs.extraDice || 0);
  }

  function characterCard(player) {
    const info = R.ELEMENTS[player.element];
    return '<div class="character-card" style="--char-color:' + info.hex + ';">' +
      '<div class="character-art"><span class="char-glyph">' + info.icon + '</span>' +
      '<span class="char-label">CHARACTER</span></div>' +
      '<div class="character-name">' + player.name + '</div></div>';
  }

  function cardFace(kind, cardId, extraClass, action) {
    const card = kind === 'magic' ? R.MAGIC_CARDS[cardId] : R.CHAOS_CARDS[cardId];
    if (!card) return '';
    const click = action ? ' onclick="' + action + '"' : '';
    return '<div class="game-card ' + kind + ' ' + (extraClass || '') +
      '" title="' + card.name + ' · ' + card.desc + '"' + click + '>' +
      '<div class="card-art">' + card.icon + '</div>' +
      '<div class="card-name">' + card.name + '</div>' +
      '<div class="card-desc">' + card.desc + '</div></div>';
  }

  function elementCard(key, count, extraClass) {
    const info = R.ELEMENTS[key];
    return '<div class="game-card element elem-' + key + ' ' + (extraClass || '') + '">' +
      '<div class="card-art">' + info.icon + '</div>' +
      '<div class="card-name">' + info.name + '元素</div>' +
      '<span class="count-badge">×' + count + '</span></div>';
  }

  function cardBack(kind, extraClass) {
    const tone = kind === 'magic' ? 'magic' : (kind === 'chaos' ? 'chaos' : 'element');
    return '<div class="game-card card-back ' + tone + ' ' + (extraClass || '') +
      '" data-kind="' + kind + '"></div>';
  }

  function renderTopbar() {
    const el = $('top-meta');
    if (!el) return;
    const actor = actorForPhase() || E.currentPlayer(game);
    const phaseLabel = PHASE_LABELS[game.phase] || game.phase;

    el.innerHTML =
      '<span class="top-pill">' + (game.mode === 'online' ? '联机' : '人机对战') + '</span>' +
      '<span class="top-pill">第 ' + game.round + ' 轮</span>' +
      '<span class="top-pill phase">' + phaseLabel + '</span>' +
      (actor ? '<span class="top-pill turn">● ' + actor.name +
        (actor.controller === 'ai' ? ' · AI' : '') + '</span>' : '');
  }

  function renderOpponents() {
    const container = $('opponents');
    if (!container) return;

    container.innerHTML = game.players.filter(function (player) {
      return player.id !== game.localPlayerId;
    }).map(function (player) {
      const isTurn = player.id === game.currentPlayerIdx && game.phase !== P.GAME_OVER;
      const elemChips = R.ELEMENT_KEYS.map(function (key) {
        return '<span class="opp-elem elem-' + key + '">' + R.ELEMENTS[key].icon +
          player.elements[key] + '</span>';
      }).join('');

      return '<div class="opponent ' + (isTurn ? 'active' : '') +
        (player.alive ? '' : ' eliminated') + '">' +
        characterCard(player) +
        '<div class="opp-stats">' +
          '<span class="hearts">' + heartsFor(player) + '</span>' +
          '<span>⚡' + player.speed + '</span>' +
          '<span>🎲' + diceCount(player) + '</span>' +
        '</div>' +
        '<div class="opp-elems">' + elemChips + '</div>' +
      '</div>';
    }).join('');
  }

  function renderOwnPanel() {
    const container = $('own-summary');
    if (!container) return;
    const player = game.players[game.localPlayerId];
    if (!player) { container.innerHTML = ''; return; }

    const elementsHtml = R.ELEMENT_KEYS.map(function (key) {
      return elementCard(key, player.elements[key]);
    }).join('');

    const magicHtml = player.magicCards.length
      ? player.magicCards.map(function (cardId, index) {
          return cardFace('magic', cardId, 'hand-card', 'MonopolyUI.useCard(' + index + ')');
        }).join('')
      : '<span class="empty-hand">暂无魔法卡</span>';

    container.innerHTML =
      '<div class="own-character">' + characterCard(player) + '</div>' +
      '<div class="own-stats">' +
        '<div class="own-name">' + player.name + (player.alive ? '' : ' · 已出局') + '</div>' +
        '<div class="own-stat-line"><span class="hearts">' + heartsFor(player) + '</span></div>' +
        '<div class="own-stat-line"><span class="stat-chip">速度 ' + player.speed + '</span>' +
          '<span class="stat-chip">骰子 ' + diceCount(player) + '</span></div>' +
        '<div class="own-stat-line"><span class="stat-chip">位置 #' + player.pos + '</span></div>' +
      '</div>' +
      '<div class="own-collection">' +
        '<div class="collect-row"><span class="collect-label">元素</span>' +
          '<div class="element-row">' + elementsHtml + '</div></div>' +
        '<div class="collect-row"><span class="collect-label">魔法手牌</span>' +
          '<div class="magic-hand">' + magicHtml + '</div></div>' +
      '</div>' +
      '<div class="own-decks">' +
        '<div class="deck-pile" data-deck="magic">' + cardBack('magic') +
          '<span class="deck-count">' + game.decks.magic.length + '</span>' +
          '<span class="deck-label">魔法牌堆</span></div>' +
        '<div class="deck-pile" data-deck="chaos">' + cardBack('chaos') +
          '<span class="deck-count">' + game.decks.chaos.length + '</span>' +
          '<span class="deck-label">混沌牌堆</span></div>' +
      '</div>';
  }

  function renderLog() {
    const list = $('log-list');
    const count = $('log-count');
    if (!list) return;
    list.innerHTML = game.logs.map(function (line) {
      return '<div class="log-entry">' + line + '</div>';
    }).join('');
    if (count) count.textContent = game.logs.length + ' 条';
  }

  function renderFrames() {
    renderTopbar();
    renderOpponents();
    renderOwnPanel();
    renderLog();
  }

  // ---------------------------------------------------------------- 渲染：棋盘

  function getGridPosition(index) {
    if (index >= 0 && index <= 9) return { row: 11, col: 11 - index };
    if (index >= 10 && index <= 19) return { row: 11 - (index - 10), col: 1 };
    if (index >= 20 && index <= 29) return { row: 1, col: 1 + (index - 20) };
    return { row: 1 + (index - 30), col: 11 };
  }

  function pixelHouse(owner) {
    const color = owner ? R.ELEMENTS[owner.element].hex : '#64748b';
    return '<div class="building-token" style="--owner:' + color + ';">' +
      '<svg class="building-svg" viewBox="0 0 18 16" shape-rendering="crispEdges" aria-hidden="true">' +
        '<rect x="2" y="7" width="14" height="8" fill="#cbd5e1"/>' +
        '<rect x="1" y="4" width="16" height="4" fill="var(--owner)"/>' +
        '<rect x="4" y="1" width="10" height="4" fill="var(--owner)"/>' +
        '<rect x="7" y="2" width="4" height="3" fill="#0f172a"/>' +
        '<rect x="6" y="10" width="3" height="5" fill="#1e293b"/>' +
        '<rect x="11" y="9" width="3" height="3" fill="#7dd3fc"/>' +
        '<rect x="2" y="14" width="14" height="1" fill="#0f172a"/>' +
      '</svg>' +
      '<span class="building-level">Lv.' + (owner ? owner.level || 1 : 1) + '</span>' +
    '</div>';
  }

  function pawnToken(player) {
    return '<div class="pawn-token" style="--pawn:' + R.ELEMENTS[player.element].hex + ';" title="' + player.name + '">' +
      '<span class="pawn-head"></span><span class="pawn-body"></span></div>';
  }

  function tileMarkup(tile, row, col, clickable, options) {
    const opts = options || {};
    const elementInfo = R.ELEMENTS[tile.element] || R.ELEMENTS.none;
    const tileIcon = tile.type === 'chaos' ? '🎴' : elementInfo.icon;
    const isCorner = R.isCornerTile(tile.index);
    const activePlayer = E.currentPlayer(game);
    const isCurrent = activePlayer && activePlayer.pos === tile.index;
    const isTargeting = clickable && game.phase === P.TARGETING;
    const pawnsHere = game.players.filter(function (p) {
      return p.alive && p.pos === tile.index;
    });
    let pawnsHtml;
    if (opts.hideTokens) {
      pawnsHtml = '';
    } else if (opts.billboards) {
      pawnsHtml = pawnsHere.filter(function (p) { return p.id !== game.localPlayerId; })
        .map(pawnToken).join('');
    } else {
      pawnsHtml = pawnsHere.map(function (p) {
        return '<span class="pawn ' + (p.id === game.currentPlayerIdx ? 'active-pawn' : '') +
          (p.id === game.localPlayerId ? ' local-pawn' : '') +
          '" style="background:' + R.ELEMENTS[p.element].hex + ';" title="' + p.name + '"></span>';
      }).join('');
    }

    let buildingHtml = '';
    if (!opts.hideTokens && tile.type === 'normal' && tile.building) {
      const owner = playerById(tile.building.owner);
      if (opts.billboards && owner) {
        buildingHtml = pixelHouse({ element: owner.element, level: tile.building.level });
      } else {
        const color = owner ? R.ELEMENTS[owner.element].hex : '#64748b';
        buildingHtml = '<div class="tile-building" style="background:' + color +
          ';" data-level="' + tile.building.level + '" title="' + (owner ? owner.name : '') +
          ' 的领地 · Lv.' + tile.building.level + '">🏰 <b>Lv.' + tile.building.level + '</b></div>';
      }
    }

    const click = isTargeting
      ? ' onclick="MonopolyUI.tileClick(' + tile.index + ')" role="button" tabindex="0"'
      : '';

    const style = opts.style !== undefined ? opts.style : ('grid-row:' + row + '; grid-column:' + col + ';');

    return '<div class="tile ' + tile.type + ' ' + tile.element + (isCorner ? ' corner' : '') +
      (isCurrent ? ' current-highlight' : '') + (isTargeting ? ' targeting-cursor' : '') +
      (opts.className ? ' ' + opts.className : '') +
      '" data-index="' + tile.index + '" style="' + style + '"' + click + '>' +
      '<div class="tile-top"><span class="tile-idx">#' + tile.index + '</span><span>' + tileIcon + '</span></div>' +
      buildingHtml +
      '<div class="pawns-grid">' + pawnsHtml + '</div>' +
    '</div>';
  }

  function pixelHero(element) {
    const color = R.ELEMENTS[element].hex;
    return '<div class="pixel-hero" style="--hero:' + color + ';">' +
      '<div class="pixel-billboard">' +
        '<div class="pixel-shadow"></div>' +
        '<span class="pixel-tag">你</span>' +
        '<svg class="pixel-svg" viewBox="0 0 16 22" shape-rendering="crispEdges" aria-hidden="true">' +
          '<rect x="4" y="3" width="8" height="2" fill="var(--hero)"/>' +
          '<rect x="5" y="1" width="6" height="2" fill="var(--hero)"/>' +
          '<rect x="4" y="4" width="2" height="4" fill="#3b2418"/>' +
          '<rect x="10" y="4" width="2" height="4" fill="#3b2418"/>' +
          '<rect x="5" y="4" width="6" height="4" fill="#f0c49b"/>' +
          '<rect x="6" y="5" width="1" height="1" fill="#111827"/>' +
          '<rect x="9" y="5" width="1" height="1" fill="#111827"/>' +
          '<rect x="4" y="8" width="8" height="7" fill="var(--hero)"/>' +
          '<rect x="3" y="9" width="2" height="6" fill="var(--hero)"/>' +
          '<rect x="11" y="9" width="2" height="6" fill="var(--hero)"/>' +
          '<rect x="4" y="12" width="8" height="1" fill="#1f2937"/>' +
          '<rect x="5" y="15" width="2" height="4" fill="#334155"/>' +
          '<rect x="9" y="15" width="2" height="4" fill="#334155"/>' +
          '<rect x="5" y="19" width="2" height="2" fill="#0f172a"/>' +
          '<rect x="9" y="19" width="2" height="2" fill="#0f172a"/>' +
          '<rect x="13" y="6" width="1" height="14" fill="#92400e"/>' +
          '<rect x="12" y="4" width="3" height="3" fill="#facc15"/>' +
        '</svg>' +
      '</div>' +
    '</div>';
  }

  function renderBoard() {
    const boardEl = $('board');
    if (!boardEl) return;
    const me = game.players[game.localPlayerId] || game.players[0];

    if (overviewMode) {
      boardEl.className = 'board overview-board';
      if (boardEl.style) {
        boardEl.style.left = '0px';
        boardEl.style.top = '0px';
      }
      boardEl.innerHTML = game.tiles.map(function (tile) {
        const pos = getGridPosition(tile.index);
        return tileMarkup(tile, pos.row, pos.col, true);
      }).join('');
      clearTokenLayer();
      return;
    }

    boardEl.className = 'board local-board';
    applyBoardRotation();
    applyBoardScale();
    const pos = getGridPosition(me.pos);
    const originX = ((pos.col - 1) + 0.5) / 11 * 100;
    const originY = ((pos.row - 1) + 0.5) / 11 * 100;
    if (boardEl.style && typeof boardEl.style.setProperty === 'function') {
      boardEl.style.setProperty('--origin-x', originX.toFixed(2) + '%');
      boardEl.style.setProperty('--origin-y', originY.toFixed(2) + '%');
    }

    boardEl.innerHTML = game.tiles.map(function (tile) {
      const tilePos = getGridPosition(tile.index);
      const distance = Math.min(
        (tile.index - me.pos + R.BOARD_SIZE) % R.BOARD_SIZE,
        (me.pos - tile.index + R.BOARD_SIZE) % R.BOARD_SIZE
      );
      return tileMarkup(tile, tilePos.row, tilePos.col, true, {
        hideTokens: true,
        className: distance <= 4 ? 'near-tile' : 'far-tile'
      });
    }).join('');
    recenterBoard(me);
    renderTokenLayer(me);
  }

  function clearTokenLayer() {
    const layer = $('token-layer');
    if (layer) layer.innerHTML = '';
  }

  function renderTokenLayer(me) {
    const layer = $('token-layer');
    const boardEl = $('board');
    if (!layer || !boardEl || !boardEl.parentElement) return;
    if (typeof boardEl.querySelector !== 'function') return;
    layer.innerHTML = '';
    if (overviewMode) return;

    const tokens = [];
    const tokenScale = Math.min(1.75, Math.max(0.9, boardScale));
    const tableRect = boardEl.parentElement.getBoundingClientRect();

    game.tiles.forEach(function (tile) {
      const tileEl = boardEl.querySelector('[data-index="' + tile.index + '"]');
      if (!tileEl) return;
      const rect = tileEl.getBoundingClientRect();
      // 3D 旋转后的格子锚点：取投影格子的水平中心与落脚高度。
      const anchorX = rect.left + rect.width / 2;
      const anchorY = rect.bottom + rect.height * 0.62;
      if (anchorX < tableRect.left - 8 || anchorX > tableRect.right + 8 ||
          anchorY < tableRect.top - 8 || anchorY > tableRect.bottom + 8) {
        return;
      }

      const players = game.players.filter(function (p) {
        return p.alive && p.pos === tile.index;
      });
      const hasBuilding = tile.type === 'normal' && tile.building;
      const tileDistance = Math.min(
        (tile.index - me.pos + R.BOARD_SIZE) % R.BOARD_SIZE,
        (me.pos - tile.index + R.BOARD_SIZE) % R.BOARD_SIZE
      );
      const tokenClass = tileDistance <= 4 ? '' : ' far-token';

      players.forEach(function (player, index) {
        let offset = 0;
        if (players.length === 2) {
          offset = index === 0 ? -22 : 5;
        } else if (players.length >= 3) {
          offset = (index - (players.length - 1) / 2) * 18;
        } else {
          offset = hasBuilding ? -14 : 0;
        }
        if (player.id === game.localPlayerId) {
          tokens.push('<div class="world-token hero-token' + tokenClass + '" style="--token-scale:' +
            tokenScale.toFixed(2) + ';left:' + (anchorX + offset) +
            'px;top:' + anchorY + 'px;">' + pixelHero(player.element) + '</div>');
        } else {
          tokens.push('<div class="world-token pawn-world-token' + tokenClass + '" style="--token-scale:' +
            tokenScale.toFixed(2) + ';left:' + (anchorX + offset) +
            'px;top:' + anchorY + 'px;">' + pawnToken(player) + '</div>');
        }
      });

      if (hasBuilding) {
        const owner = playerById(tile.building.owner);
        if (owner) {
          const buildingOffset = players.length === 0 ? 0 : (players.length === 1 ? 22 : 32);
          tokens.push('<div class="world-token building-world-token' + tokenClass + '" style="--token-scale:' +
            tokenScale.toFixed(2) + ';left:' +
            (anchorX + buildingOffset) + 'px;top:' + (anchorY - 6) + 'px;">' +
            pixelHouse({ element: owner.element, level: tile.building.level }) + '</div>');
        }
      }
    });

    layer.innerHTML = tokens.join('');
  }

  function renderToggle() {
    const button = $('board-toggle');
    if (!button) return;
    button.textContent = overviewMode ? '返回局部视角' : '全图总览';
    button.classList.toggle('active', overviewMode);
    const handle = $('board-rotate');
    if (handle) handle.classList.toggle('hidden', overviewMode);
    const zoom = $('board-zoom');
    if (zoom) zoom.classList.toggle('hidden', overviewMode);
  }

  function toggleBoardMode(force) {
    if (!game) return;
    overviewMode = typeof force === 'boolean' ? force : !overviewMode;
    renderBoard();
    renderToggle();
  }

  // 兼容旧调用：全图现在改为就地切换，不再弹窗。
  function openFullBoard() { toggleBoardMode(true); }
  function closeFullBoard() { toggleBoardMode(false); }

  // ---------------------------------------------------------------- 渲染：底部控制台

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

  function tileTypeLabel(tile) {
    if (tile.type === 'magic') return '魔法阵';
    if (tile.type === 'chaos') return '混沌格';
    if (tile.type === 'wasteland') return '荒地';
    return '元素地';
  }

  function renderConsole() {
    const consoleEl = $('control-panel');
    if (!consoleEl) return;

    const player = actorForPhase();
    if (!player) return;
    const tile = game.tiles[player.pos];
    const tileElement = R.ELEMENTS[tile.element];
    const phaseLabel = PHASE_LABELS[game.phase] || game.phase;

    let bodyHtml = '';

    if (player.controller === 'ai' && game.phase !== P.GAME_OVER) {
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
        '<div class="console-hint">点击本地棋盘，或打开全图选择任意格子。</div>' +
        '<button class="btn btn-primary" onclick="MonopolyUI.toggleBoardMode(true)">切换到全图选择</button>';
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

    consoleEl.innerHTML = '<div class="console-body">' + bodyHtml + '</div>';
  }

  function battleElementCard(key, side, index, selected, animate) {
    return '<div class="game-card element elem-' + key + ' draggable' +
      (selected ? ' selected' : '') + (animate ? ' deal-in' : '') + '" draggable="true"' +
      ' data-reserve-index="' + index + '" data-side="' + side + '"' +
      ' onclick="MonopolyUI.toggleBattleSelect' + side + '(' + index + ')"' +
      ' ondragstart="MonopolyUI.battleDragStart(event,\'' + side + '\',' + index + ')"' +
      ' ondragend="MonopolyUI.battleDragEnd(event)">' +
      '<div class="card-art">' + R.ELEMENTS[key].icon + '</div>' +
      '<div class="card-name">' + R.ELEMENTS[key].name + '</div></div>';
  }

  function battleSelectedCard(key, side, index) {
    return '<div class="game-card element elem-' + key + ' selected zone-card draggable" draggable="true"' +
      ' data-zone-index="' + index + '" data-side="' + side + '"' +
      ' title="拖回战备区可取消" ' +
      ' onclick="MonopolyUI.toggleBattleSelect' + side + '(' + index + ')"' +
      ' ondragstart="MonopolyUI.battleDragBackStart(event,\'' + side + '\',' + index + ')"' +
      ' ondragend="MonopolyUI.battleDragEnd(event)">' +
      '<div class="card-art">' + R.ELEMENTS[key].icon + '</div>' +
      '<div class="card-name">' + R.ELEMENTS[key].name + '</div>' +
      '<div class="zone-card-hint">拖回战备取消</div></div>';
  }

  function battleStaticCard(key) {
    return '<div class="game-card element elem-' + key + '">' +
      '<div class="card-art">' + R.ELEMENTS[key].icon + '</div>' +
      '<div class="card-name">' + R.ELEMENTS[key].name + '</div></div>';
  }

  function battlePile(player, reserveCount, label) {
    const total = E.totalElements(player) + reserveCount;
    const shown = Math.min(6, total);
    const backs = new Array(shown).fill(0).map(function () { return cardBack('element'); }).join('');
    return '<div class="reserve-pile"><span class="reserve-pile-label">' + label +
      ' ×' + total + '</span>' + backs + '</div>';
  }

  function renderBattleBody() {
    const battle = game.battle;
    const attacker = game.players[battle.attackerId];
    const defender = game.players[battle.defenderId];
    const battleKey = game.phase + ':' + battle.attackerId + ':' + battle.defenderId;
    const animateHand = lastBattleKey !== battleKey;
    lastBattleKey = battleKey;

    const versus =
      '<div class="battle-versus">' +
        '<span style="color:' + R.ELEMENTS[attacker.element].hex + ';">⚔️ 进攻：' +
          attacker.name + '（❤️' + attacker.hp + '）</span>' +
        '<span>VS</span>' +
        '<span style="color:' + R.ELEMENTS[defender.element].hex + ';">🛡️ 防守：' +
          defender.name + '（❤️' + defender.hp + '）</span>' +
      '</div>';

    const hiddenPile = battlePile(defender, battle.reserveB.length, '防守方元素');

    let stage = '';

    if (game.phase === P.BATTLE_A_PICK) {
      const handA = battle.reserveA.map(function (key, index) {
        if (battle.selectedA.indexOf(index) !== -1) return '';
        return battleElementCard(key, 'A', index, false, animateHand);
      }).join('');
      const selectedA = battle.selectedA.map(function (index) {
        return battleSelectedCard(battle.reserveA[index], 'A', index);
      }).join('');

      stage =
        '<div class="console-hint" style="color:#93c5fd;">从手牌把元素<strong>拖到攻击区</strong>，也可以点击选择；从攻击区拖回手牌可取消：</div>' +
        '<div class="battle-arena">' +
          '<div class="battle-side">' +
            '<div class="battle-side-title">你的元素手牌</div>' +
            '<div class="battle-hand reserve-hand" ondragover="MonopolyUI.battleDragOver(event)" ' +
              'ondragleave="MonopolyUI.battleDragLeave(event)" ' +
              'ondrop="MonopolyUI.battleDropReserve(event,\'A\')">' +
              (handA || '<span class="empty-drop">已全部放入攻击区</span>') +
            '</div>' +
            battlePile(attacker, battle.reserveA.length, '你的元素') +
          '</div>' +
          '<div class="battle-side">' +
            '<div class="battle-side-title">攻击区</div>' +
            '<div class="drop-zone" ondragover="MonopolyUI.battleDragOver(event)" ' +
              'ondragleave="MonopolyUI.battleDragLeave(event)" ' +
              'ondrop="MonopolyUI.battleDrop(event,\'A\')">' +
              (selectedA || '<span class="empty-drop">拖入要打出的元素</span>') +
            '</div>' +
            '<div class="reserve-pile"><span class="reserve-pile-label">防守方战备</span>' +
              hiddenPile + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="battle-actions">' +
          '<button class="btn btn-danger" onclick="MonopolyUI.confirmAttackA()">⚔️ 确认攻击</button>' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.giveUpAttackA()">不出牌</button>' +
        '</div>';
    } else if (game.phase === P.BATTLE_B_PICK) {
      const playedA = battle.playedA.map(battleStaticCard).join('');
      const handB = battle.reserveB.map(function (key, index) {
        if (battle.selectedB.indexOf(index) !== -1) return '';
        return battleElementCard(key, 'B', index, false, animateHand);
      }).join('');
      const selectedB = battle.selectedB.map(function (index) {
        return battleSelectedCard(battle.reserveB[index], 'B', index);
      }).join('');

      stage =
        '<div class="battle-arena">' +
          '<div class="battle-side">' +
            '<div class="battle-side-title">' + attacker.name + ' 的攻击</div>' +
            '<div class="battle-hand">' + (playedA || '<span class="empty-drop">未出牌</span>') + '</div>' +
          '</div>' +
          '<div class="battle-side">' +
            '<div class="battle-side-title">你的防御区</div>' +
            '<div class="drop-zone" ondragover="MonopolyUI.battleDragOver(event)" ' +
              'ondragleave="MonopolyUI.battleDragLeave(event)" ' +
              'ondrop="MonopolyUI.battleDrop(event,\'B\')">' +
              (selectedB || '<span class="empty-drop">拖入完全相同的手牌</span>') +
            '</div>' +
            '<div class="battle-hand reserve-hand" ondragover="MonopolyUI.battleDragOver(event)" ' +
              'ondragleave="MonopolyUI.battleDragLeave(event)" ' +
              'ondrop="MonopolyUI.battleDropReserve(event,\'B\')">' +
              (handB || '<span class="empty-drop">已全部放入防御区</span>') +
            '</div>' +
            battlePile(defender, battle.reserveB.length, '你的元素') +
          '</div>' +
        '</div>' +
        '<div class="battle-actions">' +
          '<button class="btn btn-success" ' + (E.canDefend(game) ? '' : 'disabled') +
            ' onclick="MonopolyUI.confirmDefenseB()">🛡️ 确认防御</button>' +
          '<button class="btn btn-ghost btn-small" onclick="MonopolyUI.giveUpDefenseB()">放弃防御（-1 生命）</button>' +
        '</div>';
    } else if (game.phase === P.BATTLE_RESULT) {
      const playedA = battle.playedA.map(battleStaticCard).join('');
      const playedB = battle.playedB.map(battleStaticCard).join('');

      stage =
        '<div class="clash-stage">' +
          '<div class="chip-row">' + (playedA || '放弃出牌') + '</div>' +
          '<span class="vs-mark">VS</span>' +
          '<div class="chip-row">' + (playedB || '未出牌') + '</div>' +
        '</div>' +
        '<div class="battle-message">' + battle.lastOutcome.message + '</div>' +
        '<button class="btn btn-primary" onclick="MonopolyUI.finishBattle()">结束战斗</button>';
    }

    return '<div class="battle-box">' + versus + stage + '</div>';
  }

  function renderAll() {
    const appEl = $('app');
    if (appEl) {
      const expanded = game && [P.BATTLE_SHIELD_PROMPT, P.BATTLE_A_PICK, P.BATTLE_B_PICK, P.BATTLE_RESULT]
        .indexOf(game.phase) !== -1;
      appEl.classList.toggle('battle-mode', expanded);
    }
    renderFrames();
    renderBoard();
    renderConsole();
    renderToggle();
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

  // ---------------------------------------------------------------- 卡牌动画 / 拖拽

  function playDrawAnimation(card, kind) {
    const layer = $('card-layer');
    if (!layer || !card) return;
    const source = document.querySelector('.deck-pile[data-deck="' + kind + '"] .game-card');
    const sourceRect = source ? source.getBoundingClientRect() : null;

    const el = document.createElement('div');
    el.className = 'flying-card';
    el.innerHTML =
      '<div class="flying-inner">' +
        '<div class="flying-face flying-back">E</div>' +
        '<div class="flying-face flying-front">' + cardFace(kind, card.id || card.key, '') + '</div>' +
      '</div>';

    const width = 120;
    const height = 180;
    el.style.left = '0px';
    el.style.top = '0px';
    layer.appendChild(el);

    const startX = sourceRect ? sourceRect.left + sourceRect.width / 2 - width / 2 : window.innerWidth - 220;
    const startY = sourceRect ? sourceRect.top + sourceRect.height / 2 - height / 2 : window.innerHeight - 240;
    const endX = window.innerWidth / 2 - width / 2;
    const endY = Math.max(60, window.innerHeight * 0.26);

    if (typeof el.animate === 'function') {
      el.animate([
        { transform: 'translate(' + startX + 'px,' + startY + 'px) scale(0.22) rotate(-8deg)', opacity: 0.2 },
        { transform: 'translate(' + endX + 'px,' + endY + 'px) scale(1) rotate(0deg)', opacity: 1 }
      ], { duration: 430, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'forwards' });
    } else {
      el.style.transform = 'translate(' + endX + 'px,' + endY + 'px)';
    }

    setTimeout(function () { el.classList.add('flipped'); }, 360);
    setTimeout(function () {
      if (typeof el.animate === 'function') {
        el.animate([
          { transform: 'translate(' + endX + 'px,' + endY + 'px) scale(1)', opacity: 1 },
          { transform: 'translate(' + endX + 'px,' + (endY - 30) + 'px) scale(0.9)', opacity: 0 }
        ], { duration: 320, easing: 'ease-in', fill: 'forwards' });
      }
      setTimeout(function () { el.remove(); }, 340);
    }, 1250);
  }

  function battleDragStart(event, side, index) {
    battleDrag = { side: side, index: index };
    if (event && event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', side + ':' + index); } catch (error) { /* ignore */ }
    }
    if (event && event.currentTarget) event.currentTarget.classList.add('dragging');
  }

  function battleDragBackStart(event, side, index) {
    battleDrag = { side: side + '_BACK', index: index };
    if (event && event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', side + '_BACK:' + index); } catch (error) { /* ignore */ }
    }
    if (event && event.currentTarget) event.currentTarget.classList.add('dragging');
  }

  function battleDragEnd(event) {
    if (event && event.currentTarget) event.currentTarget.classList.remove('dragging');
    battleDrag = null;
    const zones = document.querySelectorAll('.drop-zone.drag-over, .reserve-hand.drag-over');
    for (let i = 0; i < zones.length; i += 1) zones[i].classList.remove('drag-over');
  }

  function battleDragOver(event) {
    if (event) event.preventDefault();
    if (event && event.currentTarget) event.currentTarget.classList.add('drag-over');
  }

  function battleDragLeave(event) {
    if (event && event.currentTarget) event.currentTarget.classList.remove('drag-over');
  }

  function battleDrop(event, side) {
    if (event) event.preventDefault();
    if (event && event.currentTarget) event.currentTarget.classList.remove('drag-over');
    if (!battleDrag || battleDrag.side !== side) return;
    const index = battleDrag.index;
    battleDrag = null;
    if (side === 'A') {
      if (E.toggleBattleSelectA(game, index)) renderConsole();
    } else if (side === 'B') {
      if (E.toggleBattleSelectB(game, index)) renderConsole();
    }
  }

  function battleDropReserve(event, side) {
    if (event) event.preventDefault();
    if (event && event.currentTarget) event.currentTarget.classList.remove('drag-over');
    if (!battleDrag || battleDrag.side !== side + '_BACK') return;
    const index = battleDrag.index;
    battleDrag = null;
    if (side === 'A') {
      if (E.toggleBattleSelectA(game, index)) renderConsole();
    } else if (side === 'B') {
      if (E.toggleBattleSelectB(game, index)) renderConsole();
    }
  }

  // ---------------------------------------------------------------- 对外 API（给 inline onclick 用）

  const UI = {
    start: start,
    startGame: startGame,
    chooseFaction: chooseFaction,
    continueGame: continueGame,
    newGame: newGame,
    restart: restart,
    saveGame: saveGame,
    loadGame: loadGame,
    showRules: showRules,
    hideRules: hideRules,
    openFullBoard: openFullBoard,
    closeFullBoard: closeFullBoard,
    toggleBoardMode: toggleBoardMode,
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
        toggleBoardMode(false);
        renderAll();
        persist();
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
      if (result.card) {
        toast('混沌卡：' + result.card.name + ' · ' + result.card.desc);
        playDrawAnimation(result.card, 'chaos');
      }
      renderAll();
      persist();
      scheduleAI(300);
    },
    extract: function () { act(E.extract); },
    alchemy: function () {
      if (!canHumanAct()) return;
      const result = E.alchemy(game);
      if (!result || result.ok === false) return;
      renderAll();
      if (result.card) playDrawAnimation(result.card, 'magic');
      persist();
      scheduleAI(300);
    },
    skipAction: function () { act(E.skipAction); },
    startBattle: function (defenderId) {
      if (!canHumanAct()) return;
      if (!E.startBattle(game, defenderId)) return;
      lastBattleKey = null;
      renderAll();
      persist();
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
      scheduleAI(500);
    },
    giveUpAttackA: function () {
      if (!canHumanAct() || !game.battle) return;
      game.battle.selectedA = [];
      if (!E.confirmAttackA(game)) return;
      renderAll();
      persist();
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
    endTurn: function () { act(E.endTurn); },
    battleDragStart: battleDragStart,
    battleDragBackStart: battleDragBackStart,
    battleDragEnd: battleDragEnd,
    battleDragOver: battleDragOver,
    battleDragLeave: battleDragLeave,
    battleDrop: battleDrop,
    battleDropReserve: battleDropReserve,
    setBoardRotation: function (value) { setBoardRotation(value, true); },
    zoomBoard: zoomBoard,
    fitBoard: fitBoard,
    focusBoard: focusBoard
  };

  root.MonopolyUI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
