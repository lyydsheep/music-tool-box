# 产品交互、认知科学与轻量工程理论速查手册

本手册整理自本项目多轮调研中实际引用并落地验证的第三方研究报告、经典理论、人因标准、头部产品拆解与工程模式。按主题归档为 6 个可跨项目复用的知识模块，末尾附一份通用的原型评审自检清单。

> 使用方式：在启动新项目、画交互原型、做体验评审或编写 Agent 设计规范时，可直接引用对应章节的法则与自检条款。

---

## 一、移动端人机交互与控件人因（Mobile HCI & Touch Ergonomics）

### 1. 直接操作、自然映射与执行鸿沟
- **来源**：
  - Don Norman, *The Design of Everyday Things*（自然映射 Natural Mapping、能指 Signifiers、执行鸿沟 Gulf of Execution）
  - Hutchins, Hollan & Norman (1986), *Direct Manipulation Interfaces*
  - Ben Shneiderman, Direct Manipulation（直接操作原则）
- **核心结论**：
  - 实体游戏机或合成器（Game Boy、Playdate、OP-1、Braun ET66）之所以使用抽象的 `A/B` 或 `− / +` 按键，**是因为它们的屏幕不支持触控**。
  - 在触屏设备上，用户天然预期直接点击目标对象。把触屏操作包装成屏外的抽象间接按键（如通用「功能键」或跨页变换含义的「变色龙 `− / +` 摇杆」），会人为拉宽执行鸿沟——迫使用户先翻译「我想做的事对应哪个抽象按钮」。
  - 同一物理位置按钮跨页面切换 5–9 种含义，会彻底破坏空间肌肉记忆。
- **可复用设计法则**：
  - **屏内可直触，屏外不绕道**：优先在语义对象就近提供直接操作，或使用明确动词的语义按钮（如 `听示范`、`去练 L0 →`）。
  - **禁止变色龙按键**：固定位置的控件在不同页面应保持语义恒定；`− / +` 只用于连续数值调节（如 BPM、八度、音量），且必须紧邻当前数值读数。
  - **拒绝无标签神秘图标（Mystery Meat）**：依据 NN/g 对能指的研究，移动端无 hover，低频或抽象图标必须配 2–4 字中文标签。

### 2. 移动端单手握持与拇指热区研究
- **来源**：Steven Hoober 移动端真实场景实地观察研究（在街头、咖啡馆、公共交通等场景记录 1,300+ 次手机操作）。
- **核心数据**：
  - **49%** 用户单手握持并用同手拇指操作；**36%** 单手托机另一手点按；仅 **15%** 双手握持。合计约 **75%** 的手机交互由单拇指驱动。
  - 屏幕下半段中央是拇指最稳的「自然舒适区」；屏幕顶角是单手最难够到的「伸展死区」。
- **可复用设计法则**：
  - **高频放底、低频放顶**：高频核心输入（键盘、鼓垫、主答题操作）固定在下半屏拇指热区；低频跨模块切换、全局静音/设置移至顶部工具栏。
  - **底部高频输入与工具栏隔离**：当底部存在常驻乐器/键盘时（参考 Duolingo Music、Koala Sampler、Ableton Note、GarageBand iPhone），跨模块主导航改放顶部且不缩水，避免与底部键盘冲突。
  - **防误触隔离带**：在高频输入区（如钢琴黑键上缘）与上方操作栏之间，设置 **24–28px 不可点击物理/视觉隔离带**，吸收指腹向上溢出的 6–12px 误差。

### 3. 触控目标尺寸、间距与物理定律
- **来源**：
  - MIT Touch Lab 指腹尺寸实证研究
  - Paul Fitts (1954), Fitts's Law（菲茨定律）
  - 行业规范：WCAG 2.2 AA（SC 2.5.8 Target Size）、Apple Human Interface Guidelines (HIG)、Google Material Design 3
- **核心数据**：
  - 成人食指/拇指指腹物理宽度约 **10–14mm**（对应约 45–57 CSS px）。
  - 触控热区标准：**WCAG 2.2 AA 底线 24×24 CSS px**；**Apple HIG 推荐 ≥44×44pt**；**Material Design 推荐 ≥48×48dp**，相邻控件间距 **≥8dp**。
  - 移动端竖屏虚拟白键宽度一旦低于 **30–32pt**，误触相邻键的概率会显著陡增。
- **可复用设计法则**：
  - **清零微型常驻按钮**：禁止在主屏塞满 `18–22px` 的细碎小按钮；将次要偏好（键标、显示模式等）统一收纳到 **44px 行高** 的设置抽屉中。
  - **短屏绝不压缩导航热区**：在 `375×667` 等短屏视口中，优先压缩内容留白，守住主导航 `≥44px` 与主操作 `≥44–48px` 的触控底线。
  - **线性替代旋转**：拇指擅长直线滑动而非画小圆圈，且指腹会遮挡旋钮刻度；移动端用**水平滑块、分段切换或步进器**替代拟物小旋钮。

### 4. 移动端阅读行为、横幅盲视与帮助机制
- **来源**：Nielsen Norman Group (NN/g) 系列实证研究——Jakob Nielsen (*How Little Do Users Read?*), Kate Moran (2016, *Reading Content on Mobile Devices*), NN/g *Instructional Overlays / Coach Marks*, NN/g *Proactive vs. Reactive Help*。
- **核心结论**：
  - 用户平均只阅读页面文字的 **20%–28%**，默认扫读而非逐字精读。
  - 手机窄屏存在「窥孔阅读（Peephole Reading）」效应，长段落会迅速耗尽工作记忆。
  - **四种引导位置的真实效果**：
    1. **首进连环导览弹窗（Coach Marks）**：跳过率极高，且让轻量工具显得复杂。
    2. **操作/作答态常驻说明条**：窄屏下遭遇严重「横幅盲视（Banner Blindness）」，反而成为视觉干扰。
    3. **独立 `?` 帮助图标**：移动端无 hover，新手不知道该点什么，主动发现率极低。
    4. **决策瞬间的行内微文案 + 卡壳时的即时救援（Reactive Help）**：阅读率与转化率最高。
- **可复用设计法则**：
  - 单屏说明严格控制在 **1–2 短句（约 30–60 字，每行短平快）**。
  - **决策瞬间直出、作答态清零、卡壳才救援**：在选模块/选关/课程头部用 1 句 `≤14 字` 人话说明用途；进入作答后清零常驻说明；仅在连错 2 次或停顿超时后，在原位轻弹 1 句提示与直达原理入口。
  - `?` 抽屉只放按需速查的深度图解，**绝不把核心「为什么练、怎么用」单独藏进 `?`**。

---

## 二、认知科学与成人学习心理学（Cognitive Science & Learning Psychology）

### 1. 认知负荷理论（Cognitive Load Theory, CLT）
- **来源**：
  - John Sweller (1988 起) 认知负荷理论框架
  - Kalyuga, Ayres, Chandler & Sweller (2003), **专业知识反转效应（Expertise Reversal Effect）**
  - Sweller, **分离注意力效应（Split-Attention Effect）** 与 **样例效应（Worked-Example Effect）**
- **核心概念**：
  - 人的工作记忆容量极小，学习时的认知消耗分为三类：
    - **内在负荷（Intrinsic Load）**：知识本身固有的复杂度（如新手同时认谱、找键、听音）。
    - **外在负荷（Extraneous Load）**：由杂乱排版、视线来回跳转、无关装饰带来的纯浪费消耗。
    - **关联负荷（Germane Load）**：大脑真正用来建立长期图式与肌肉记忆的有效加工。
  - 通勤场景存在额外的**环境瞬时负荷**（噪音、摇晃、看站），可用工作记忆比安静桌面更少。
  - **分离注意力效应**：两个必须结合理解的元素（如屏内提示「按下方橙键」与屏外橙键）在空间上分离，会强迫工作记忆不断桥接。
  - **专业知识反转效应**：对新手必需的提示脚手架（音名标签、高亮引导），在用户熟练后会反转为多余的外在负荷。
- **可复用设计法则**：
  - **压低外在负荷以释放关联负荷**：密集练习页宁可留白也不硬塞辅助仪表盘；按子场景精准配组件，绝不跨场景一刀切。
  - **空间整合**：提示文字、视觉对象与触发按钮尽量同区邻接。
  - **样例-练习配对（Example-Problem Pair）**：对纯新手最高效的节奏是「1 个可交互示范 → 立刻 1 次仿做」，而非连讲 9 页或直接盲测。

### 2. 多媒体学习认知理论（CTML）
- **来源**：Richard E. Mayer, *Multimedia Learning*——**一致性原则（Coherence Principle）**、**诱人细节效应（Seductive Details）**、**空间邻近原则（Spatial Contiguity Principle）**。
- **核心结论**：
  - 为了让页面显得「热闹、不空」而塞入与当前学习目标无关的趣味插图、假频谱动画、装饰徽章或长段励志语，属于典型的「诱人细节」，在对照实验中会直接**降低学习留存率**。
  - 图示与文字/控制紧邻摆放时，理解速度与记忆保持显著高于分离摆放。
- **可复用设计法则（信息入屏三问）**：
  - 任何准备放进主视觉区的微组件必须同时满足三点，否则删除：
    1. 它是否**随用户输入实时变化**？
    2. 它是否**打通核心心智映射**（如谱面 ↔ 琴键 ↔ 声音）？
    3. 它能否在 **300ms 内扫一眼看懂**？

### 3. 「做中学」因果实证（The Doer Effect）
- **来源**：Carnegie Mellon University (CMU) — Kenneth R. Koedinger et al., *Learning at Scale* (2015); Koedinger, Scheines & Schaldenbrand (2018)。
- **核心数据**：
  - 因果推断研究证明，**主动交互式练习（Doing）的学习增益约是阅读文本的 6 倍、观看视频的 3 倍**。
- **可复用设计法则**：
  - **倒置教学法（Play-First / Learn by Doing）**：先让用户在 3–15 秒内动手点响/操作一次，获得直觉体验后，再给出 1–2 句概念归纳。

### 4. 渐退脚手架与新手元认知盲区
- **来源**：
  - Atkinson, Renkl & Merrill (2003); Renkl, Atkinson & Große (2004) — **渐退脚手架（Fading Scaffolding）**
  - Vincent Aleven et al. (CMU Cognitive Tutor) — **求助行为研究（Help-Seeking Behavior）**
- **核心结论**：
  - 逐步撤销提示（渐退）显著优于「一直开提示」或「突然全撤提示」。
  - 新手缺乏准确评估自身掌握程度的元认知能力；若将提示做成手动开关，初学者极易陷入两极：**滥用拐杖（Hint Abuse，一直开着速通但不记脑子）** 或 **盲目死扛（Hint Avoidance，连错弃坑）**。
- **可复用设计法则**：
  - 减少用户手动开关提示的负担，改用**系统自适应渐退**：前 2 题带标签/锚点微光 → 连对自动淡出 → 停顿超过 3 秒或答错时温和复现。

### 5. 成人学习理论（Andragogy）
- **来源**：Malcolm Knowles, Adult Learning Theory（成人教育学）。
- **核心结论**：
  - 第一原则是 **「知其所以然（Need to Know）」**：与服从指令的儿童不同，成人学习高度实用导向；如果 3 秒内看不懂某项抽象练习（如「音程」「五度圈」「模仿打拍」）在真实场景中有什么用，就会立刻跳出。
- **可复用设计法则**：
  - 用 **「能力 → 现实收益」** 公式写微标签（`<15 字`），不写抽象术语。例如：`秒认五线谱 → 看新曲不再逐个数线`。

### 6. 行为启动、留存与动机模型
- **来源**：
  - **活跃用户悖论（Paradox of the Active User）**：John M. Carroll & Mary Beth Rosson (1987)，NN/g 长期引用。
  - **Fogg 行为模型（B = MAP）**：BJ Fogg, Stanford Behavior Design Lab。
  - **自我决定理论（Self-Determination Theory, SDT）**：Edward L. Deci & Richard M. Ryan。
  - **测试效应（Testing Effect / Active Recall）** 与 **无感间隔重复（Half-Life Regression, HLR）**：Burr Settles & Brendan Meeder (Duolingo, *ACL* 2016)。
- **核心结论**：
  - **产出偏置（Production Bias）**：真实用户迫切想在 **90 秒内** 动手做出结果，强制连读多页静态讲义会被归类为「看说明书」而流失；脱离实操的预载知识约 **20 秒** 快速衰减，且只看不练会产生「能力错觉（Illusion of Competence）」。
  - **微胜利（Micro-win）**：首屏 15–30 秒内提供一个极低门槛、几乎必成的实操反馈，能迅速建立胜任感（Competence）。
  - **自主感（Autonomy）**：成人非常反感「必须考过前 3 关才解锁」的硬锁机制（会逼走有基础或想查参考工具的用户）。
  - **无感复习**：根据记忆半衰期在后台悄悄把错题混入后续练习，不抛出令人焦虑的「待复习 47 题」红点负债清单。
- **可复用设计法则**：
  - **微课 + 微练交替闭环**：每节微课 `1 概念 + ≤60 字 + 1 必点微交互`，课尾提供「双出口」（主按钮：`趁热练 30 秒 →`；次按钮：`继续看下一课`）。
  - **软引导 + 默认折叠 + 零硬锁**：用「起步 / 进阶拓展」标示阶段而非评价用户的词；进阶工具默认折叠减少首屏恐惧，但一点即开、永不硬锁，并配温和归因提示（如「认熟白键后再看会更轻松」）。

---

## 三、神经科学与音乐教学法（Neuroscience & Music Pedagogy）

### 1. 视觉节拍同步神经科学（Sensorimotor Synchronization）
- **来源**：Michael J. Hove et al. (2013); John R. Iversen et al. (2015) 关于视觉与听觉节拍同步精度的神经科学实验。
- **核心结论**：
  - 传统认知认为人类对听觉节拍的同步精度远高于视觉；实验证实，人眼确实很难跟准**离散闪烁的灯光**，但如果将视觉信号改为带有自然加减速的**连续运动轨迹**（如摆锤弧线、重力弹跳球），大脑运动皮层可提前预测触底/碰撞瞬间，**视觉同步精度可追平听觉节拍器**。
- **可复用设计法则**：
  - 面向静音/地铁场景的节拍器、律动引导或精准卡点交互，优先使用**大尺寸连续物理摆动/运动轨迹**，避免仅靠离散闪烁圆点。

### 2. 成人零基础钢琴课程体系对照
- **来源**：三大经典成人零基础教材大纲（Faber *Adult Piano Adventures* Book 1、Alfred *Basic Adult Piano* Book 1、Bastien *Piano for Adults* Book 1）与 MusicTheory.net 基础课程序列。
- **核心知识递进（前 4 周必修 vs. 进阶）**：
  - **第 1 周必学**：手指编号 1–5（拇指=1、小指=5）与左右手镜像 → 黑键 2+3 分组找白键 + 左低右高方向 → 锚点音（F3 / C4 / G4）与**线间级进/跳进读谱法**（线到间=邻键，同线/同间=隔一键）→ 基本音符时值、小节线、终止线、休止符与**附点通用规则**（延长原时值一半）。
  - **中期衔接**：音程（几度）概念 → 大小调色彩与三和弦结构（根-三-五）。
  - **进阶参考（切忌首日平铺劝退）**：单八度穿指音阶（Faber 第 12 单元才教）、和弦转位、五度圈（第二册才系统引入）。
- **可复用设计法则**：
  - 任何技能学习产品上线前，先用 2–3 套权威经典教材大纲做「前置依赖体检」：检查实操工具里用到的术语（如指法编号、纯五度、附点）是否已在入门课中前置讲清。

---

## 四、视觉工艺、反 AI 模板与工业设计（Visual Craft & Industrial Design）

### 1. 「两代 AI 审美模板（AI Slop）」特征与避坑
- **来源**：2024–2026 UX Collective (`uxdesign.cc`)、Medium 及开发者社区视觉复盘。
- **核心识别特征**：
  - **第一代 AI 味（Purple/Blue Gradient & Bento Slop）**：高饱和 Tailwind 蓝紫渐变、均分圆角白卡片、大投影、马卡龙浅底徽章、单调默认字重。
  - **第二代 AI 味（"Claude Aesthetic" / "Beige Internet"）**：反第一代时落入的新模板——暖米纸底（`#FAF8F4`）+ 高对比衬线大标题 + 砖红点缀 + 全大写英文等宽副标 + `01 / 02` 细线列表。在中文手机像素屏上混用面向印刷的 `Songti SC`（宋体）会导致横划断裂、字重断层，显得陈旧。
- **可复用设计法则**：
  - 底色极性干脆（纯白/冷浅灰、中性暗黑，或有明确物理工艺支撑的材质色）。
  - 中文 UI 优先使用现代无衬线（`PingFang SC` / `SF Pro`）配 `tabular-nums` 等宽数字处理动态读数（BPM、计时、毫秒误差）。
  - 用真实材质层次、克制的单一强调色与空间留白拉开层级，避免卡片套卡片或满屏装饰性细线框。

### 2. Dieter Rams / Braun 工业设计原则在触屏中的取舍
- **来源**：Dieter Rams 工业设计十原则（*Less, but better*、*Good design is honest*），结合 Braun T3 / ET66、Teenage Engineering OP-1 Field / EP-133、Panic Playdate 工艺拆解。
- **核心法则**：
  - **保留服务触感与辨识度的「外衣」**：喷砂/拉丝微材质边框（兼作防 iOS 边缘侧滑误退护栏）、高对比清晰视窗、3D 键帽按压下沉感、克制的单一高饱和主动作色（如 Braun 焦橙）。
  - **砍掉抢占有效高度的「假装饰」**：在寸土寸金的手机屏幕上，假喇叭开孔、四角装饰螺丝、无意义的铭牌字、在非计分页面死灰不亮的 LED 栏，都违背「少但更好」；指示灯应做成贴边微米级嵌入灯带（0 纵深浪费）。

### 3. 高瘦竖屏（19.5:9）与紧凑复古屏的比例与 1-bit 符号学
- **来源**：Delta Emulator 竖屏皮肤规范（`edgeToEdge`）、Game Boy Pocket / Panic Playdate (400×240 1-bit Sharp Memory LCD)、TE OP-1 / Elektron Digitakt 128×64 OLED 硬件拆解。
- **核心数据与规律**：
  - 成熟竖屏掌机/模拟器**绝不拉长紧凑屏幕去填满高瘦手机**；经典掌机屏占比稳定在 **28%–38%**，剩余 **62%–72%** 用于安全区、中控与舒适的下盘输入区。
  - **1-bit 单色屏层次法**：无灰阶时，靠「**实黑（当前焦点）+ 有序网点抖动（历史/预告/幽灵态）+ 充足负空间留白**」建立 300ms 扫读层级，以实时几何隐喻（波形、游标、偏移轨）替代文字读数。

### 4. Web 端「伪触觉（Pseudohaptics）」设计
- **事实依据**：iOS Safari 不支持 `navigator.vibrate()`（仅 Android Chrome 部分支持）。
- **可复用设计法则**：
  - 在 `pointerdown` 发生的第 `0ms` 触发 **1–2px 视觉下沉 + 瞬时反显**，并叠加 Web Audio 实时合成的 **10–25ms 低音量过滤噪声机械轻响**，无需物理马达即可在全平台营造清脆触感。

---

## 五、轻量音频、渲染与跨端工程模式（Lightweight Engineering）

### 1. Web Audio 零抖动双时钟调度（Lookahead Scheduler）
- **来源**：Chris Wilson, *A Tale of Two Clocks — Scheduling Web Audio with Precision*。
- **核心原理**：
  - JS 主线程定时器（`setInterval` / `setTimeout`）易受渲染与 GC 阻塞产生明显节拍漂移。
  - 采用低频 JS 轮询（每 `25ms` 检查一次）提前把未来 `100ms` 内的音符排期到硬件音频线程的 `AudioContext.currentTime`，实现亚毫秒级稳定节拍。
- **移动端补充避坑**：
  - 必须在用户首次 `pointerdown` / `touchstart` 回调内**同步**执行 `audioCtx.resume()` 解锁 iOS Safari 与微信内置浏览器音频，并在 `visibilitychange` 切回前台时恢复上下文。
  - iOS Safari 与微信小程序 `decodeAudioData` 对 Ogg/Opus 支持不完整，音频采样统一使用 **MP3 / AAC**。

### 2. 零 DOM 领域核心与极轻量跨端渲染（Web ↔ 微信小程序）
- **来源**：微信小程序官方文档（WXML 与 Canvas 2D 能力边界）、Bravura SMuFL 开源字体规范（`steinbergmedia/bravura`, SIL OFL-1.1）、Salamander Grand Piano 公共领域采样集、Bundlephobia 包体实测对比。
- **关键实测边界**：
  - 重型生态库（VexFlow + Bravura.woff2 316KB、abcjs、OSMD、Tone.js、React 全家桶）对首屏加载与微信小程序 2MB 主包压力极大。
  - 微信小程序 WXML **不支持内联 `<svg>`**，且 Canvas 2D 的 `Path2D` **不支持传入 SVG 路径字符串** `new Path2D("M...")`。
- **可复用工程架构**：
  - **纯 TS 零 DOM 核心层（`src/core/`）**：所有领域计算、坐标布局、命中检测、状态机与词典数据零浏览器依赖，跨端 100% 复用。
  - **离线预解析矢量指令元组**：将必需矢量字形预先转成纯数字绘图指令（`['M', x, y]` / `['C', ...]`），布局引擎输出扁平 `DrawOp[]`，Web 端渲染为内联 `<svg>`，小程序端直接由 Canvas 2D 重放，实现零字体请求与极小体积。
  - **双级轻量音频**：0 字节 Web Audio 多谐波合成音确保离线毫秒级发声 + 后台懒加载 6–8 个稀疏单声道 MP3 采样通过 `playbackRate` 变调提供原声质感。

---

## 六、标杆产品与开源项目速查表（Benchmarks）

### 1. 消费级产品 UX 拆解速查
| 产品 | 核心可借鉴机制 | 对应理论支撑 |
| :--- | :--- | :--- |
| **Duolingo Music** | 3 秒直达 5 键中音 C 弹奏；2022 树状改单一线性 Path 消除菜单疲劳；同局内自动淡出键标；按范围动态只显示 5–7 个宽琴键；4px 琴键立体厚度 | Doer Effect、Fading Scaffolding、HLR、Hoober 触控宽容度 |
| **Ableton Learning Music** | 倒置教学法：先点响交互体验，再出 1–2 句概念解释 | Paradox of the Active User、Doer Effect |
| **Brilliant.org** | 消灭静态文字幻灯片（Carousel of Doom），15 秒内给必成微交互 | Fogg Behavior Model（Micro-win） |
| **Simply Piano / Flowkey / Melodics** | Wait Mode 解除速度焦虑；停顿 3 秒自动亮起「黄色犹豫提示」；基础到进阶清晰分层 | Sweller CLT、Aleven Help-Seeking |
| **Note Rush / Clefs** | 锚点音渐退提示；答对零额外点击自动流转；3 分钟自适应每日打卡 | Testing Effect、Expertise Reversal |
| **Koala Sampler / Ableton Note / GarageBand iPhone** | 底部留给高频大尺寸乐器/鼓垫，全局控制放顶部；水平滑块替代虚拟旋钮 | Hoober 拇指热区、Norman 自然映射 |
| **Perfect Ear / EarMaster / 音壳（反面警示）** | 功能全面但首页像厚重题库，零基础因选择过载与菜单疲劳迅速卸载 | Choice Overload、Knowles Need to Know |

### 2. 开源技术参考速查
| 项目 | 仓库 / 方向 | 最值得借鉴的架构模式 |
| :--- | :--- | :--- |
| **OpenEar** | `ShacharHarshuv/open-ear` | 组合式 `Exercise` 工厂与统一题型注册表 |
| **SightFlash** | `Michael-Miao99/sightflash` | S1–S5 移动端识谱递进阶梯 |
| **earpath** | `abeage1/earpath-app` | 零后端、零采样的 7 阶听音渐进路线 |
| **ftrain/sightreading** | `ftrain/sightreading` | 按教学大纲程序化生成无限练习题（无静态曲库包袱） |
| **DaCapo / music-workbook** | `ya-luotao/dacapo` | 区分无限时精准模式（Wait）与严格对拍模式（Rhythm） |
| **MrNovado/circle-of-5ths** | `MrNovado/circle-of-5ths` | 单张交互式 SVG 五度圈联动调号、关系小调与顺阶和弦 |
| **WeBeat** | `Dtheme/WeBeat` | 微信小程序 `wx.createWebAudioContext` 纯合成低延迟节拍器 |

---

## 七、跨项目通用设计自检清单（原型评审前 2 分钟核对）

1. **首屏 30 秒检验（活跃用户悖论 + Doer Effect）**：纯新手打开后，能否在 30 秒内零注册、不读长文就动手完成一次有反馈的微交互？
2. **3 秒目的感检验（Knowles Need to Know）**：每个模块或关卡入口是否都有一句 `≤14 字` 的人话说明「练什么 → 现实用在哪」？
3. **作答态纯净检验（NN/g 横幅盲视 + Mayer 一致性原则）**：进入核心操作/答题态后，常驻说明是否已清零？屏内所有动效和组件是否都通过「实时响应 + 核心映射 + 300ms 可读」三问？
4. **直接操作检验（Don Norman 自然映射 + 分离注意力效应）**：是否存在「屏内写字指着屏外抽象按钮」或跨页变含义的变色龙按钮？
5. **触控热区底线检验（Apple HIG / Material / WCAG 2.2 / MIT Touch Lab）**：全站所有常驻交互控件在长短双屏（如 `375×812` & `375×667`）下是否都 `≥44px`（至少 `≥36px`）且间距 `≥8px`？
6. **拇指区与防误触检验（Steven Hoober）**：高频主输入是否在下半屏舒适区？低频高危操作（如全局静音/返回）是否远离高频输入区并保留 `≥24px` 隔离带？
7. **脚手架退场检验（Sweller 专业知识反转 + Aleven 求助研究）**：新手辅助提示是否支持随熟练度自动渐退或卡壳自动救援，而非全丢给顶栏一排手动开关？
8. **零硬锁分级检验（SDT 自我决定理论）**：进阶内容是否做到了「默认折叠不吓退新手，但一点即开不硬锁老手」？
9. **视觉运动节拍检验（Hove / Iversen 神经科学）**：若有静音卡点或节奏引导，是否用了连续运动轨迹而非离散闪灯？
10. **装饰开销检验（Dieter Rams）**：有没有纯装饰外壳元素抢走有效内容或按钮高度？
11. **反 AI 模板检验**：是否避开了蓝紫 Bento（一代 AI 味）与暖米宋体+砖红+大写英文副标（二代 AI 味）？
12. **前置依赖体检（教材对照法）**：实操页面中出现的每一个专业术语或操作规则，是否都能在入门引导中找到极简前置解释与一键直达？
