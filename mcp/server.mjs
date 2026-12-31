/**
 * Claude 启动的 MCP 服务器：只递话。收到工具调用就转给开着的 ShaderMind，把结果送回去；
 * 自己不渲染、不读着色器、不写任何文件。ShaderMind 那头是 src-tauri/src/mcp.rs（端口）和 src/mcp/（干活的）。
 *
 * 为什么要隔这一层：Claude 会把它启动的程序一直开着，直接启动 ShaderMind.exe 的话更新安装、重新编译都会失败。
 *
 * 标准输出只能有协议内容，要打日志用 console.error。
 */
import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const APP_IDENTIFIER = "com.shadermind.desktop";
/** 多久没认出对面是 ShaderMind 就当连不上 */
const HELLO_TIMEOUT = 3000;
/** ShaderMind 最多 60 秒就会回话，这里再多等一点兜底 */
const REPLY_TIMEOUT = 65_000;

const NOT_RUNNING = "ShaderMind 没开着、刚启动还没准备好，或者设置里的「让 Claude 连进来」没打开";
const CUT_OFF = "ShaderMind 做到一半断开了（被关掉，或者「让 Claude 连进来」关了），这次没有结果";
const TIMED_OUT = "超时，这次没做。可能是着色器太重，或者前面还有别的在排队";

// ---------------------------------------------------------------- 连 ShaderMind

function configDir() {
  if (process.platform === "win32") return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), APP_IDENTIFIER);
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", APP_IDENTIFIER);
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), APP_IDENTIFIER);
}

/** 端口文件：先正式版，再开发版。SHADERMIND_MCP_FILE 指了哪个就只认哪个（测试用的副本） */
function portFiles() {
  const only = process.env.SHADERMIND_MCP_FILE;
  return only ? [only] : ["mcp.json", "mcp-dev.json"].map((name) => join(configDir(), name));
}

/** 每次调用都重新读文件、重新连：ShaderMind 重启后端口和口令都换了，Claude 不用跟着重启 */
async function ask(tool, args) {
  for (const file of portFiles()) {
    let address;
    try {
      address = JSON.parse(await readFile(file, "utf8"));
    } catch {
      continue;
    }
    const reply = await talk(address, tool, args);
    if (reply) return reply;
  }
  return { ok: false, error: NOT_RUNNING };
}

/** 连一次，问一句，断开。连不上、口令不对、对面不是 ShaderMind（崩溃留下的旧文件）都返回 null */
function talk({ port, token }, tool, args) {
  return new Promise((resolve) => {
    let greeted = false;
    let left = "";
    const socket = connect({ host: "127.0.0.1", port });
    const finish = (reply) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(reply);
    };
    let timer = setTimeout(() => finish(null), HELLO_TIMEOUT);
    const send = (value) => socket.write(JSON.stringify(value) + "\n");

    socket.setEncoding("utf8");
    socket.on("connect", () => send({ token }));
    socket.on("data", (chunk) => {
      left += chunk;
      // 每次只会有一行：对方等我们说完才接着说
      if (!left.endsWith("\n")) return;
      let message;
      try {
        message = JSON.parse(left);
      } catch {
        return finish(greeted ? { ok: false, error: CUT_OFF } : null);
      }
      left = "";
      if (greeted) return finish(message);
      if (message?.app !== "ShaderMind") return finish(null);
      greeted = true;
      clearTimeout(timer);
      timer = setTimeout(() => finish({ ok: false, error: TIMED_OUT }), REPLY_TIMEOUT);
      send({ tool, args });
    });
    // 断开和出错都会走到 close
    socket.on("error", () => {});
    socket.on("close", () => finish(greeted ? { ok: false, error: CUT_OFF } : null));
  });
}

/** ShaderMind 的回话 → MCP 的结果：文字，有图就带上图 */
async function call(tool, args) {
  const reply = await ask(tool, args);
  if (!reply.ok) return { isError: true, content: [{ type: "text", text: String(reply.error) }] };
  const { text, image } = reply.value;
  return {
    content: [...(image ? [{ type: "image", data: image, mimeType: "image/jpeg" }] : []), { type: "text", text }],
  };
}

// ---------------------------------------------------------------- 工具

const server = new McpServer(
  { name: "shadermind", version: "1.0.0" },
  {
    instructions:
      "ShaderMind 是用户在用的 GLSL 着色器编辑器。画平面的写法和 Shadertoy 一样，入口是 mainImage；" +
      "画 3D 模型表面的入口是 mainSurface，预览是可以旋转的模型。" +
      "说到「我现在这个着色器」时先用 shadermind_look 看，代码以它给的为准，不要对着磁盘上的旧文件说话。",
  },
);

const tabId = z.number().int().positive().describe("标签编号，shadermind_look 里列的那个；不给就是当前标签");

server.registerTool(
  "shadermind_look",
  {
    title: "看 ShaderMind",
    description:
      "看用户的 ShaderMind 里现在是什么：开着哪些标签、当前标签的完整代码（包括没保存的，滑块拧到哪儿也在里面）、" +
      "编译通过没有和报错的行号、四个纹理槽、预览画布的大小和时间，画的是 3D 模型时还有哪个模型、从哪边看。只看，什么都不改。",
    inputSchema: {
      tab: tabId.optional(),
      code: z.boolean().optional().describe("要不要带上代码，默认要"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  (args) => call("look", args),
);

/** 着色器从哪来的三种写法 */
const code = z
  .string()
  .describe(
    "直接给代码，入口二选一。平面：和 Shadertoy 一样写 mainImage。" +
      "3D 模型表面：void mainSurface(out vec4 fragColor, in vec3 pos, in vec3 normal, in vec2 uv)，" +
      "可以用 uniform vec3 iCameraPos（相机位置）和 iLightDir（指向光源的单位向量），不用声明；" +
      "都在模型空间，左手系（x 右、y 上、z 背离观察者，正面朝 −z），normal 在背面不翻转，fragColor.a 是不透明度，光照自己算。" +
      "要变形模型时另写 void mainVertex(inout vec3 pos, inout vec3 normal, in vec2 uv)，改好的 pos、normal 传给 mainSurface，改了形状要自己重算 normal。" +
      "两个都写按 mainImage 画",
  );
const file = z.string().describe("着色器文件的绝对路径（.glsl、.frag、.fs、.fsh、.txt），代码长的时候用它");

server.registerTool(
  "shadermind_shoot",
  {
    title: "拍 ShaderMind 的画面",
    description:
      "用用户的显卡按给定的时间和参数画几帧，拼成一张图：一列一个时间点，一行一组参数，最多 16 帧。" +
      "看动画就多给几个 times；比较参数就给几个 rows。在后台画，用户的预览、代码、纹理槽都不变。" +
      "mainSurface 的代码固定画在球上，用默认的视角和光。",
    inputSchema: {
      tab: tabId.optional(),
      code: code.optional(),
      file: file.optional(),
      times: z.array(z.number()).optional().describe("时间点（iTime，秒），1 到 8 个，默认 [1.3]"),
      rows: z
        .array(
          z.object({
            label: z.string().optional().describe("写在这一行上面的字"),
            params: z
              .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
              .optional()
              .describe('这一行改哪些参数，例如 { "AUTO_PLAY": "0", "PROGRESS_VALUE": "0.45" }。只能改最外层的 const 和 #define，只影响这次拍'),
            mouse: z.array(z.number()).optional().describe("[x, y]，0 到 1，左下角是原点，当成鼠标一直按在那里；不给就是没点过。对 mainSurface 的代码不适用"),
          }),
        )
        .optional()
        .describe("1 到 4 行，默认一行、什么都不改"),
      width: z.number().optional().describe("每一帧多宽（像素），128 到 1024，默认 320；拼起来超过 2000 像素会自动画小"),
      aspect: z.number().optional().describe("宽 ÷ 高，默认和用户的预览画布一样"),
      images: z
        .record(
          z.string(),
          z.union([
            z.string(),
            z.null(),
            z.object({
              path: z.string(),
              wrap: z.enum(["clamp", "repeat"]).optional(),
              filter: z.enum(["linear", "nearest"]).optional(),
            }),
          ]),
        )
        .optional()
        .describe('这次纹理槽放什么图：{ "0": "图片的绝对路径" }（clamp、linear），或 { "0": { "path", "wrap", "filter" } }；null 是空槽；没写的槽用界面上现在的'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  (args) => call("shoot", args),
);

server.registerTool(
  "shadermind_put",
  {
    title: "把着色器放进 ShaderMind",
    description:
      "把写好的着色器放进用户的 ShaderMind，让用户自己看、自己拧参数。先编译，编不过不放，报错会还给你。" +
      "同一个 name 再放一次，会更新你上次放的那个标签；用户改过或正看着的不会动，会另开一个。" +
      "只放在新标签里，不改用户的标签、文件和纹理槽。",
    inputSchema: {
      name: z.string().describe("标签上显示的名字，不超过 60 个字；改同一个着色器时一直用同一个名字"),
      code: code.optional(),
      file: file.optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  (args) => call("put", args),
);

await server.connect(new StdioServerTransport());
