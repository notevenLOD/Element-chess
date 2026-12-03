(function (root) {
  'use strict';

  if (!root.MonopolyRules || !root.MonopolyEngine || !root.MonopolyAI || !root.MonopolyUI) {
    throw new Error('游戏模块未加载完整：需要 rules.js / engine.js / ai.js / ui.js');
  }

  root.MonopolyUI.start();
})(typeof globalThis !== 'undefined' ? globalThis : this);
