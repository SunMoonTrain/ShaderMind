import type { PeekWord } from "../editor/peek";
import type { Renderer } from "../renderer";
import { icon } from "../ui/icons";
import type { PeekOutcome } from "./peek";
import type { PeekRequest } from "./peek-worker";
import { colorScale, describe, formatNumber, isSame, longestRange, sameText, zeroPosition, type PreviewType } from "./paint";
import { fitInside, Previews, type PreviewFrame } from "./previews";

/** 图最大多大（像素，跟着界面字号放大） */
const MAX_SIZE = { width: 240, height: 180 };
/** 图这么久还没出来，就先显示悬浮窗、写上「正在编译」（毫秒）；比这快的等图出来一起显示 */
const COMPILING_DELAY = 300;
/** 色带横着多少个像素，拉伸到窗口那么宽 */
const SCALE_STEPS = 256;
/** 色带下面的 0 和两头的数至少隔这么远（像素） */
const LABEL_GAP = 6;

let worker: Worker | null = null;
let lastId = 0;
/** 等着解析结果的那一次；悬浮窗同时只有一个，后来的顶掉前面的 */
let waiting: { id: number; done: (outcome: PeekOutcome) => void } | null = null;

function ask(word: PeekWord, done: (outcome: PeekOutcome) => void): void {
  if (!worker) {
    worker = new Worker(new URL("./peek-worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", ({ data }: MessageEvent<{ id: number; outcome: PeekOutcome }>) => {
      if (data.id !== waiting?.id) return;
      const { done } = waiting;
      waiting = null;
      done(data.outcome);
    });
    worker.addEventListener("error", (event) => {
      waiting?.done({ kind: "blocked", info: null, reason: `解析器启动失败：${event.message}` });
      waiting = null;
      worker = null;
    });
  }
  const id = ++lastId;
  waiting = { id, done };
  worker.postMessage({ id, source: word.source, name: word.name, pos: word.from } satisfies PeekRequest);
}

function div(cls: string, text = ""): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  e.textContent = text;
  return e;
}

/** float 图下面的色带：两头写最小值、最大值，跨过 0 时标出 0 在哪。没有范围可画时只写一句话，地方照样占着，窗口不跳 */
function createScale() {
  const root = div("sm-peek-scale");
  const bar = div("sm-peek-bar");
  const canvas = document.createElement("canvas");
  canvas.width = SCALE_STEPS;
  canvas.height = 1;
  const tick = div("sm-peek-tick");
  bar.append(canvas, tick);
  const labels = div("sm-peek-labels");
  const [low, zero, high] = [div(""), div("sm-peek-zero", "0"), div("")];
  labels.append(low, zero, high);
  root.append(bar, labels);
  const write = (e: HTMLElement, text: string) => {
    // 没变就不写：写一次就要重新量一次悬浮窗
    if (e.textContent !== text) e.textContent = text;
  };

  return {
    root,
    /** text：没有范围可画时写的那句话 */
    update({ stats, paint }: PreviewFrame, text: string | null) {
      bar.style.visibility = text === null ? "" : "hidden";
      const at = text === null ? zeroPosition(stats, paint) : null;
      tick.style.display = zero.style.display = at === null ? "none" : "";
      write(low, text ?? formatNumber(stats.min[0]));
      write(high, text === null ? formatNumber(stats.max[0]) : "");
      if (text !== null) return;
      canvas.getContext("2d")!.putImageData(new ImageData(colorScale(stats.min[0], stats.max[0], paint, SCALE_STEPS), SCALE_STEPS, 1), 0, 0);
      if (at === null) return;
      tick.style.left = `${at * 100}%`;
      // 刻度线的位置是准的；数字 0 挨着两头时往里让，不和最小值、最大值叠在一起
      const half = zero.offsetWidth / 2;
      const width = labels.clientWidth;
      const from = low.offsetWidth + LABEL_GAP + half;
      const to = width - high.offsetWidth - LABEL_GAP - half;
      zero.style.left = `${Math.max(from, Math.min(to, at * width))}px`;
    },
  };
}

/**
 * 双击变量弹出的悬浮窗里的内容：这个量的图、是哪一步的值、数值范围。图跟着时间动，画法和公式视图一样，
 * 只有 float 有正有负时不同：零黑、负蓝、正橙。
 * 暂停按钮就是大预览的那个（togglePause）：时间是同一个，停一边两边都停。
 * 返回拆掉它的函数。
 */
export function showPeek(host: HTMLElement, word: PeekWord, renderer: Renderer, togglePause: () => void): () => void {
  const picture = div("sm-peek-picture");
  const canvas = document.createElement("canvas");
  const note = div("sm-peek-note");
  picture.append(canvas, note);
  const when = div("sm-peek-when");
  const range = div("sm-peek-range");
  const scale = createScale();
  const pause = document.createElement("button");
  pause.className = "icon-btn sm-peek-pause";
  const showPaused = () => {
    const paused = renderer.isPaused();
    pause.innerHTML = icon(paused ? "play" : "pause", 14);
    // 不写快捷键：双击完焦点在编辑器里，这时按空格是打字
    pause.title = paused ? "继续时间" : "暂停时间";
    pause.setAttribute("aria-pressed", String(paused));
    pause.classList.toggle("active", paused);
  };
  showPaused();
  pause.addEventListener("click", () => {
    togglePause();
    showPaused();
  });
  const head = div("sm-peek-head");
  head.append(when, pause);
  host.append(picture, head, range);

  // 先按大预览的比例把地方占好：图出来的时候窗口不跳
  const uiScale = parseFloat(getComputedStyle(host).getPropertyValue("--ui-scale")) || 1;
  const { width: mainWidth, height: mainHeight } = renderer.size;
  const [width, height] = fitInside(mainWidth / Math.max(mainHeight, 1), MAX_SIZE.width * uiScale, MAX_SIZE.height * uiScale);
  picture.style.width = `${width}px`;
  picture.style.height = `${height}px`;

  let previews: Previews | null = null;
  let closed = false;
  // 范围那几行占的高度只增不减：「走到 50%」时有时无，跟着伸缩的话窗口一直上下跳
  let rows = 0;
  const reserve = (count: number) => {
    if (count <= rows) return;
    rows = count;
    range.style.minHeight = `${count * 1.5}em`;
  };
  const timer = window.setTimeout(() => {
    note.textContent = "正在编译…";
    word.show();
  }, COMPILING_DELAY);

  const refuse = (reason: string) => {
    clearTimeout(timer);
    word.show();
    previews?.setRunning(false);
    picture.remove();
    scale.root.remove();
    range.remove();
    pause.remove();
    when.className = "sm-peek-reason";
    when.textContent = reason;
  };

  const onFrame = (frame: PreviewFrame) => {
    if (!frame.image) return;
    clearTimeout(timer);
    word.show();
    canvas.width = frame.image.width;
    canvas.height = frame.image.height;
    canvas.getContext("2d")!.putImageData(frame.image, 0, 0);
    const same = frame.stats.reached ? sameText(frame.stats, frame.paint) : "没走到";
    note.textContent = same ?? "";
    note.style.fontSize = same ? `${Math.min(28, (width - 12) / (same.length * 0.62))}px` : "";
    note.classList.toggle("number", same !== null);
    const lines = describe(frame.stats, frame.type);
    // float 的第一行是范围，由色带写；没有范围时（同一个数、没走到、全是 NaN）那句话也写在色带的位置
    if (frame.type === "float") {
      const text = lines.shift() ?? "";
      scale.update(frame, frame.stats.finite && !isSame(frame.stats) ? null : text);
    }
    // 没变就不写：每秒十次，写一次就要重新量一次悬浮窗
    if (range.dataset.text !== lines.join()) {
      range.dataset.text = lines.join();
      reserve(lines.length);
      range.replaceChildren(...lines.map((line) => div("", line)));
    }
  };

  ask(word, (outcome) => {
    if (closed) return;
    if (outcome.kind === "none") return word.dismiss();
    if (outcome.info) word.describe(outcome.info.type, outcome.info.declared);
    if (outcome.kind === "blocked") return refuse(outcome.reason);
    const { target, skeleton, info } = outcome;
    when.textContent = info.when;
    // 色带、范围那几行先占着地方（高度和最长时的宽度），数出来、数值变长变短的时候窗口都不跳
    if (target.type === "float") picture.after(scale.root);
    reserve(target.type === "vec2" ? 2 : 0);
    range.dataset.longest = longestRange(target.type as PreviewType);
    const ratio = window.devicePixelRatio || 1;
    previews = new Previews(renderer, {
      single: target,
      getSource: () => word.source,
      requests: () => [{ key: target.key, width: width * ratio, height: height * ratio, focus: true }],
      onFrame,
      onState: (fresh, problem) => {
        if (closed) return;
        if (problem) refuse(problem);
        else if (fresh && !previews!.canDraw(target.key)) refuse("代码编译不过，或者这个量画不出来。先看看有没有报错");
      },
    });
    previews.setSource({ source: word.source, skeleton });
    previews.setRunning(true);
  });

  return () => {
    closed = true;
    clearTimeout(timer);
    previews?.dispose();
  };
}
