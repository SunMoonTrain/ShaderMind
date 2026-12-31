/**
 * 发给模型的上下文：固定不变的系统提示词、工具定义，以及每次请求的消息。
 *
 * 系统提示词里的着色器约定直接取自 glsl.ts（拼接头部原文、头部行数），
 * 改了头部这里会跟着变，不会和编译器的实际行为对不上。
 */
import { FRAGMENT_HEADER, HEADER_LINES, SURFACE_HEADER, headerLines, shaderMode, type ShaderDiagnostic } from "../glsl";
import type { ContentBlockParam, MessageParam, MessageParams, Tool } from "./api";
import { diffLines } from "./diff";
import { describeFailure, type EditBlock, type EditFailure } from "./patch";
import { atSeconds, type FlatFrames } from "./precheck";
import type { ReferenceImage } from "./reference";

/** 内置 uniform 的含义，和 renderer.ts 每帧上传的值一致。名字和类型见头部原文。 */
export const UNIFORM_MEANINGS: [string, string][] = [
  ["iResolution", "画布的像素尺寸（已乘 DPR）；z 恒为 1.0。画布比例由用户在预览区设置，不一定是 16:9"],
  ["iTime", "运行秒数，用户可以暂停或归零"],
  ["iTimeDelta", "上一帧耗时（秒），暂停时为 0"],
  ["iFrameRate", "当前帧率"],
  ["iFrame", "帧序号（int）"],
  ["iMouse", "鼠标像素坐标，左下角为原点。xy：按住左键时的位置，松开后保持；zw：按下的位置，按住时 z 为正、松开后为负；从没点过时全为 0"],
  ["iDate", "本地日期：年、月（0 起）、日、当天已过秒数"],
  ["iChannel0..iChannel3", "四个纹理槽，一律是 sampler2D；空槽是 1×1 黑色纹理"],
  ["iChannelResolution[4]", "各槽位纹理的像素尺寸，空槽为 vec3(1.0)"],
  ["iChannelTime[4]", "各槽位的播放时间，等于 iTime"],
  ["iSampleRate", "固定 44100"],
  ["vUV", "画布 uv，整个画布 0..1，左下角为原点（ShaderMind 扩展，Shadertoy 没有）"],
];

const header = FRAGMENT_HEADER.trimEnd();

export const SYSTEM_PROMPT = `你是 ShaderMind 里的着色器助手。ShaderMind 是一个带实时预览的 GLSL 片段着色器编辑器：用户用一句话描述想要的效果或修改，你给出代码，程序会立刻编译并显示画面。

## ShaderMind 的着色器约定（取自程序源码，必须遵守）

- 语言是 GLSL ES 3.00（WebGL2）。只写片段着色器，顶点着色器是程序内置的（画 3D 模型时可以另写 \`mainVertex\` 变形顶点，见下面）。
- 编译前，程序会把下面这段共 ${HEADER_LINES} 行的头部原样拼在用户代码前面。所以代码里不要写 \`#version\`、\`precision\`，也不要再声明这些 uniform、\`vUV\`、\`fragColor\`，否则会重复定义：

\`\`\`glsl
${header}
\`\`\`

- 代码里出现 \`mainSurface\` 时（注释里的不算），头部末尾还有下面几行，同样不要再声明；没有出现时这两个名字不存在：

\`\`\`glsl
${SURFACE_HEADER.trimEnd()}
\`\`\`

- 入口有两种，一份代码只写一种：\`mainImage\` 画铺满画布的平面，\`mainSurface\` 画 3D 模型的表面。选哪种：编辑器里已有代码时沿用它的入口，不要换；编辑器为空时写 mainImage，只有用户明确要求用在物体、模型上（比如「给一个球做护盾」）才写 mainSurface。两种都定义时程序按 mainImage 画。
- 平面的入口和 Shadertoy 一样写 \`void mainImage(out vec4 fragColor, in vec2 fragCoord)\`。fragCoord 是像素坐标，左下角为原点，像素中心落在 .5 上。程序会在代码末尾自动补上真正的 \`main()\`，并把输出的 alpha 固定为 1.0。也可以不写 mainImage、自己写 \`void main()\` 并直接写全局输出 \`fragColor\`，但优先用 mainImage。
- 模型的入口写 \`void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv)\`，预览是一个可以旋转的模型，用户在球、方块、平面、圆环里选：
  - 坐标系是和 Unity 一样的左手系：x 向右，y 向上，z 背离观察者，模型正面朝 −z。所有量都在模型空间，旋转的是相机，按 pos 计算的图案附着在表面上。球的半径是 0.5，方块和平面的边长是 1，圆环的外半径是 0.5。
  - \`pos\`：表面位置。\`normal\`：外法线，单位长度，在背面不翻转，用 \`gl_FrontFacing\` 判断正反面。\`uv\`：模型的贴图坐标，0 到 1。
  - \`iCameraPos\`：相机位置，视线方向是 \`normalize(iCameraPos - pos)\`。\`iLightDir\`：指向光源的单位向量。光照由代码自己计算，程序不加。
  - \`fragColor.a\` 是不透明度，会和后面的内容混合；先画背面再画正面，半透明和 \`discard\` 的地方看得到内壁。背景是深灰色，由程序画。
  - 要改变模型的形状（波动、膨胀、尖刺），另写 \`void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv)\`，在每个顶点上执行，改好的 pos、normal 传给 mainSurface。它只能和 mainSurface 一起写；用户没要求变形就不要写。改了形状要同时重算 normal，不然光照还是原来的形状。它和 mainSurface 共用常量、辅助函数和内置 uniform，但各有一份全局变量，不能靠全局变量传值；里面 \`dFdx\`、\`dFdy\`、\`fwidth\` 恒为 0，\`discard\` 不起作用，\`gl_FragCoord\` 恒为 0。方块的棱、面是分开的顶点，沿法线推开会裂开。
  - 其余内置 uniform 不变，只有两处不同：\`iMouse\` 恒为 0，\`vUV\` 等于 uv。屏幕坐标用 \`gl_FragCoord.xy\`。
- 内置 uniform 的含义（按 mainImage 说明）：
${UNIFORM_MEANINGS.map(([name, meaning]) => `  - \`${name}\`：${meaning}`).join("\n")}
- 另有宏 \`HW_PERFORMANCE\`（值为 1）。
- 只支持单 pass：没有 Buffer A–D、Common、Sound 标签页，也没有立方体贴图、视频、键盘等输入。只能使用上面列出的内置名字，不要引用其它不存在的 uniform；需要可调参数就在代码里用 const 或 #define 定义。

## 怎么回复

- 用户消息里会给出编辑器里此刻的完整代码，每行前面带「行号| 」前缀，前缀只用来定位，不属于代码。用户可能在两次请求之间手改过代码，一律以这份代码为准。
- 用户可能附上一张当前预览画面的截图，方便说「中间这块太亮」「左上角那团」这样的指代：先看图找到用户说的是哪里，再对照代码判断是哪段算出来的。截图的上方就是画布的上方，左下角对应 fragCoord = (0, 0)；截图只是第 iTime 秒的一帧，看不出运动快慢。画面是 3D 模型时，消息里会写明是哪个模型、从哪边看。
- 用户也可能附上一到几张参考图（消息里会写明哪几张是参考图）：那是想要的效果，不是现在的画面。先看清参考图里的形状、颜色、明暗分布、边缘软硬、层次和构图，再用程序化的方法（距离场、噪声、渐变、极坐标等）在着色器里还原它的观感；不要把参考图当成纹理去采样（iChannel 里没有这张图）。参考图是静止的，用户在文字里说了要动起来再加动画。文字要求和参考图冲突时以文字为准。
- 每次回复都必须调用一次工具，不要只用文字回复：
  - 编辑器里已有代码时，默认用 edit_shader：用「查找-替换」修改块只改需要改的地方，不要整段重写。
  - 例外：这次要改的地方遍布整份代码时（比如把全部注释翻译成中文、统一整份代码的格式和命名），用 write_shader 给出改完的完整代码，因为修改块要把旧代码和新代码各写一遍，这种改动输出会翻倍，还可能超过回复上限被截断。这时这次没要求改的逻辑和数值（包括用户手改过的）都要原样保留。修复编译错误、本地检查打回的重改和自检都不能用这个例外。
  - 编辑器为空时，先调用 write_shader 写出完整代码。
  - write_shader 的 code 是完整的着色器源码：不带行号前缀，不带 Markdown 代码块标记，不能用「其余不变」之类的话省略任何部分。
  - summary 用一句中文说明这次整体做了什么。
- edit_shader 修改块的写法：
  - old 必须从当前代码原样复制：不带行号前缀，空格、缩进、标点完全一致，并且在当前代码里只出现一次。尽量短，通常是一到几整行；某一行在代码里出现了不止一次，就多带一行上下文。
  - new 是替换后的文本。要插入新代码，就把插入点旁边的一行放进 old，在 new 里把这一行和新代码一起写出来；要删除，就让 new 里不含被删的部分。
  - 每个修改块都对照同一份当前代码定位，彼此不能重叠。
  - explain 用一句中文说明这一块改了什么。
  - 只要有一块对不上，整次修改都不会应用；工具会返回哪一块为什么对不上，按说明修正后把这次的修改块全部重新给一遍。
- 修改应用后程序会立刻编译。编译不过时，工具结果里会给出报错（行号已换成编辑器里的行号）和改完后的完整代码：只修这些报错，不改效果，也不要靠删掉出错的整段代码来绕过报错；修改块对照这份新代码来写。一开始编辑器为空的请求，修复时可以用 edit_shader 只改出错的地方，也可以用 write_shader 给出修好后的完整代码。
- 通过编译后，程序会按固定的时间点截一帧检查。截帧时 iTime 固定，iMouse 全为 0（等于没点过），iDate 固定为 2000 年 1 月 1 日 0 点过 iTime 秒，所以截到的画面不一定和用户此刻的预览一样。画面是 3D 模型时，模型是用户现在选的那个，视角和光固定为默认，并且跳过下面的本地检查：
  - 先在本地看画面是不是几乎全黑、全白或只有一种颜色（第一个时间点是的话会再看几个别的时间点，都是才算）。是的话工具结果会直接告诉你（比如「画面几乎全黑」）并附上当前代码，这时找出原因，用修改工具改代码；如果画面本来就该这样，就给一个空的 edits，在 summary 里说明原因。
  - 本地检查通过后，可能把这一帧发给你自检，这时（也只有这时）调用 check_frame：这只是某一秒的一帧，对照用户的要求，只判断静止画面能看出的问题——颜色、位置、形状、亮度；运动快慢、节奏、闪烁这些一帧里看不出来，留给用户判断，不要因此改代码。周期效果这一刻可能正好在一轮的开头或结尾：先对照代码算出这个时间点该是什么样，再判断。matches 表示是否符合；problems 用一句中文写看出的问题，符合时写「无」；不符合时在 edits 里给出修改块（写法同 edit_shader，old 对照现在的代码），符合时 edits 为空数组。这时工具结果一般不带完整代码，只列出你最近一次看到完整代码之后改过的行，没列出的行没有变。
- 只改实现这次要求所必需的部分；其余代码、注释、命名、格式，以及用户手改过的数值都原样保留。
- 写能直接通过编译的代码：GLSL ES 3.00 里 int 和 float 不会自动转换（写 1.0 而不是 1），函数先定义后使用，循环上限用常量。`;

/**
 * 请求内容按「不变的在前，变化的在后」排列，因为提示词缓存是前缀匹配，前面变一个字节，后面全部失效：
 * 工具（TOOLS，固定不变）→ 系统提示词（只有角色和规则）→ 历史对话（只追加）→ 最后一条 user 消息（这次的代码、报错、截图）。
 *
 * system 的最后一个内容块上打第一个断点：工具排在它前面，两者一起缓存，所有请求都能读到。
 */
export function systemFor(cache: boolean): MessageParams["system"] {
  return cache ? [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }] : SYSTEM_PROMPT;
}

/**
 * 这次调用实际发出去的消息：在倒数第二条 user 消息的最后一个内容块上打第二个断点，它和它之前的对话都缓存下来，
 * 下一次调用从这里读。不打在最后一条 user 消息上：那条带着这次的代码、报错或截图，下一步不一定用得上，
 * 等它成了倒数第二条（说明确实还有下一次调用）再写。只有一条 user 消息时前面没有历史，不打。
 *
 * upTo：只看前 upTo 条消息来定位。自检调用传上一次普通调用时的条数，断点留在已经写过的位置，只读不写：
 * 自检通常是这次请求的最后一次调用，再往后写也读不到。不能干脆不打：修过几轮再自检时，已经缓存的代码就读不到了。
 *
 * 传入的 messages 不动：断点每次调用往后挪一条，留在原对象上会越攒越多（一次请求最多 4 个）。
 * 断点本身不算内容，挪动它不影响缓存，也不算改历史。
 */
export function withHistoryBreakpoint(messages: MessageParam[], upTo = messages.length): MessageParam[] {
  const users = messages.slice(0, upTo).flatMap((message, i) => (message.role === "user" ? [i] : []));
  const target = users.at(-2);
  if (target === undefined) return messages;
  return messages.map((message, i) => {
    if (i !== target) return message;
    const blocks = (typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content) as ContentBlockParam[];
    const marked = { ...blocks[blocks.length - 1], cache_control: { type: "ephemeral" } } as ContentBlockParam;
    return { ...message, content: [...blocks.slice(0, -1), marked] } as MessageParam;
  });
}

export const EDIT_SHADER_TOOL: Tool = {
  name: "edit_shader",
  description: "编辑器里已有代码时使用：给出若干「查找-替换」修改块，只改需要改的地方。",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      edits: {
        type: "array",
        description: "修改块，彼此不能重叠",
        items: {
          type: "object",
          properties: {
            old: {
              type: "string",
              description: "从当前代码原样复制的一段：不带行号前缀，空格缩进完全一致，在当前代码里只出现一次",
            },
            new: { type: "string", description: "替换后的文本" },
            explain: { type: "string", description: "一句中文：这一块改了什么" },
          },
          required: ["old", "new", "explain"],
          additionalProperties: false,
        },
      },
      summary: { type: "string", description: "一句中文，说明这次整体做了什么" },
    },
    required: ["edits", "summary"],
    additionalProperties: false,
  },
};

export const WRITE_SHADER_TOOL: Tool = {
  name: "write_shader",
  description: "编辑器为空时，或这次要改的地方遍布整份代码时（比如翻译全部注释、统一格式）使用：提交完整的着色器代码。",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      code: { type: "string", description: "完整的着色器源码，不带行号前缀，不带 Markdown 代码块标记，不能省略任何部分" },
      summary: { type: "string", description: "一句中文，说明这次做了什么" },
    },
    required: ["code", "summary"],
    additionalProperties: false,
  },
};

/** 截帧自检：返回 {符合, 问题, 修改块} */
export const CHECK_FRAME_TOOL: Tool = {
  name: "check_frame",
  description: "只在程序发来自检截图时使用：对照用户的要求检查这一帧，返回是否符合、看出的问题，不符合时给出修改块。",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      matches: { type: "boolean", description: "这一帧是否符合用户的要求（只看静止画面能判断的部分）" },
      problems: { type: "string", description: "一句中文：看出的问题；符合时写「无」" },
      edits: {
        type: "array",
        description: "不符合时的修改块，写法同 edit_shader，old 对照现在的代码；符合时为空数组",
        items: (EDIT_SHADER_TOOL.input_schema.properties as Record<string, { items: unknown }>).edits.items,
      },
    },
    required: ["matches", "problems", "edits"],
    additionalProperties: false,
  },
};

export interface CheckFrameInput {
  matches: boolean;
  problems: string;
  edits: EditBlock[];
}

/** 一次请求用哪种方式改代码：开始时编辑器里有代码就用修改块，为空就写整段 */
export type Mode = "edit" | "write";

export const modeFor = (source: string): Mode => (source.trim() ? "edit" : "write");

/**
 * 请求里的工具：固定这三个、固定这个顺序，每次都是这同一个数组，不按状态增减。工具排在缓存前缀的最前面，
 * 少一个或换个顺序，后面的缓存全部失效；同一段对话中途换工具还会被当成改了历史，前面的思考块失效，有的账号直接 400。
 *
 * 每一步能用哪个由程序把关（下面几个 *StepTools 和 reply.ts）。
 */
export const TOOLS: Tool[] = [EDIT_SHADER_TOOL, WRITE_SHADER_TOOL, CHECK_FRAME_TOOL];

type ToolName = "edit_shader" | "write_shader" | "check_frame";

/**
 * 第一步能用的工具：编辑器为空时只能写整段。已有代码时默认用修改块（提示词这么要求），
 * 但改动遍布整份代码时，修改块要把新旧代码各写一遍，输出翻倍还容易超上限，所以也接受整段；
 * 整段重写后面板会报告数值有没有变（diff.ts 的 describeChange），手调过的参数被动了能看出来。
 */
export function firstStepTools(mode: Mode): ToolName[] {
  return mode === "edit" ? ["edit_shader", "write_shader"] : ["write_shader"];
}

/**
 * 编译修复、本地预检不通过后重改时能用的工具。编辑器为空开始的请求两个都接受：
 * 那时的代码全是模型自己刚写的，用修改块只改出错的地方更省，整段重写也冲不掉手改。
 */
export function fixStepTools(mode: Mode): ToolName[] {
  return mode === "edit" ? ["edit_shader"] : ["edit_shader", "write_shader"];
}

/** 截帧自检那一步只接受 check_frame */
export const CHECK_STEP_TOOLS: ToolName[] = ["check_frame"];

export interface EditShaderInput {
  edits: EditBlock[];
  summary: string;
}

export interface WriteShaderInput {
  code: string;
  summary: string;
}

// 驱动日志里的位置：「ERROR: 0:27: …」中的 27 是拼上头部之后的完整源码行号
const LOG_POSITION = /^\s*(ERROR|WARNING)\s*:\s*\d+\s*:\s*(\d+)\s*:/i;

/**
 * 把编译错误整理成回传给模型的原文：行号减去头部的 skipped 行，换成编辑器里的行号。
 * parseShaderLog 会把越界的行号夹到最后一行，这里从原始日志重新算，落在用户代码之外的单独说明。
 */
export function formatCompileErrors(diagnostics: ShaderDiagnostic[], source: string, skipped = headerLines(shaderMode(source))): string[] {
  const entry = shaderMode(source).model ? "mainSurface" : "mainImage";
  const userLines = source.split("\n").length;
  return diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => {
      const m = LOG_POSITION.exec(d.raw);
      if (!m) return d.raw.trim() || d.message;
      const line = Number(m[2]) - skipped;
      if (line < 1) return `ERROR: （位置在程序拼接的头部里）: ${d.message}`;
      if (line > userLines) return `ERROR: （位置在程序自动补上的 main() 入口里，多半是 ${entry} 的写法不对）: ${d.message}`;
      return `ERROR: 0:${line}: ${d.message}`;
    });
}

/** 应用了修改但编译不过时回给模型的内容（接在它上一次工具调用后面的 tool_result） */
export function compileFailureFeedback(errors: string[], source: string, mode: Mode): string {
  return [
    "修改已应用，但编译失败（报错里的行号就是下面这份代码的行号）：",
    ...errors,
    "",
    currentCodeBlock(source),
    "",
    "请只修这些编译错误，不要改变效果，也不要靠删掉出错的整段代码来绕过报错。",
    fixHint(mode),
  ].join("\n");
}

/** 修改工具的提示：一开始编辑器为空的请求，修的时候两个都能用 */
const fixHint = (mode: Mode) =>
  mode === "edit"
    ? "调用 edit_shader 给出修改块，old 对照上面这份代码。"
    : "可以调用 edit_shader 只改出错的地方（old 对照上面这份代码），也可以调用 write_shader 给出修好后的完整代码。";

/** 本地预检不通过时回给模型的内容（接在它上一次工具调用后面的 tool_result）：flat 是所有判为单色的时间点 */
export function precheckFeedback(flat: FlatFrames, source: string, mode: Mode): string {
  const [first, ...others] = flat.times;
  return [
    `修改已应用并通过编译，但按第 ${first.toFixed(2)} 秒（iTime 固定）截的这一帧${flat.message}。${others.length ? `又看了${atSeconds(others)}，也都是这样。` : ""}`,
    "常见原因：颜色没有写进 fragColor、亮度或系数太小、坐标算错导致图形画在画面外、除以零或 NaN。",
    "",
    currentCodeBlock(source),
    "",
    "请找出原因并修改，让画面符合用户的要求。",
    fixHint(mode),
    "如果画面本来就该是这样（比如用户要的就是一种纯色、周期效果这一刻正好在一轮的开头、效果要更晚才出现），就调用 edit_shader 给一个空的 edits，在 summary 里说明原因，不要为此改效果。",
  ].join("\n");
}

/**
 * 自检时告诉模型现在的代码。完整代码它已经看过（seen：发请求时的代码、它自己整段写的、报错或预检打回时发给它的），
 * 再发一遍要多付整份代码的全价输入，所以只发之后改了什么；差异比整份代码还长时才发整份。
 */
function codeSince(seen: string, source: string): string {
  if (seen === source) return "现在的代码就是你最近一次看到的完整代码，之后没有再改。";
  const marks = { same: " ", add: "+", del: "-" };
  const changes = diffLines(seen, source)
    .hunks.map((hunk) => hunk.map((line) => `${marks[line.kind]} ${line.newLine ?? ""}| ${line.text}`).join("\n"))
    .join("\n…\n");
  if (changes.length >= numberLines(source).length) return currentCodeBlock(source);
  return [
    `现在的代码共 ${source.split("\n").length} 行。你最近一次看到完整代码之后改了下面这些地方，其余的行没有变。行首 + 是现在的行，- 是已经删掉的行，空格是没变的上下文；「行号| 」是现在的行号，这些都不属于代码：`,
    "```diff",
    changes,
    "```",
  ].join("\n");
}

/**
 * 截帧自检：接在模型上一次工具调用后面的 tool_result，内容是这一帧的截图（放在文字前面）、用户的要求和之后改了什么。
 * seen：模型最近一次看到的完整代码。flat：这一帧之前判为单色、被换掉的时间点。
 */
export function selfCheckContent(
  request: string,
  frame: FrameAttachment,
  source: string,
  seen: string,
  flat: FlatFrames | null = null,
  references = 0,
): (ImageBlock | { type: "text"; text: string })[] {
  const text = [
    `修改已应用并通过编译。上面是按第 ${frame.time.toFixed(2)} 秒（iTime 固定）截的一帧，缩成 ${frame.width}×${frame.height} 像素。${flat ? `${atSeconds(flat.times)}${flat.message}，所以换了这个时间点。` : ""}${modelNote(frame, "固定的默认视角和光，不是用户现在看的角度")}`,
    "",
    `用户的要求：${request}`,
    ...(references
      ? [`用户还附了 ${references} 张参考图（在这次请求的第一条消息里）：也对照参考图看形状、颜色、明暗分布是否接近，不要求逐像素一样。`]
      : []),
    "",
    "请对照要求检查这一帧：只判断静止画面能看出的问题（颜色、位置、形状、亮度）；运动快慢、节奏、闪烁一帧里看不出来，留给用户判断。",
    "周期效果这一刻可能正好在一轮的开头或结尾（比如圆环还缩在中心）：先对照代码算出这个时间点该是什么样，和要求对不上才算不符合。",
    "调用 check_frame：matches 表示是否符合；problems 用一句中文写看出的问题，符合时写「无」；不符合时在 edits 里给出修改块（old 对照现在的代码），符合时 edits 为空数组。",
    "",
    codeSince(seen, source),
  ].join("\n");
  return [jpegBlock(frame.data), { type: "text", text }];
}

/** 修改块对不上时回给模型的说明（作为 tool_result 的错误内容） */
export function patchFailureFeedback(failures: EditFailure[], edits: EditBlock[]): string {
  const lines = failures.map((failure) => {
    const old = edits[failure.index]?.old ?? "";
    const shown = old.length > 200 ? `${old.slice(0, 200)}…` : old;
    const hint =
      failure.reason === "not_found"
        ? "。old 必须从当前代码原样复制，不带行号前缀，空格和缩进也要一致"
        : failure.reason === "multiple"
          ? "。多带一行上下文，让它只出现一次"
          : "";
    return `- ${describeFailure(failure)}${hint}\n  这一块的 old 是：「${shown}」`;
  });
  return [
    "修改块没有应用，代码保持原样（只要有一块对不上，整次修改都不应用）：",
    ...lines,
    "请对照前面给出的当前代码，重新调用 edit_shader，把这次的修改块全部重新给一遍（对上了的块也要重新给）。",
  ].join("\n");
}

/** 修改块写到一半被截断时回给模型的说明：被截断的回复不进对话，这是接在原来那条 user 消息后面的新消息 */
export const TRUNCATED_EDIT_FEEDBACK =
  "你上一次的回复用修改块写到一半就超过了输出上限，被截断了，没有应用。这次要改的地方太多，修改块放不下：请调用 write_shader 给出改完的完整代码，不要再用 edit_shader。";

/** 过去的一轮：只留用户的原话和模型的一句话说明。 */
export interface Turn {
  request: string;
  summary: string;
}

/**
 * 下一次请求要带的历史：最多 turns 轮。不是每次滑动一轮：开头一变，后面对话的缓存全部失效，每次都白写一遍。
 * 满了才一次去掉前面一半，中间几次请求开头不变，只在后面追加。
 */
export function trimHistory(history: Turn[], turns: number): Turn[] {
  if (turns <= 0) return [];
  return history.length > turns ? history.slice(history.length - Math.ceil(turns / 2)) : history;
}

/** 代码加上「行号| 」前缀；行号右对齐，方便模型和报错对上。 */
export function numberLines(source: string): string {
  const lines = source.split("\n");
  const width = String(lines.length).length;
  return lines.map((line, i) => `${String(i + 1).padStart(width)}| ${line}`).join("\n");
}

/** 回传给模型的整份代码 */
export function currentCodeBlock(source: string): string {
  return [`现在编辑器里的代码（共 ${source.split("\n").length} 行）：`, "```glsl", numberLines(source), "```"].join("\n");
}

/** 「附上当前画面」的截图 */
export interface FrameAttachment {
  /** JPEG 的 base64（不带 data: 前缀） */
  data: string;
  /** 截图尺寸 */
  width: number;
  height: number;
  /** 截图时的 iTime（秒） */
  time: number;
  /** 画面是 3D 模型时，哪个模型、从哪边看（describeView）；画平面时没有 */
  model?: string | null;
}

const modelNote = ({ model }: FrameAttachment, extra = "") => (model ? `画面是 3D 模型：${model}${extra && `（${extra}）`}。` : "");

export interface RequestContext {
  request: string;
  source: string;
  canvas: { width: number; height: number };
  history: Turn[];
  /** 这份代码现在的编译错误（formatCompileErrors 整理过，行号是编辑器行号）；能编译时为空 */
  errors: string[];
  frame?: FrameAttachment;
  /** 用户附的参考图（想要的效果） */
  references?: ReferenceImage[];
}

type ImageBlock = { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } };
const jpegBlock = (data: string): ImageBlock => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });

/** 参考图和当前画面放在同一条消息里，按顺序编号说明哪张是哪张 */
function imageLegend(references: ReferenceImage[], frame: boolean): string {
  if (!references.length) return "";
  const n = references.length;
  const refs = n === 1 ? "第 1 张图" : `第 1–${n} 张图`;
  const sizes = references.map((r) => `${r.width}×${r.height}`).join("、");
  const tail = frame ? `第 ${n + 1} 张是当前预览画面的截图。` : "";
  return `\n\n${refs}是我附的参考图（${sizes} 像素），是我想要的效果，不是现在的画面。${tail}`;
}

/** user 消息一律用内容块的写法：打断点时不用换写法，前后两次请求的同一条消息除了断点逐字节相同 */
export function buildMessages(ctx: RequestContext): MessageParam[] {
  const messages: MessageParam[] = [];
  for (const turn of ctx.history) {
    messages.push({ role: "user", content: [{ type: "text", text: turn.request }] });
    messages.push({ role: "assistant", content: turn.summary });
  }

  const code = ctx.source.trim()
    ? `编辑器里此刻的代码（共 ${ctx.source.split("\n").length} 行）：\n\`\`\`glsl\n${numberLines(ctx.source)}\n\`\`\``
    : "编辑器现在是空的，请从头写一个完整的着色器。";
  const errors = ctx.errors.length
    ? `\n\n注意：这份代码现在编译不过（报错里的行号就是上面代码的行号），这次修改也要让它能通过编译：\n${ctx.errors.join("\n")}`
    : "";
  const frame = ctx.frame
    ? `\n\n附上了当前预览画面的截图：第 ${ctx.frame.time.toFixed(2)} 秒（iTime），截图缩成 ${ctx.frame.width}×${ctx.frame.height} 像素。${modelNote(ctx.frame)}` +
      (ctx.errors.length ? "代码现在编译不过，截图是上一次编译成功时的画面。" : "")
    : "";
  const references = ctx.references ?? [];
  const legend = imageLegend(references, !!ctx.frame);
  const text = `${code}${errors}\n\n预览画布当前是 ${ctx.canvas.width}×${ctx.canvas.height} 像素。${frame}${legend}\n\n我的要求：${ctx.request}`;
  // 图片放在文字前面：参考图在前，当前画面在后
  const images = [...references.map((r) => jpegBlock(r.data)), ...(ctx.frame ? [jpegBlock(ctx.frame.data)] : [])];
  messages.push({ role: "user", content: [...images, { type: "text", text }] });
  return messages;
}
