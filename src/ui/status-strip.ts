import { icon } from "./icons";

/**
 * 编辑区卡片底部的编译状态条（自由模式和课页共用）：
 * - 报错：淡红底 + 错误图标 + 文字，一直留着；给了 onClick 的话点一下跳到出错行。占位置，编辑器跟着矮一点。
 * - 通过：淡绿底 + 对勾 +「编译通过」，盖在编辑器底边上（不占位置，免得编辑器的高度跟着跳），2 秒后淡出。
 */
export interface StatusStrip {
  readonly el: HTMLElement;
  showError(text: string, onClick?: () => void): void;
  showPass(text?: string): void;
  clear(): void;
}

const PASS_VISIBLE_MS = 2000;
/** 和 styles.css 里 .status-strip 的 opacity 过渡一样长 */
const FADE_MS = 300;

export function statusStrip(): StatusStrip {
  const el = document.createElement("div");
  el.className = "status-strip";
  el.setAttribute("role", "status");
  el.hidden = true;
  const mark = document.createElement("span");
  mark.className = "status-strip-icon";
  const label = document.createElement("span");
  label.className = "status-strip-text";
  el.append(mark, label);

  let jump: (() => void) | undefined;
  let timers: number[] = [];
  const stopTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };

  const show = (kind: "error" | "pass", iconName: string, text: string) => {
    stopTimers();
    el.className = `status-strip ${kind}`;
    mark.innerHTML = icon(iconName, 15);
    label.textContent = text;
    el.hidden = false;
  };

  el.addEventListener("click", () => jump?.());
  el.addEventListener("keydown", (event) => {
    if (!jump || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    jump();
  });

  return {
    el,
    showError(text, onClick) {
      show("error", "error", text);
      jump = onClick;
      el.classList.toggle("clickable", !!onClick);
      if (onClick) {
        el.tabIndex = 0;
        el.title = "点击跳到出错的那一行";
      } else {
        el.removeAttribute("tabindex");
        el.removeAttribute("title");
        delete el.dataset.tip;
      }
    },
    showPass(text = "编译通过") {
      show("pass", "success", text);
      jump = undefined;
      el.removeAttribute("tabindex");
      el.removeAttribute("title");
      delete el.dataset.tip;
      timers = [
        window.setTimeout(() => el.classList.add("fading"), PASS_VISIBLE_MS),
        window.setTimeout(() => (el.hidden = true), PASS_VISIBLE_MS + FADE_MS),
      ];
    },
    clear() {
      stopTimers();
      jump = undefined;
      el.hidden = true;
    },
  };
}
