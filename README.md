# ShaderMind

写 GLSL 片段着色器的桌面编辑器：左边写代码，右边马上出画面，还能看清画面是怎么一步步算出来的。

写法和 [Shadertoy](https://www.shadertoy.com/) 一样，单 pass 的代码可以直接粘进来。

![左边是代码，右边是实时画面](docs/images/main.png)

**[下载最新版](https://github.com/SunMoonTrain/ShaderMind/releases/latest)**（Windows，一般选 `setup.exe`）

## 能做什么

### 边写边看

- 停下来就自动编译；写错了画面停在上一次的结果，错误标在出错的那一行
- 单击数字出滑条，单击颜色出取色板，按住 `Alt` 左右拖数字，画面跟着变
- 补全、悬停说明、多光标，快捷键和 VS Code 一样
- 4 个纹理槽，把图片拖到预览上就能用

### 3D 模型

入口写 `mainSurface()`，预览就变成可以旋转的球、方块、平面或圆环，用来写护盾、溶解、卡通渲染。再写一个 `mainVertex()` 还能让模型变形。

![溶解：写在 3D 模型表面的着色器](docs/images/model.png)

### 双击变量，看这一步的结果

想知道某个变量算出来是什么样，双击它就行，旁边弹出它的图和数值范围。

![双击 ring，弹出这一步算出来的图](docs/images/peek.png)

### 公式视图

把代码画成一张图：从坐标到最后的颜色，每一步都有实时预览，点开能看到对应的公式。在 设置 → 功能 里打开。

![依赖图：每个变量一个盒子，盒子里是它的实时画面](docs/images/formula.png)

### 课程模式

从坐标、形状讲到噪声、合成和游戏里常用的效果，共 8 级 35 节，再加 3D 模型的光照、溶解、护盾、顶点变形 3 级 13 节。每节有讲解、填空和挑战，写完当场和目标画面比对。在 设置 → 功能 里打开，课程文件夹选仓库里的 `course/`。

![课页：左边讲解，中间写代码，右边是自己的画面和目标](docs/images/course.png)

### 和 Claude 一起写

都默认关闭，要用时在设置里打开：

- **AI 助手**：用一句话说想要的效果，Claude 直接改编辑器里的代码，还能翻译成 Unity URP 的 shader。需要自己的 Anthropic API 密钥
- **让 Claude 连进来**：Claude 桌面版或 Claude Code 能看到你正在写的代码、拍几帧画面、把新着色器放进新标签，见[下面](#让-claude-连进来)

## 第一个着色器

```glsl
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    fragColor = vec4(uv, 0.5 + 0.5 * sin(iTime), 1.0);
}
```

`iTime`、`iResolution`、`iMouse`、`iChannel0`～`iChannel3` 这些都和 Shadertoy 一致，[完整列表在手册里](docs/manual.md#内置-uniform)。目前只支持单 pass，没有 Buffer A–D、声音和立方体贴图。

常用快捷键：

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl+Shift+P` | 命令面板，所有功能都能搜到 |
| `Ctrl+O` / `Ctrl+S` | 打开 / 保存 |
| `Shift+Alt+F` | 格式化代码 |
| `Ctrl+R` | 时间归零 |
| `Ctrl+,` | 设置 |

## 让 Claude 连进来

1. 在 设置 → 功能 → Claude 里打开「让 Claude 连进来」。
2. 装好 [Node.js](https://nodejs.org/) 18+，下载这个仓库，在里面运行 `npm install`。
3. 告诉 Claude 去哪里找它（路径换成你自己的）。Claude Code 运行下面这行；桌面版的配置写法见[手册](docs/manual.md#让-claude-连进来)。

```bash
claude mcp add shadermind --scope user -- node C:/你的路径/ShaderMind/mcp/server.mjs
```

端口只在本机开，要口令才能连。Claude 不会改你自己的标签、文件和设置。

## 从源码运行

需要 [Node.js](https://nodejs.org/) 18+、[Rust](https://rustup.rs/) 1.77+ 和 [Tauri 的系统依赖](https://tauri.app/start/prerequisites/)。

```bash
npm install
npm run tauri dev     # 开发模式
npm test              # 测试
npm run tauri build   # 打包
```

## 更多

- [使用手册](docs/manual.md)：每个功能的详细说明、全部快捷键、配置文件在哪
- [开发说明](docs/development.md)：项目结构、几个实现上的取舍
- [课程内容的第三方素材](course/THIRD-PARTY.md)

用 [Tauri 2](https://tauri.app/)、[CodeMirror 6](https://codemirror.net/) 和 WebGL2 做的。许可证是 [MIT](LICENSE)。
