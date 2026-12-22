/**
 * 让 Claude 连进来：前端这一侧。Rust（src-tauri/src/mcp.rs）管端口，收到请求发事件过来，这里做完再交回去。
 * 开关打开时才加载（main.ts 的 syncMcp），关掉时 destroy。规则见《ShaderMind 接 MCP 技术方案.md》。
 */
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { SlotInfo } from "../channels";
import { McpError } from "./error";
import { look, type CompileState, type TabInfo } from "./look";

/** 这里需要从 ShaderMind 拿到的东西 */
export interface McpHost {
  courseActive(): boolean;
  tabs(): TabInfo[];
  /** 当前标签的编译情况 */
  compileState(): CompileState;
  slots(): SlotInfo[];
  /** 自由模式的预览：画布上一次的像素宽高、iTime、是不是暂停 */
  preview(): { width: number; height: number; time: number; paused: boolean };
}

/** 设置里那行小字 */
export type McpStatus = { kind: "waiting" } | { kind: "visited"; at: Date } | { kind: "failed"; reason: string };

interface Request {
  id: number;
  /** Rust 发出请求的时刻（毫秒时间戳） */
  sentAt: number;
  tool: string;
  args: unknown;
}

/** 交给 Claude 的结果：一段文字，拍照时还有一张 JPEG（base64） */
interface Reply {
  text: string;
  image?: string;
}

type Args = Record<string, unknown>;

/** 开关关着时设置里写「没开」；status 为 null 就是没开 */
export function statusText(status: McpStatus | null): string {
  if (!status) return "没开";
  if (status.kind === "failed") return `开不起来：${status.reason}`;
  if (status.kind === "waiting") return "开着，还没人来过";
  return `开着，上次 ${status.at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })} 来过`;
}

export class McpLink {
  private destroyed = false;
  private unlisten: (() => void) | null = null;

  constructor(
    private readonly host: McpHost,
    private readonly onStatus: (status: McpStatus) => void,
  ) {
    void this.start();
  }

  private async start(): Promise<void> {
    try {
      const unlisten = await listen<Request>("mcp-request", (event) => void this.receive(event.payload));
      if (this.destroyed) return unlisten();
      this.unlisten = unlisten;
      // 先接好事件再开端口，不然最早的请求没人接
      await invoke("mcp_start");
      if (!this.destroyed) this.onStatus({ kind: "waiting" });
    } catch (err) {
      if (!this.destroyed) this.onStatus({ kind: "failed", reason: String(err) });
    }
  }

  /** 关掉开关：不再监听，正在做的做到下一步就停手 */
  destroy(): void {
    this.destroyed = true;
    this.unlisten?.();
    void invoke("mcp_stop").catch((err) => console.warn("关掉 MCP 端口失败", err));
  }

  private async receive({ id, tool, args }: Request): Promise<void> {
    this.onStatus({ kind: "visited", at: new Date() });
    let value: Reply | null = null;
    let error: string | null = null;
    try {
      value = await this.run(tool, (args ?? {}) as Args);
    } catch (err) {
      if (!(err instanceof McpError)) console.error(err);
      error = err instanceof McpError ? err.message : `ShaderMind 自己出错了：${String(err)}`;
    }
    if (this.destroyed) return;
    await invoke("mcp_reply", { id, value, error }).catch((err) => console.warn("MCP 的结果交不回去", err));
  }

  private async run(tool: string, args: Args): Promise<Reply> {
    switch (tool) {
      case "look":
        return this.look(args);
      default:
        throw new McpError(`这个版本的 ShaderMind 没有「${tool}」`);
    }
  }

  private async look(args: Args): Promise<Reply> {
    const version = await getVersion();
    const { host } = this;
    const state = {
      version,
      dev: import.meta.env.DEV,
      course: host.courseActive(),
      tabs: host.tabs(),
      compile: host.compileState(),
      slots: host.slots(),
      preview: host.preview(),
    };
    return { text: look(state, args.tab as number | undefined, args.code !== false) };
  }
}
