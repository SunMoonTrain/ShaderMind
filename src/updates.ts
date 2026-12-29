import { invoke } from "@tauri-apps/api/core";

/** 启动后过这么久才自动查：先让画面和文件加载完 */
const FIRST_CHECK_MS = 5_000;
/** 一直开着时每天查一次 */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest"; at: Date }
  | { kind: "available"; version: string }
  | { kind: "failed"; reason: string };

/** a 是不是比 b 新。都是「数字.数字.数字」 */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export function updateText(state: UpdateState): string {
  switch (state.kind) {
    case "idle":
      return "还没有检查过";
    case "checking":
      return "正在检查…";
    case "latest":
      return `已经是最新版（${String(state.at.getHours()).padStart(2, "0")}:${String(state.at.getMinutes()).padStart(2, "0")} 检查）`;
    case "available":
      return `有新版本 ${state.version}`;
    case "failed":
      return `没查到：${state.reason}`;
  }
}

/** 检查更新：只告诉用户有新版，不下载、不安装 */
export class UpdateChecker {
  state: UpdateState = { kind: "idle" };
  private timer = 0;

  /** current：现在的版本号；onChange：状态变了 */
  constructor(
    readonly current: string,
    private readonly onChange: () => void,
    private readonly ask: () => Promise<string> = () => invoke<string>("latest_version"),
  ) {}

  /** 按设置里的开关开始、停掉自动检查 */
  setAuto(on: boolean): void {
    if (on === (this.timer !== 0)) return;
    clearTimeout(this.timer);
    this.timer = 0;
    if (on) this.schedule(FIRST_CHECK_MS);
  }

  private schedule(delay: number): void {
    this.timer = window.setTimeout(() => {
      this.schedule(CHECK_EVERY_MS);
      void this.check();
    }, delay);
  }

  async check(): Promise<void> {
    if (this.state.kind === "checking") return;
    const before = this.state;
    this.set({ kind: "checking" });
    try {
      const version = await this.ask();
      this.set(isNewer(version, this.current) ? { kind: "available", version } : { kind: "latest", at: new Date() });
    } catch (err) {
      // 已经知道有新版了，这次没连上不改口
      this.set(before.kind === "available" ? before : { kind: "failed", reason: String(err) });
    }
  }

  private set(state: UpdateState): void {
    this.state = state;
    this.onChange();
  }
}

export const openReleasePage = (version: string): Promise<void> => invoke("open_release_page", { version });
