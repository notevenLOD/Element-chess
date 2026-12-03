# Element-chess · 四元素大富翁

> 可直接部署到 **GitHub Pages** 的横屏单机网页游戏。规则与视觉沿用原 Gemini 项目，代码重构为 **规则 / 引擎 / AI / 界面** 四层；当前只保留 **1 人 + 3 AI**，但引擎已为后续联机预留 `controller` / `localPlayerId`。

![开始界面](docs/preview-start.png)

## 直接开玩

双击根目录的 **`index.html`**。它是已经内联好的单文件成品，离线可玩，推荐横屏 / 桌面 Edge、Chrome。

- **开始人机对战**：你扮演玩家 1，对抗 3 个电脑玩家；
- **继续上次进度**：有存档时出现，带保存时间；
- 牌桌顶部可随时 **规则 / 存档 / 读档 / 重开**。

进度自动保存在本机浏览器（`localStorage`），存档版本为 **v3**；旧 v1 / v2 存档会被忽略。

## 上传到 GitHub Pages

1. 在 GitHub 新建仓库（免费账号选 **Public**）。
2. 把本项目**文件夹里的所有内容**上传到仓库根目录，确保 `index.html` 位于第一层。
3. 仓库 **Settings → Pages**：
   - **Source**：`Deploy from a branch`
   - **Branch**：`main`（或默认分支），目录：**`/ (root)`**
   - **Save**
4. 等 1–2 分钟，访问 `https://<用户名>.github.io/<仓库名>/`。

不需要 GitHub Actions，也不需要构建；根目录 `index.html` 已经是内联好的成品，`.nojekyll` 让 Pages 跳过 Jekyll。

> `localStorage` 按“域名 + 路径”隔离；Pages 与本地双击是两份独立进度。

## 玩法速览

- 4 人、40 格环形棋盘；每人 4 点生命、2 点速度。
- 每回合掷 3 颗骰，从「骰子 / ⚡行动 / 👢风行之靴」中选 2 项；骰子点数和为步数。
- 踩到别人建筑交过路费；元素不足按差额扣血。
- 选 ⚡ 才能建造 / 升级、祈祷（4 选 1）、提取、炼成魔法卡，或在混沌格抽混沌卡。
- 同格可开战：双方抽最多 4 张战备；攻方拖动手牌出牌，守方必须拖出**完全匹配**的元素才能防住。
- 死亡时击杀者只继承元素与魔法卡，**领地全部拆除**；最后存活者获胜。
- #8 / #18 / #28 / #38 是混沌格，抽到混沌卡立即生效。

## 横屏牌桌

- 牌桌带轻微透视倾斜，中央是 40 格环形棋盘与操作台。
- **左下角**是战报；**底部**是己方详情：
  - 人物卡（当前为占位卡面）；
  - 四种元素的卡面与数量；
  - 魔法手牌（每张显示卡面，点击使用）；
  - 生命、速度、骰子数；
  - 魔法牌堆 / 混沌牌堆的背面与剩余张数。
- **另外 3 名玩家**只在牌桌周围显示人物卡、生命、速度、骰子数和元素数量，不展示详细手牌。

## 牌堆与战斗

- **魔法牌堆**：4 种魔法卡 × 8 张 = 32 张；炼成时抽 1 张，使用后立刻洗回牌堆。
- **混沌牌堆**：6 种混沌卡 × 8 张 = 48 张；抽到结算后立刻洗回牌堆。
- **元素牌不设牌库和总数**，只显示持有数量；战斗时从元素池临时抽战备。
- 抽牌时会有 **牌背飞出 → 翻面展示卡面 → 淡出** 的动画（卡面为 CSS 占位符，后续可替换图片）。
- 战斗开始会显示面朝下的“元素牌堆”，战备卡以发牌动画翻开；进攻方、防守方都通过**从手牌拖动**到攻击区 / 防御区来完成出牌，也保留点击选择作为兼容操作。

## 目录结构

```
（仓库根目录）
├─ index.html                  ← 构建成品 / GitHub Pages 入口（单文件）
├─ .nojekyll                   ← 让 Pages 跳过 Jekyll
├─ src/
│  ├─ index.html               ← 开发入口（引用 ../assets 与同级 JS）
│  ├─ rules.js                 规则常量：元素、卡牌、牌堆、棋盘、数值
│  ├─ engine.js                纯游戏逻辑 + 牌堆 + 存档序列化（不碰 DOM）
│  ├─ ai.js                    电脑玩家决策
│  ├─ ui.js                    横屏牌桌、卡牌动画、拖拽战斗、AI 循环
│  └─ main.js                  启动
├─ assets/
│  ├─ style.css                原版棋盘/按钮基础样式
│  └─ overrides.css            横屏布局、卡牌、牌桌、拖拽、动画
├─ tools/build.mjs             零依赖构建：src/index.html → 根 index.html
├─ tests/                      引擎 / 存档 / AI / 随机对局 / UI 冒烟（43 项）
├─ docs/                       接手报告与截图
├─ README.md
└─ package.json
```

## 开发

需要 Node.js 20+。开发时打开 **`src/index.html`**（引用外部 CSS/JS，方便调试）；改完源码后构建根目录成品：

```bash
npm test          # 43 项：引擎 30 + 随机对局 2 + 存档 5 + AI 6
npm run test:ui   # UI 冒烟：牌桌 / 牌堆 / 抽牌 / 拖拽战斗 / 存读档 / 全阶段
npm run build     # src/index.html + CSS/JS → 根目录 index.html
```

> 浏览器脚本全部是经典 `<script>`，`src/index.html` 也能在 `file://` 下直接打开，不需要本地服务器。

### 改哪里

| 想改什么 | 改哪里 |
| --- | --- |
| 数值平衡（生命、骰子、战备数、每种卡副本数） | `src/rules.js` 的 `RULES`（`DECK_COPIES`） |
| 棋盘布局 / 荒地 / 混沌格 / 魔法阵 | `src/rules.js` 的 `MAGIC_TILES`、`WASTELAND_TILES`、`CHAOS_TILES`、`elementForIndex` |
| 混沌卡效果 | `src/rules.js` 的 `CHAOS_CARDS` + `engine.js` 的 `applyChaosCard` |
| 牌堆抽牌 / 洗回 | `engine.js` 的 `createDeck`、`drawDeckCard`、`returnDeckCard` |
| 卡面占位 / 动画 | `ui.js` 的 `cardFace`、`playDrawAnimation`；`overrides.css` 的 `.game-card` / `.flying-card` |
| AI 激进度 / 落点偏好 | `src/ai.js` 的 `decideMove`、`decideDefender`、`decideAttack` |
| 新魔法卡 | `rules.js` 加卡 → `engine.js` 的 `useCard` / 战斗分支 → UI 卡面自动读取 |
| 新格子类型 / 新行动 | `rules.js` 定义 → `engine.js` 加阶段校验 → `ui.js` 加按钮 |
| 界面布局 / 颜色 | `assets/overrides.css`（优先）或 `style.css`（基础棋盘） |

## v1.3 UI 重做

- **删除 4 人同屏 / 热座 / 隐私遮罩**，只保留 1 人 + 3 AI。
- **横屏大画幅**：倾斜牌桌、左下战报、底部己方详情、牌桌四周对手卡。
- **卡牌可视化**：人物卡、元素卡、魔法手卡、魔法/混沌牌堆全部用占位卡面渲染。
- **牌堆**：魔法 4×8、混沌 6×8；使用 / 结算后立刻洗回。
- **抽牌动画**：牌背飞向中央、翻面展示、淡出。
- **战斗拖拽**：面朝下元素堆、战备发牌动画、拖动进攻 / 拖动防御。
- **联机预留**：玩家带 `controller: 'human' | 'ai' | 'remote'`，游戏带 `localPlayerId`；在线层只需接管 `remote` 玩家的动作与状态同步。

## v1.2 规则调整（保留）

- 击杀不再继承领地，只拿走元素与魔法卡，出局者建筑全部拆除。
- 祈祷改为 4 选 1，无建筑加成。
- 混沌格 #8 / #18 / #28 / #38；6 张混沌卡立即生效。

## 已知设计取舍

- 当前不提供同屏热座，也没有联机服务器；联机只保留了引擎字段与扩展点。
- 战斗对进攻方没有生命风险，攻击偏强。
- 过路费从付款方随机扣元素，元素不足按差额直接扣血。
- 经过起点没有奖励；没有回合上限。
- AI 是单步启发式，不会预判多回合。
- 卡面目前是 CSS 渐变 + 图标的占位符，尚未接入正式美术。

## 截图

| 横屏牌桌 | 抽牌动画 |
| --- | --- |
| ![牌桌](docs/preview-game.png) | ![抽牌](docs/preview-draw.png) |

| 战斗 · 进攻方拖拽 | 战斗 · 防守方拖拽 |
| --- | --- |
| ![进攻](docs/preview-battle.png) | ![防守](docs/preview-defense.png) |

| AI 回合 | 开始界面 |
| --- | --- |
| ![AI](docs/preview-ai.png) | ![开始](docs/preview-start.png) |

完整规则规格、设计取舍和后续路线见 [接手报告](docs/接手报告.md)。

