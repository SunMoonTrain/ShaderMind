import type { PeekWord } from "../editor/peek";
import type { Renderer } from "../renderer";
import { icon } from "../ui/icons";
import type { PeekOutcome } from "./peek";
import type { PeekRequest } from "./peek-worker";
import { longestRange, overlayText, type PreviewType } from "./paint";
import { createPassSlider } from "./pass-slider";
import { fitInside, Previews, type PreviewFrame } from "./previews";
import { createScale, linesBelow } from "./value-scale";

/** 图最大多大（像素，跟着界面字号放大） */
const MAX_SIZE = { width: 240, height: 180 };
/** 图这么久还没出来，就先显示悬浮窗、写上「正在编译」（毫秒）；比这快的等图出来一起显示 */
const COMPILING_DELAY = 300;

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

/**
 * 双击变量弹出的悬浮窗里的内容：这个量的图、是哪一步的值、数值范围。图跟着时间动，画法和公式视图一样。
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
  const slider = createPassSlider();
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
  // 范围那几行占的高度只增不减：「执行到该语句的像素：50%」时有时无，跟着伸缩的话窗口一直上下跳
  let rows = 0;
  const reserve = (count: number) => {
    if (count <= rows) return;
    rows = count;
    range.style.minHeight = `${count * 1.5}em`;
  };
  // 解析完才知道有没有色带、滑条：还没解析完就先不显示，不然加上那几行时窗口会跳
  let parsed = false;
  let late = false;
  const compiling = () => {
    note.textContent = "正在编译…";
    word.show();
  };
  const timer = window.setTimeout(() => {
    if (parsed) compiling();
    else late = true;
  }, COMPILING_DELAY);

  const refuse = (reason: string) => {
    clearTimeout(timer);
    word.show();
    previews?.setRunning(false);
    picture.remove();
    scale.root.remove();
    slider.root.remove();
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
    const over = overlayText(frame.stats, frame.paint, frame.model);
    note.textContent = over ?? "";
    note.style.fontSize = over ? `${Math.min(28, (width - 12) / (over.length * 0.62))}px` : "";
    note.classList.toggle("number", over !== null);
    scale.update(frame);
    if (frame.passes !== null) slider.setTotal(frame.passes);
    const lines = linesBelow(frame);
    // 没变就不写：每秒十次，写一次就要重新量一次悬浮窗
    if (range.dataset.text !== lines.join()) {
      range.dataset.text = lines.join();
      reserve(lines.length);
      range.replaceChildren(...lines.map((line) => div("", line)));
      // 「可见表面均为 (…)」可能折成两行：折过一次就一直占着
      if (frame.model) reserve(Math.round(range.offsetHeight / parseFloat(getComputedStyle(range).lineHeight)));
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
    if (target.loop) head.before(slider.root);
    // 循环里换一圈、转动模型，常常只有一部分像素走到：「执行到该语句的像素：50%」那一行也先占着
    const model = skeleton.model ?? false;
    reserve((target.type === "vec2" ? 2 : model && target.type === "vec3" ? 1 : 0) + (target.loop || model ? 1 : 0));
    range.classList.toggle("model", model);
    range.dataset.longest = longestRange(target.type as PreviewType, model);
    parsed = true;
    if (late) compiling();
    const ratio = window.devicePixelRatio || 1;
    previews = new Previews(renderer, {
      single: target,
      pass: () => slider.pass,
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
