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
      "ShaderMind 是用户在用的 GLSL 着色器编辑器（写法和 Shadertoy 一样，入口是 mainImage）。" +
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
      "编译通过没有和报错的行号、四个纹理槽、预览画布的大小和时间。只看，什么都不改。",
    inputSchema: {
      tab: tabId.optional(),
      code: z.boolean().optional().describe("要不要带上代码，默认要"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  (args) => call("look", args),
);

await server.connect(new StdioServerTransport());
