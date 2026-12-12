import type { FrameStats } from "../renderer";
import { icon } from "./icons";

/**
 * 预览卡片顶部的标题栏（自由模式和课页共用）：左边标题，右边依次是 分辨率、fps、iTime（次文字色小字；fps 的数字 ≥55 成功色、30～55 警告色、<30 错误色），
 * 最右是播放控制：暂停 / 继续（图标跟着切换）和归零。
 */
export interface PreviewHead {
  readonly el: HTMLElement;
  /** 标题后面放别的控件（自由模式的画布比例） */
  readonly extras: HTMLElement;
  /** 读数最前面再加一项（自由模式里鼠标下的像素坐标） */
  addStat(node: HTMLElement): void;
  /** 读数和播放控制之间加一个按钮（自由模式的「纹理」） */
  addAction(node: HTMLElement): void;
  setStats(stats: FrameStats): void;
  setPaused(paused: boolean): void;
}

export interface PreviewHeadOptions {
  title: string;
  onTogglePause(): void;
  onReset(): void;
}

/** iTime 的读数：数字最多 5 位（12.34、123.4、1234），时间再长标题栏的宽度也不变，不会把别的读数挤出去 */
export function formatTime(seconds: number): string {
  // 按四舍五入之后的样子挑：99.999 写成两位小数是 100.00，就得退到一位
  const two = seconds.toFixed(2);
  if (two.length <= 5) return two;
  const one = seconds.toFixed(1);
  return one.length <= 5 ? one : String(Math.round(seconds));
}

function span(cls: string, text = ""): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = cls;
  node.textContent = text;
  return node;
}

export function previewHead(options: PreviewHeadOptions): PreviewHead {
  const el = document.createElement("div");
  el.className = "card-head preview-head";
  const extras = span("preview-extras");
  const stats = span("preview-stats");
  const res = span("stat stat-res", "0×0");
  const fps = span("stat stat-fps");
  const fpsValue = span("", "0");
  fps.append(fpsValue, " fps");
  const time = span("stat stat-time", "iTime 0.00s");
  res.title = "画面的分辨率（像素）";
  time.title = "着色器里的 iTime";
  stats.append(res, fps, time);

  const controls = span("preview-controls");
  const pause = document.createElement("button");
  pause.className = "icon-btn";
  const reset = document.createElement("button");
  reset.className = "icon-btn";
  reset.title = "时间归零 (Ctrl+R)";
  reset.innerHTML = icon("reset");
  // 不抢焦点：点完还能接着在编辑器里打字
  for (const button of [pause, reset]) button.addEventListener("mousedown", (event) => event.preventDefault());
  pause.addEventListener("click", () => options.onTogglePause());
  reset.addEventListener("click", () => options.onReset());
  controls.append(pause, reset);

  el.append(span("card-title", options.title), extras, span("card-fill"), stats, controls);

  const setPaused = (paused: boolean) => {
    pause.innerHTML = icon(paused ? "play" : "pause");
    pause.title = paused ? "继续 (空格)" : "暂停 (空格)";
    pause.setAttribute("aria-pressed", String(paused));
    pause.classList.toggle("active", paused);
  };
  setPaused(false);

  return {
    el,
    extras,
    addStat: (node) => stats.prepend(node),
    addAction: (node) => el.insertBefore(node, controls),
    setStats(s) {
      res.textContent = `${s.width}×${s.height}`;
      // fps 的数字按快慢上语义色
      const rate = Math.round(s.fps);
      fpsValue.textContent = String(rate);
      fpsValue.className = rate >= 55 ? "fps-good" : rate >= 30 ? "fps-mid" : "fps-low";
      time.textContent = `iTime ${formatTime(s.time)}s`;
    },
    setPaused,
  };
}
