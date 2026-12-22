/**
 * 让 Claude 连进来：前端这一侧。Rust（src-tauri/src/mcp.rs）管端口，收到请求发事件过来，这里做完再交回去。
 * 开关打开时才加载（main.ts 的 syncMcp），关掉时 destroy。规则见《ShaderMind 接 MCP 技术方案.md》。
 */
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { SlotInfo } from "../channels";
import { baseName, readTextFile } from "../config";
import { sourceRef, type Args } from "./args";
import { Camera } from "./camera";
import { McpError, TIMED_OUT } from "./error";
import { findTab, look, type CompileState, type TabInfo } from "./look";
import { checkCourse, put, putName, type PutResult } from "./put";
import { shoot } from "./shoot";

/** 一个请求从 Rust 发出来算起最多做多久（毫秒）。Rust 等 60 秒，这边先停手，两边说的才一致 */
const TIME_LIMIT = 55_000;

/** 这里需要从 ShaderMind 拿到的东西 */
export interface McpHost {
  courseActive(): boolean;
  tabs(): TabInfo[];
  /** 当前标签的编译情况 */
  compileState(): CompileState;
  slots(): SlotInfo[];
  /** 自由模式的预览：画布上一次的像素宽高、iTime、是不是暂停 */
  preview(): { width: number; height: number; time: number; paused: boolean };
  /** 放进标签：更新还是新开、换不换过去都在这一下里定 */
  put(name: string, source: string): PutResult;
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

/** 开关关着时设置里写「没开」；status 为 null 就是没开 */
export function statusText(status: McpStatus | null): string {
  if (!status) return "没开";
  if (status.kind === "failed") return `开不起来：${status.reason}`;
  if (status.kind === "waiting") return "开着，还没人来过";
  return `开着，上次 ${status.at.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })} 来过`;
}

const unixLines = (text: string) => text.replace(/\r\n?/g, "\n");

export class McpLink {
  private destroyed = false;
  private unlisten: (() => void) | null = null;
  private readonly camera = new Camera();
  /** 用拍照渲染器的事一件一件做：前面的都做完了它才 resolve */
  private queue: Promise<unknown> = Promise.resolve();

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
    this.camera.dispose();
    void invoke("mcp_stop").catch((err) => console.warn("关掉 MCP 端口失败", err));
  }

  private async receive({ id, sentAt, tool, args }: Request): Promise<void> {
    this.onStatus({ kind: "visited", at: new Date() });
    let value: Reply | null = null;
    let error: string | null = null;
    // 看时间差，不靠计时器：窗口藏起来时计时器会被放慢
    const check = () => {
      if (this.destroyed) throw new McpError("「让 Claude 连进来」关掉了，这次没做");
      if (Date.now() - sentAt > TIME_LIMIT) throw new McpError(TIMED_OUT);
    };
    try {
      value = await this.run(tool, (args ?? {}) as Args, check);
    } catch (err) {
      if (!(err instanceof McpError)) console.error(err);
      error = err instanceof McpError ? err.message : `ShaderMind 自己出错了：${String(err)}`;
    }
    if (this.destroyed) return;
    await invoke("mcp_reply", { id, value, error }).catch((err) => console.warn("MCP 的结果交不回去", err));
  }

  private async run(tool: string, args: Args, check: () => void): Promise<Reply> {
    switch (tool) {
      case "look":
        return this.look(args);
      case "shoot":
        return this.inTurn(check, () =>
          shoot(args, {
            camera: this.camera,
            slots: () => this.host.slots(),
            preview: () => this.host.preview(),
            source: (given) => this.source(given),
            check,
          }),
        );
      case "put":
        // 明摆着放不了的先说，不用排队、编译
        checkCourse(this.host.courseActive());
        putName(args);
        return this.inTurn(check, () =>
          put(args, {
            camera: this.camera,
            slots: () => this.host.slots(),
            source: (given) => this.source(given),
            courseActive: () => this.host.courseActive(),
            put: (name, source) => this.host.put(name, source),
            check,
          }),
        );
      default:
        throw new McpError(`这个版本的 ShaderMind 没有「${tool}」`);
    }
  }

  /** 排队等前面的做完再做 */
  private inTurn<T>(check: () => void, job: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(() => {
      check();
      return job();
    });
    this.queue = turn.catch(() => {});
    return turn;
  }

  /** tab、code、file 指的是哪份代码。换行统一成 \n，和编辑器里一样 */
  private async source(args: Args): Promise<{ source: string; title: string }> {
    const from = sourceRef(args);
    if (from.kind === "tab") {
      const tab = findTab(this.host.tabs(), from.id);
      return { source: tab.source, title: tab.name };
    }
    if (from.kind === "code") return { source: unixLines(from.code), title: "给的代码" };
    try {
      return { source: unixLines(await readTextFile(from.path)), title: baseName(from.path) };
    } catch (err) {
      throw new McpError(`文件读不了：${from.path}：${String(err)}`);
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
