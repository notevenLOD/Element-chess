# Element-chess · 四元素大富翁（v2.0 · HD-2D 3D电子桌游版）

> 基于 **Vite + Three.js + GSAP** 重构表现层的 3D 网页电子桌游。完整保留原有的四元素大富翁规则引擎、AI 决策与 `localStorage` v3 存档兼容，升级为 **3D 草地元素棋盘 + 低多边形 3D 卡牌与抽卡动画 + 《八方旅人》HD-2D 风格竖立像素立牌**。

## 快速运行

### 方式一：一键脚本启动（Windows）
双击项目根目录的 **`启动游戏.bat`**，会自动启动本地 Vite 服务器并在浏览器打开 `http://127.0.0.1:5173/`。

### 方式二：命令行开发与构建
```bash
pnpm install        # 或 npm install
pnpm dev            # 启动本地开发服务器 (http://127.0.0.1:5173/)
pnpm build          # 构建静态部署产物到 dist/（可直接部署到 GitHub Pages）
pnpm test           # 运行引擎 / AI / 存档 / 3D 几何单元测试（46 项）
pnpm run test:ui    # 运行 UI 全阶段冒烟测试
```

---

## v2.0 3D 电子桌游核心升级

1. **架构升级（Vite + Three.js + GSAP + 2D HUD 混合架构）**
   - 纯逻辑核心（`src/rules.js` / `src/engine.js` / `src/ai.js`）100% 零改动保留，46 项自动化测试与 UI 冒烟测试全部通过。
   - 底层为持久化 `Three.js` WebGL 3D 场景与 `EffectComposer` 后处理管线，顶层为响应式 HTML/CSS 牌桌 HUD。

2. **低多边形 3D 卡牌占位模型、3D 牌堆与 3D 抽卡动画（`src/scene3d/CardDeck3D.js`）**
   - **低模 3D 卡牌**：自定义三材质分组倒角卡牌 `BufferGeometry`（正面低模晶石插画占位贴图、背面星盘/混沌符文牌背、侧边 `flatShading` 金属斜切倒角厚度边）。
   - **中央双祭坛 3D 牌堆**：32 张魔法牌堆与 48 张混沌牌堆真实堆叠在中央草地石质符文祭坛上，高度与悬浮计数随抽牌/洗回实时增减。
   - **GSAP 3D 抽卡动画**：炼成魔法卡、抽取混沌卡时，顶层 3D 卡牌从牌堆飞出，沿空间弧线飞抵镜头前 3D 翻转展示（支持鼠标视差微倾），结算后飞入手牌或翻转洗回 3D 牌堆。

3. **3D 草地庭院与 40 个元素/特殊 3D 地块（`src/scene3d/Board3D.js`）**
   - **3D 草地**：11×11 棋盘内圈 9×9 无格子区域与外缘草甸构建为起伏低模草地、像素草皮纹理、GPU 风吹摇曳 3D 草叶群（`InstancedMesh`）、苔石野花与四角暖光路灯。
   - **专属 3D 格子**：外圈 40 格按 **火（熔岩赤石）**、**水（半透明清泉石池）**、**雷（金色雷轨与雷晶）**、**风（翠玉风纹）**、**魔法阵（旋转发光六芒星）**、**荒地（裂岩碎石）**、**混沌格（反向旋转深渊漩涡）** 制作独立 3D 地块；支持风行之靴在 3D 棋盘上直接射线点击传送。

4. **《八方旅人》HD-2D 风格竖立 2D 像素立牌与建筑（`src/scene3d/PixelArtAssets.js`、`StandeeTokens.js`）**
   - **四大元素旅人 & 三阶城镇建筑**：`NearestFilter` 零模糊像素角色（炎之学者 / 水之神官 / 雷之剑士 / 风之猎人，带双帧待机呼吸动画）与 `Lv.1`–`Lv.3` 暖窗像素建筑。
   - **真实桌游立牌结构与像素投影**：插接在 3D 黑曜铜环棋座上，带 1px 扩边卡纸裁切背板厚度，绕世界 Y 轴始终垂直立于棋盘并正对镜头；通过 `alphaTest` 自定义深度材质在 3D 地面上投射出精准的像素轮廓阴影，并配有移轴微缩景深（Tilt-Shift）与魔法辉光（UnrealBloom）后处理。

---

## 目录结构

```text
monopoly/
├─ index.html                     ← Vite 入口页面（3D 舞台 + 2D HUD）
├─ vite.config.js                 ← Vite 配置（base: './'，支持静态部署）
├─ 启动游戏.bat                    ← Windows 一键本地启动脚本
├─ src/
│  ├─ main.js                     ← 模块启动与 3D 场景挂载入口
│  ├─ core/index.js               ← ESM 逻辑核心导出封装
│  ├─ rules.js                    ← 规则常量（元素、卡牌、棋盘、数值）
│  ├─ engine.js                   ← 纯游戏状态机、牌堆与 v3 存档序列化
│  ├─ ai.js                       ← 电脑玩家启发式决策
│  ├─ ui.js                       ← 2D 牌桌 HUD、战斗拖拽与 3D 场景桥接
│  ├─ styles/tabletop3d.css       ← 3D 视口、像素立绘头像与悬停提示样式
│  └─ scene3d/
│     ├─ WorldScene.js            ← Three.js 渲染器、轨道相机、射线交互、HD-2D 辉光与移轴景深后处理
│     ├─ Board3D.js               ← 3D 草地微缩沙盘与 40 个元素/特殊 3D 地块
│     ├─ CardDeck3D.js            ← 低多边形 3D 卡牌几何体、3D 牌堆祭坛与 GSAP 3D 抽卡动画
│     ├─ PixelArtAssets.js        ← 八方旅人风像素角色与四阶像素建筑贴图生成器
│     └─ StandeeTokens.js         ← 3D 竖立像素立牌棋子/建筑、像素阴影与跳跃/建造动画
├─ assets/                        ← 基础与响应式牌桌样式
├─ tests/                         ← 46 项单元/模拟/存档/3D 几何测试 + UI 冒烟测试
└─ docs/                          ← 历史接手报告与截图
```
