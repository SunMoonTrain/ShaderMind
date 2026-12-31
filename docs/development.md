# ShaderMind 开发说明

功能怎么用见[使用手册](manual.md)。

## 从源码运行

需要 [Node.js](https://nodejs.org/) 18+、[Rust](https://rustup.rs/) 1.77+，以及
[Tauri 的系统依赖](https://tauri.app/start/prerequisites/)（Windows 上是 WebView2 + MSVC 生成工具）。

```bash
npm install
```

开发模式（热更新）：

```bash
npm run tauri dev
```

单元测试（vitest）：

```bash
npm test
```

打包安装程序：

```bash
npm run tauri build
```

产物在 `src-tauri/target/release/bundle/` 下（`target/` 被 git 忽略，编辑器的文件树里可能看不到）：

- `nsis/ShaderMind_<版本>_x64-setup.exe`：安装向导，一般用这个
- `msi/ShaderMind_<版本>_x64_zh-CN.msi`：MSI 包，适合批量部署

## 项目结构

```
ShaderMind/
├─ index.html              页面骨架：顶栏 / 编辑区 / 预览区 / 状态栏
├─ docs/                   使用手册 manual.md、开发说明 development.md、课程模式的方案 course-plan.md（以它为准）、README 用的图
├─ ShaderMind 接 MCP 技术方案.md   让 Claude 连进来的方案（以它为准）
├─ mcp/server.mjs          Claude 启动的 MCP 脚本：只递话，把调用转给开着的 ShaderMind
├─ course/                 课程内容：course.json、公共函数库 common.glsl、第三方许可 THIRD-PARTY.md、每节一个文件夹（L级-序号-id，用到的图在里面的 assets/）
├─ package.json
├─ vite.config.ts          Vite 配置（固定 1420 端口供 Tauri 连接）
├─ tsconfig.json
├─ scripts/
│  └─ render-icon.mjs      按规格绘制应用图标：各尺寸 PNG、icon.ico、标题栏用的 SVG
├─ src/                    前端
│  ├─ main.ts              入口：串起编辑器、渲染器、纹理槽、命令、快捷键、文件与配置读写
│  ├─ renderer.ts          WebGL2 渲染器：编译着色器、管理 4 个纹理、rAF 循环（时钟可以几个渲染器共用）、按需截一帧（当前画面或固定时间，AI 助手用）、探针版着色器、按固定时间读回 8 位像素（课程判定用）、显卡上下文丢了以后停手和恢复重建
│  ├─ atlas.ts             一批小图怎么排进一张图集：读回的耗时看面积，少留空白（纯函数）
│  ├─ renderer.test.ts     显卡上下文丢失和恢复、后台编译、节点预览、模型和平面来回切的单元测试
│  ├─ model/               模型模式（代码只定义 mainSurface 时，预览是 3D 模型）
│  │  ├─ mesh.ts           四种模型的顶点、法线、uv（纯函数）
│  │  ├─ orbit.ts          相机、光、缩放的计算，读配置，写给 AI 看的视角说明（纯函数）
│  │  ├─ painter.ts        绘制：顶点缓冲、多重采样缓冲、浮点小图，画完恢复 WebGL 状态
│  │  ├─ turning.ts        在画面上拖动、滚轮：转视角、移光、缩放（自由模式和课页共用）
│  │  ├─ vertex.ts         代码写了 mainVertex 时，拼出它自己的顶点着色器（纯函数）
│  │  └─ *.test.ts         绕序、uv 方向、投影、拖动方向、顶点着色器拼接的单元测试
│  ├─ knob.ts              拖参数用：把正在拖的数换成 uniform，改写用到它的 const
│  ├─ live-knob.ts         拖参数时什么时候编那一份、什么时候只传数值、什么时候退回重新编译
│  ├─ knob.test.ts、live-knob.test.ts  它们的单元测试
│  ├─ updates.ts           检查更新：什么时候查、比版本号、状态的文字
│  ├─ latest-job.ts        后台的活同一时间只做一份，做完接着做最新的（改代码、探针的后台编译用）
│  ├─ latest-job.test.ts   它的单元测试
│  ├─ thumbs.ts            文件缩略图：缓存的键（文件名哈希 + 内容哈希）、读缓存、排队在后台渲染、保存时换图（读写和渲染从外面给）
│  ├─ thumbs.test.ts       缩略图的排队、缓存、失败和重试的单元测试
│  ├─ fake-gl.ts           测试用的假 WebGL2 上下文：能模拟上下文丢失和恢复
│  ├─ channels.ts          纹理槽的 UI（预览标题栏的「纹理」按钮 + 浮层，只显示绑了的通道）、拖放命中测试与图片上传
│  ├─ channel-usage.ts     代码里用到了哪几个 iChannelN（纹理槽的「用到了但没绑定」警告用）
│  ├─ channel-usage.test.ts  它的单元测试
│  ├─ git.ts               Git 信息（只读）：文件在 HEAD 里的内容、文件夹里改过 / 没跟踪的文件，以及给文件名上色用的状态表
│  ├─ git.test.ts          状态表的单元测试
│  ├─ glsl.ts              内置顶点着色器、片段着色器头部、按入口决定头部和画法（shaderMode）、示例代码、编译日志解析
│  ├─ config.ts            配置结构、字段收敛，以及对 Rust 命令的封装
│  ├─ tabs.ts              多文件标签的纯逻辑：从配置恢复、关掉后停在哪个、重命名检查、Claude 放代码时更新哪个标签还是另开
│  ├─ dialogs.ts           系统对话框都从这里开，好知道现在有没有开着的
│  ├─ settings.ts          编辑器设置的结构与默认值、字体预设与检测
│  ├─ settings.test.ts     预检备用时间点的解析、截帧自检默认值的单元测试
│  ├─ theme.css            设计变量：界面字号的根变量 --fs-ui，由它按比例算出各档字号（默认时最小 12、状态栏 12.5、次要 13、正文 14）、图标大小、间距、尺寸；圆角；5 套配色主题的颜色（每套一组，挂在 [data-theme] 上，含 6 个图标色和侧边栏底色）
│  ├─ styles.css           界面样式（颜色、圆角、间距、字号只引用 theme.css 里的变量，不写死数值）
│  ├─ assets/app-icon.svg  标题栏左上角的图标（由 render-icon.mjs 生成）
│  ├─ ai/                  AI 助手（开关关闭时不加载面板、不发请求）
│  │  ├─ api.ts            和 Rust 侧的接口：密钥状态 / 保存 / 删除、转发 Messages API 请求
│  │  ├─ prompt.ts         系统提示词（着色器约定取自 glsl.ts）、工具定义、消息组装、缓存断点、编译报错的行号校正
│  │  ├─ reply.ts          解读模型的一次回复：这一步能用哪个工具、能不能应用、不能时回给它什么
│  │  ├─ patch.ts          补丁应用器：修改块逐块精确匹配，有一块对不上就整次不应用
│  │  ├─ unity.ts          一键翻译：提示词（含「课程的例外」）、URP 模板（贴物体、全屏、模型着色器）、翻译结果的本地检查
│  │  ├─ fixtures/         模型着色器的翻译样例：在 Unity 2021.3 + URP 12 里编译、出图核对过
│  │  ├─ translate.ts      一键翻译的流程：调模型 → 本地检查没过就回传重给 → 显示结果（自由模式的助手和课页共用）
│  │  ├─ diff.ts           按行比较两版代码，生成面板里显示的差异；判断程序变没变，整段重写后报告数值变化
│  │  ├─ precheck.ts       截帧自检的本地预检：亮度均值 + 最大通道方差判断几乎全黑 / 全白 / 单色，判为单色时再看备用时间点
│  │  ├─ *.test.ts         补丁应用器、回复解读、报错行号校正、本地预检的单元测试（npm test）
│  │  └─ assistant.ts      一次请求的流程：组装上下文 → 调模型 → 对不上就回传重给 → 比对编辑器版本 → 应用 → 编译不过就回传报错修 → 截帧自检
│  ├─ formula/             公式视图（开关关闭时不加载）
│  │  ├─ skeleton.ts       解析 mainImage 或 mainSurface，每次赋值一行：变量编号、版本、源码范围、探针插入点
│  │  ├─ graph.ts          依赖图：版本链、代码块、输入类、合并、分层
│  │  ├─ notes.ts          源码注释：每条语句对应哪段注释
│  │  ├─ layout.ts         依赖图的布局：重心排序、上下位置、干线
│  │  ├─ sizing.ts         盒子里的图多大、小图画多少像素、名字的字号和截断
│  │  ├─ tex.ts            表达式 → TeX：翻译规则、类型推断（决定写 ⊙ 还是并列）、括号
│  │  ├─ probe.ts          探针版、预览版代码：在赋值后面插一句「记下这个值」，程序照常跑完，最后输出记下的值
│  │  ├─ paint.ts          一个量画成什么样：统计、自动范围、配色（CPU 版给小图，GLSL 版给大预览）
│  │  ├─ previews.ts       节点预览的调度：什么时候编译、每帧画哪几个、读回以后上色
│  │  ├─ pace.ts           节点预览画得多勤：看大预览掉没掉帧、主线程忙不忙
│  │  ├─ model.ts          跨线程传的数据结构；光标 → 公式行
│  │  ├─ worker.ts         后台解析线程
│  │  ├─ view.ts           把编辑器、后台解析、面板和探针串起来
│  │  ├─ peek.ts           双击的位置是哪个变量、该看它什么时候的值（peek-worker.ts 在后台线程跑它）
│  │  ├─ peek-view.ts      双击变量的悬浮窗里的图和说明
│  │  ├─ pass-slider.ts    悬浮窗里的滑条：循环里的变量选看第几圈
│  │  ├─ value-scale.ts    float 图下面的色带：悬浮窗和内容面板共用
│  │  └─ *.test.ts         骨架、翻译规则、探针版代码、配色、预览调度、依赖图、布局的单元测试（用液态玻璃做例子）
│  ├─ course/              课程模式（开关关闭时不加载）
│  │  ├─ model.ts          course.json、meta.json 的格式和每道题的配置
│  │  ├─ regions.ts        TODO 区：找区、能编辑的段、「保留」时把内容搬进新题目
│  │  ├─ metric.ts         判定指标：逐像素差、16×16 分块、挑战的缩小和模糊
│  │  ├─ judge.ts          离屏渲染：判定的四帧、讲解里的示意图、差异热力图
│  │  ├─ check.ts          课程内容的校验（content.test.ts 用它检查 course/，npm run check-course）
│  │  ├─ markdown.ts       lesson.md 的写法：标题、列表、公式、代码块、示意图
│  │  ├─ progress.ts       进度的数据结构：状态、尝试次数、学员代码、题目哈希
│  │  ├─ fs.ts             课程文件、图片和 progress.json 的读写（浏览器预览时从开发服务器读）
│  │  ├─ loader.ts         扫描课程文件夹、读一节课
│  │  ├─ export.ts         挑战代码带出课程：去掉写给课页的说明、存进库的文件名和开头注释、哈希的许可、翻译时给的约定
│  │  ├─ translate-dialog.ts 课页的「翻译成 Unity」浮层
│  │  ├─ view.ts           课程地图（含第 7 级起的筛选）和课页
│  │  └─ *.test.ts         TODO 区、判定指标、格式、校验、讲解写法、进度、离屏画布丢了显卡上下文的单元测试
│  ├─ mcp/                 让 Claude 连进来（开关关闭时不加载）
│  │  ├─ link.ts           接 Rust 转来的请求、排队、算超时，做完交回去
│  │  ├─ look.ts           看：标签、报错、纹理槽、预览写成一段文字
│  │  ├─ args.ts           拍、放的参数检查
│  │  ├─ camera.ts         拍照用的渲染器（自己的画布和 WebGL 上下文）
│  │  ├─ shoot.ts          拍：编译、逐帧画、控制图的大小
│  │  ├─ params.ts         改参数：替换最外层的 const 和 #define
│  │  ├─ sheet.ts          每帧画多大、拼成一张图
│  │  ├─ put.ts            放：编过了才交给 main.ts 放进标签
│  │  └─ *.test.ts         看的文字、参数检查、改参数、每帧大小的单元测试
│  ├─ editor/              编辑器
│  │  ├─ index.ts          组装 CodeMirror：可热切换的设置、诊断、光标信息
│  │  ├─ change-markers.ts 行号旁的 Git 改动标记、滚动条上的标记、点标记弹出的浮层和「撤回这处」
│  │  ├─ line-diff.ts      按行对比（Myers 差异算法）
│  │  ├─ *.test.ts         上面两个的单元测试
│  │  ├─ locks.ts          锁定区：只有给定的几段能改（课程模式的 TODO 区）
│  │  ├─ glsl-language.ts  GLSL 分词器、缩进、折叠、高亮样式
│  │  ├─ glsl-data.ts      关键字 / 类型 / 内置函数签名与中文说明 / 代码片段
│  │  ├─ peek.ts           双击变量弹出的悬浮窗：什么时候弹、什么时候关
│  │  ├─ shader-mode.ts    编辑器里的代码是不是模型模式：补全、悬停、着色跟着变
│  │  ├─ completion.ts     自动补全与悬停提示，扫描用户定义的函数和变量
│  │  ├─ decorations.ts    括号配对着色、颜色色块、拖动调值、折行悬挂缩进
│  │  ├─ sliders.ts        单击数字弹出的滑条、vec2 二维调节板与颜色取色板
│  │  ├─ keymap.ts         VS Code 风格快捷键
│  │  └─ themes.ts         5 套主题的清单；切主题就是换 <html data-theme>，颜色在 theme.css 里
│  └─ ui/
│     ├─ palette.ts        命令面板
│     ├─ settings-panel.ts 设置面板
│     ├─ ai-panel.ts       AI 助手面板：对话日志、token 用量、输入框
│     ├─ formula-panel.ts  公式浮窗：拖动、改大小、页签、公式行、高亮、探针按钮
│     ├─ formula-graph.ts  依赖图页签：画图、节点小图、平移缩放、选中高亮、内容面板
│     ├─ gpu-lost.ts       显卡重置时盖在预览上的提示（自由模式和课页共用）
│     ├─ preview-head.ts   预览卡片的标题栏：分辨率 / fps / iTime、暂停和归零（自由模式和课页共用）
│     ├─ status-strip.ts   编辑区卡片底部的编译状态条（自由模式和课页共用）
│     ├─ file-chip.ts      文件图标的后备样子（彩色方块 + 首字）：取哪个字、文件名怎么哈希到 6 个图标色之一
│     ├─ file-thumb.ts     文件图标：有缩略图显示缩略图，没有显示彩色方块；缩略图好了以后页面上同一个文件的图标一起换
│     ├─ thumb-render.ts   后台渲染缩略图的渲染器（自己的画布和 WebGL 上下文）；像素 → 40×40 的 PNG（取中心正方形）
│     ├─ title-tint.ts     标题栏渐变的颜色：从缩略图里取主色（跳过接近黑白灰的像素，按色相加权投票）
│     ├─ compile-dot.ts    编辑区顶部的编译状态小圆点（自由模式和课页共用）
│     ├─ tooltip.ts        悬停提示：接管元素上的 title，快捷键按键帽显示
│     └─ icons.ts          图标：统一用 Lucide（ISC 许可），线宽一致
└─ src-tauri/              Rust 侧
   ├─ Cargo.toml
   ├─ build.rs
   ├─ tauri.conf.json      窗口、CSP、打包配置
   ├─ capabilities/        权限清单
   ├─ icons/              应用图标，运行 node scripts/render-icon.mjs 重新生成
   └─ src/
      ├─ main.rs           入口
      ├─ git.rs            调本机 git（只读）：文件在 HEAD 里的内容、git status；不在仓库里、失败时返回空
      ├─ update.rs         检查更新：问 GitHub 最新发布的版本号，打开发布页
      ├─ mcp.rs            让 Claude 连进来的端口：只听 127.0.0.1、核对口令、把请求转给前端、超时兜底、写和删端口文件
      ├─ thumbs.rs         文件缩略图的缓存：读、写文件夹里的 .shadermind/thumbs/*.png（只碰这个缓存文件夹）
      └─ lib.rs            命令：配置和课程进度的读写、图片读取、文本文件读写、列目录，存进 shader 库用的判断在不在 / 建文件夹 / 复制文件（不覆盖）；AI 助手的密钥存取与请求转发
```

## 几个实现上的取舍

- **行号映射**：片段着色器头部是直接拼在用户代码前面的，而各家驱动对 `#line` 指令的处理并不一致，
  所以不发 `#line`，改为在解析编译日志时减去头部行数 —— 映射结果是确定的。
  头部行数随代码变：出现 `mainSurface` 的多两行（`headerLines`），没有出现的头部逐字不变。
- **模型模式看哪份代码**：编译失败或正在编译时，编辑器里的代码和画面可能不是同一份。模型下拉框、鼠标、底栏看画面上正在画的
  （`Renderer.showsModel`）；补全、悬停、着色、双击变量、公式视图、翻译看编辑器里的（`shaderMode`、`entryOf`、`modelOnly`）。
- **预览版、探针版代码要写明是不是模型**：它们自带 `main()`，`shaderMode` 看了会当成平面。所以由用户原来的代码判定，
  `ProbeSource.model` 一路传给编译函数，渲染器也记下来，显卡上下文恢复后照着重编。生成的代码要的输入加在头部最后一行，行号不变。
- **模型的小图**：画进带深度缓冲的浮点图集，不剔除、不混合，只留最近的表面，读回的就是真实数值。图集的 alpha 先清成 −1000000 表示背景，
  读回后先认背景（`isBackdrop`），再取循环圈数（`takePasses`）：次序反了，总圈数就成了 1000000。`vUV` 是贴图坐标，`gl_FragCoord` 改由小图在图集里的位置（`sm_cell`）换算。
  输出的小图例外：填背景色后按先背面后正面混合，颜色先截断到 0 到 1，才和 8 位的大预览一致；显卡没有 `EXT_float_blend` 时只混最近的表面。
- **模型画进自己的缓冲**：画布创建时没开深度和抗锯齿，事后改不了，改创建参数又会影响所有平面着色器。所以先画进 4 倍多重采样缓冲，
  合成一张单采样纹理，再搬到画布。多重采样缓冲直接搬到画布会报 `INVALID_OPERATION`，画面全黑。画完恢复深度、剔除、混合和 VAO，平面照旧画。
  多重采样加混合时，同一帧重画，少数像素会差 1/255（NVIDIA + Direct3D 11 上实测；去掉任何一个就没有），比较模型的画面要留这点余地。
- **模型用左手系**：和 Unity 一致，按 `pos`、`normal` 写的图案搬过去不用翻转。三角形从外侧看是逆时针，用叉积算朝向时符号和右手系的示例相反。
- **mainVertex**：整份代码再编进顶点着色器一遍（`model/vertex.ts`），头部行数和片段着色器一样，报错行号不用另算。片段着色器的入口去掉，
  顶点着色器里没有的 `discard`、`fwidth`、`gl_FragCoord`、带偏移的 `texture` 换成等价的或 0。没写 `mainVertex` 时用公用的顶点着色器和原来的网格，画面不变；写了才用分得细的方块和平面。
- **iCameraPos 的颜色**：分词器一行一行认，不知道整份代码是不是模型模式。它总给 `iCameraPos`、`iLightDir` 单独的标记，
  颜色由编辑器上的类名 `sm-surface` 决定：没有这个类时和普通变量一样。
- **图片以 data URL 传给前端**（`load_image` 命令），而不是开放 asset 协议，
  这样不必为任意路径放开文件访问范围。
- **编译失败不替换 program**：`Renderer.compile()` 只有在链接成功后才换掉当前 program，
  所以出错时渲染循环继续用旧的着色器画，不会黑屏。
- **拖参数时不重新编译**：把正在拖的数换成 uniform 编一份（点开滑条就开始编），之后每次只传数值（`knob.ts`、`live-knob.ts`）。
  全局 `const` 的初始值不能用 uniform，所以受影响的全局 `const` 改成普通变量、在 `mainImage` 开头赋值，函数里的只去掉 `const`。
  编不过（比如这个数当了数组大小）就退回每次重新编译。这一份没编好时不编真正的代码，两份抢着编重的着色器要多等一倍；等超过 0.3 秒，预览上边写明正在编译。
  停下来编的是编辑器里真正的代码，编好换回去；截图、缩略图用的一直是它
- **后台编译，但一次只编一份**：重的着色器编一次要一两秒，拖滑条时新代码来得比编译快。每来一份就顶掉前一份的话永远编不完，
  所以正在编的编完、画面换上，中间的跳过，接着编最新的（`LatestJob`）。换标签时才顶掉正在编的。
  作废的程序等编完再删：Direct3D 上删一个正在编的程序会等它编完，画面跟着停住。
  AI 助手改完代码后仍是同步编译，它要马上拿到报错、接着截图
- **显卡上下文丢了不崩**：显卡重置（循环太重或停不下来时 Windows 会把显卡重启）、驱动更新都会让 WebGL 上下文丢掉。
  丢了以后 `Renderer` 编译、画、读回都不碰 GL，预览上盖一层提示；浏览器恢复上下文后自己重建（顶点着色器、VAO、
  四个纹理槽照原来的图和采样方式），照丢之前最后一次编译成功的代码和探针接着画，界面再按编辑器里现在的代码编一遍。
  循环引起的重置，浏览器可能不再让这一页用 WebGL，这时只能重启，所以提示里写明重启前先改掉那段循环。
  这时 AI 助手照样发请求、应用改动（比如让它把卡住显卡的循环改轻），但写明这次没法编译检查、截帧自检，不当成通过。
  `dispose()` 主动还回去的上下文不提示、不恢复。
- **纹理恢复在首帧之后**才开始，不拖慢启动。
- **主题只换 CSS 变量**：语法高亮和编辑器外观都引用 `var(--…)`，切主题不需要重建编辑器；
  其它设置（字体、换行、补全等）放在 CodeMirror 的 Compartment 里，改动时只重配对应部分。
- **编译错误没有列号**：驱动只给行号，所以波浪线优先画在错误信息里用引号标出的记号上
  （如 `'nosuchfunc' : no matching overloaded function`），找不到才标整行。
