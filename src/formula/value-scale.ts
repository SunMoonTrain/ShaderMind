import { colorScale, describe, describeSurface, formatNumber, isSame, zeroPosition } from "./paint";
import type { PreviewFrame } from "./previews";

/** 色带横着多少个像素，拉伸到要占的宽度 */
const STEPS = 256;
/** 色带下面的 0 和两头的数至少隔这么远（像素） */
const LABEL_GAP = 6;
/** 0 的刻度离准确位置不到这么远就不动（像素） */
const TICK_SLACK = 1.5;

function div(cls: string, text = ""): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  e.textContent = text;
  return e;
}

/**
 * 跟着 at 走，但离得不到 slack 就停着。动画里最小值、最大值每帧都差一点点（最高点不一定正好落在像素上），
 * 刻度线照着挪的话，刚好在两个像素分界上时就来回跳一格。真的在动时照样连续地跟，最多落后 slack
 */
export const follow = (shown: number | null, at: number, slack: number): number =>
  shown === null ? at : Math.max(at - slack, Math.min(at + slack, shown));

/**
 * float 图下面的色带：两头写最小值、最大值，跨过 0 时标出 0 在哪。双击变量的悬浮窗、公式视图的内容面板都用它。
 * 没有范围可画时（同一个数、没走到、全是 NaN）只写一句话；别的类型整条看不见。两种情况地方都照样占着，下面的东西不跳
 */
export function createScale() {
  const root = div("value-scale");
  const bar = div("value-scale-bar");
  const canvas = document.createElement("canvas");
  canvas.width = STEPS;
  canvas.height = 1;
  const tick = div("value-scale-tick");
  bar.append(canvas, tick);
  const labels = div("value-scale-labels");
  const [low, zero, high] = [div(""), div("value-scale-zero", "0"), div("")];
  labels.append(low, zero, high);
  root.append(bar, labels);
  root.style.visibility = "hidden";
  const write = (e: HTMLElement, text: string) => {
    // 没变就不写：写一次就要重新量一次悬浮窗
    if (e.textContent !== text) e.textContent = text;
  };

  let key: string | null = null;
  let shown: number | null = null;
  // 两头的数最宽的时候多宽：只增不减，不然 −0.01 和 −0.00999 来回变时，让位的 0 也跟着跳
  let lowWidth = 0;
  let highWidth = 0;

  return {
    root,
    /** 藏起来，地方占着：换了一个量，新的图还没来 */
    clear() {
      root.style.visibility = "hidden";
    },
    /** 要在看得见的时候调用：得量两头的数有多宽 */
    update(frame: PreviewFrame) {
      const { key: next, stats, paint, type } = frame;
      if (next !== key) {
        key = next;
        shown = null;
        lowWidth = highWidth = 0;
      }
      root.style.visibility = type === "float" ? "" : "hidden";
      if (type !== "float") return;
      const ranged = stats.finite > 0 && !isSame(stats);
      const at = ranged ? zeroPosition(stats, paint) : null;
      bar.style.opacity = ranged ? "" : "0";
      tick.style.display = zero.style.display = at === null ? "none" : "";
      write(low, ranged ? formatNumber(stats.min[0]) : linesOf(frame)[0]);
      write(high, ranged ? formatNumber(stats.max[0]) : "");
      if (!ranged) return;
      canvas.getContext("2d")!.putImageData(new ImageData(colorScale(stats.min[0], stats.max[0], paint, STEPS), STEPS, 1), 0, 0);
      if (at === null) {
        shown = null;
        return;
      }
      shown = follow(shown, at, TICK_SLACK / Math.max(bar.clientWidth, 1));
      tick.style.left = `${shown * 100}%`;
      // 数字 0 挨着两头时往里让，不和最小值、最大值叠在一起
      const room = LABEL_GAP + zero.offsetWidth / 2;
      lowWidth = Math.max(lowWidth, low.offsetWidth);
      highWidth = Math.max(highWidth, high.offsetWidth);
      zero.style.left = `clamp(${lowWidth + room}px, ${shown * 100}%, 100% - ${highWidth + room}px)`;
    },
  };
}

const linesOf = ({ stats, type, paint, model }: PreviewFrame): string[] => (model ? describeSurface(stats, type, paint) : describe(stats, type));

/** 色带下面还要写的几行：float 的范围（第一行）色带已经写了 */
export const linesBelow = (frame: PreviewFrame): string[] => linesOf(frame).slice(frame.type === "float" ? 1 : 0);
