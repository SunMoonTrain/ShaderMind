import { icon } from "../ui/icons";

/** 滑条共「总圈数 + 1」格，最右一格是末次。圈数里 0 表示末次 */
export const stepOf = (pass: number, total: number): number => (pass === 0 ? total : pass - 1);
export const passAt = (step: number, total: number): number => (step >= total ? 0 : Math.max(step, 0) + 1);

function div(cls: string): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  return e;
}

/**
 * 双击循环里的变量：选看第几圈的值。打开时停在末次。
 * 不用原生的 <input type="range">：悬浮窗不让 mousedown 生效，它拖不动；它取得焦点的话，编辑器失焦，悬浮窗就关了。
 */
export function createPassSlider() {
  const root = div("pass-slider");
  const button = (name: "chevronLeft" | "chevronRight", title: string, move: number) => {
    const e = document.createElement("button");
    e.className = "icon-btn pass-slider-step";
    e.innerHTML = icon(name, 14);
    e.title = title;
    e.addEventListener("click", () => select(stepOf(pass, total) + move));
    return e;
  };
  const back = button("chevronLeft", "上一圈", -1);
  const next = button("chevronRight", "下一圈", 1);
  const track = div("pass-slider-track");
  track.setAttribute("role", "slider");
  track.setAttribute("aria-label", "第几圈");
  const [fill, thumb, label, only] = [div("pass-slider-fill"), div("pass-slider-thumb"), div("pass-slider-label"), div("pass-slider-only")];
  track.append(fill, thumb);
  root.append(back, track, next, label, only);

  let pass = 0;
  /** 打开以来最多转了几圈，滑条的格数照它算。拖动时格数不变，松手后才更新 */
  let total = 0;
  let latest = 0;
  /** 按住的位置离滑块中心多远；没在拖是 null */
  let grab: number | null = null;

  const write = (e: HTMLElement, text: string) => {
    // 没变就不写：写一次就要重新量一次悬浮窗
    if (e.textContent !== text) e.textContent = text;
  };
  const show = () => {
    const step = stepOf(pass, total);
    root.classList.toggle("ready", total > 1);
    write(only, total === 1 ? "仅 1 圈" : "");
    write(label, pass === 0 ? "末次" : `${pass} / ${total}`);
    const share = total ? step / total : 1;
    thumb.style.left = `calc((100% - var(--thumb)) * ${share})`;
    fill.style.width = `calc((100% - var(--thumb)) * ${share} + var(--thumb) / 2)`;
    // 不用 disabled：点在禁用的按钮上编辑器会失焦，悬浮窗就关了
    back.setAttribute("aria-disabled", String(step <= 0));
    next.setAttribute("aria-disabled", String(step >= total));
    track.setAttribute("aria-valuemin", "1");
    track.setAttribute("aria-valuemax", String(total + 1));
    track.setAttribute("aria-valuenow", String(step + 1));
    track.setAttribute("aria-valuetext", label.textContent!);
  };
  const select = (step: number) => {
    pass = passAt(step, total);
    show();
  };

  const drag = (event: PointerEvent) => {
    const { left, width } = track.getBoundingClientRect();
    const share = (event.clientX - grab! - left - thumb.offsetWidth / 2) / (width - thumb.offsetWidth);
    select(Math.round(Math.min(Math.max(share, 0), 1) * total));
  };
  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || grab !== null) return;
    // 指针捕获：移出窗口再松开也收得到
    track.setPointerCapture(event.pointerId);
    const { left, width } = thumb.getBoundingClientRect();
    const off = event.clientX - left - width / 2;
    // 按在滑块上：从现在的位置拖起；按在别处：滑块跳过去
    grab = Math.abs(off) <= width / 2 ? off : 0;
    if (!grab) drag(event);
  });
  track.addEventListener("pointermove", (event) => {
    if (grab !== null) drag(event);
  });
  track.addEventListener("lostpointercapture", () => {
    grab = null;
    total = latest;
    show();
  });
  show();

  return {
    root,
    /** 现在选的第几圈；0 是末次 */
    get pass() {
      return pass;
    },
    /** 这一帧里循环最多转了几圈 */
    setTotal(count: number) {
      latest = Math.max(latest, count);
      if (grab !== null || total === latest) return;
      total = latest;
      show();
    },
  };
}
