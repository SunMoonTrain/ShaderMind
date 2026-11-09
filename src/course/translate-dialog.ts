/**
 * 课页的「翻译成 Unity」浮层：选目标（第 1 到 6 级二选一、默认贴物体，第 7、8 级按这一节的 tags.target 定死），
 * 点「开始翻译」才调用模型。过程和结果用 AI 面板的同一套条目显示（复制、保存为 .shader、用大模型再试）。
 * 关掉浮层不打断进行中的翻译，同一节再打开时结果还在。见 docs/course-plan.md「存进 shader 库和翻译成 Unity」。
 */
import { UNITY_TARGET_LABELS, type UnityTarget } from "../ai/unity";
import { beginRequest, type RequestView } from "../ui/ai-panel";
import { icon } from "../ui/icons";

export interface TranslateDialogOptions {
  /** 这一节的 id：换了节就换一个浮层 */
  lessonId: string;
  /** 第 7、8 级按 tags.target 定死；第 1 到 6 级为 null，二选一 */
  fixedTarget: UnityTarget | null;
  /** 这一节保留透明度：选了全屏时提醒透明度没了 */
  alpha: boolean;
  onStart(target: UnityTarget): void;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const ALPHA_FULLSCREEN_NOTE =
  "这一节保留透明度，但翻成全屏时 alpha 和别的节一样固定成 1：透明的地方不会透出底下的画面，显示的是算出的颜色，会盖住整个画面。";

export class TranslateDialog {
  readonly lessonId: string;
  private readonly overlay: HTMLElement;
  private readonly box: HTMLElement;
  private readonly log: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private readonly targetButtons = new Map<UnityTarget, HTMLButtonElement>();
  private readonly alphaNote: HTMLElement;
  private target: UnityTarget;
  private busy = false;

  constructor(private readonly options: TranslateDialogOptions) {
    this.lessonId = options.lessonId;
    this.target = options.fixedTarget ?? "object";
    this.overlay = h("div", "overlay course-dialog-overlay");
    this.box = h("div", "course-result lesson-translate");
    this.box.tabIndex = -1;

    const head = h("div", "course-result-head");
    head.append(h("h3", "", "翻译成 Unity 着色器"));
    const close = h("button", "icon-btn");
    close.title = "关闭 (Esc)：进行中的翻译不会停";
    close.innerHTML = icon("close");
    close.addEventListener("click", () => this.close());
    head.append(close);

    const intro = h(
      "p",
      "lesson-translate-intro",
      "把编辑器里现在的挑战代码（去掉 TODO 标记和写给课页的说明）翻译成 Unity URP 12 的 .shader。用的是 AI 助手的设置和密钥，和自由模式的翻译一样花额度。",
    );

    const bar = h("div", "lesson-translate-bar");
    bar.append(h("span", "", "目标"));
    if (options.fixedTarget) {
      bar.append(h("span", "lesson-translate-fixed", `${UNITY_TARGET_LABELS[options.fixedTarget]}（第 7、8 级按这一节的标签定）`));
    } else {
      const segmented = h("div", "segmented lesson-translate-target");
      for (const target of ["object", "fullscreen"] as const) {
        const button = h("button", "", UNITY_TARGET_LABELS[target]);
        button.addEventListener("click", () => {
          this.target = target;
          this.sync();
        });
        this.targetButtons.set(target, button);
        segmented.append(button);
      }
      bar.append(segmented);
    }
    this.startButton = h("button", "btn primary", "开始翻译");
    this.startButton.addEventListener("click", () => {
      if (!this.busy) options.onStart(this.target);
    });
    bar.append(this.startButton);

    this.alphaNote = h("p", "lesson-translate-note", ALPHA_FULLSCREEN_NOTE);
    this.log = h("div", "ai-log lesson-translate-log");
    this.box.append(head, intro, bar, this.alphaNote, this.log);
    this.overlay.append(this.box);

    this.overlay.addEventListener("mousedown", (e) => {
      if (e.target === this.overlay) this.close();
    });
    this.sync();
  }

  /**
   * 开着时 Esc 关掉：听在 document 上。点了「开始翻译」按钮就禁用了，焦点会掉到 body 上，
   * 只听浮层自己收不到
   */
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };

  private sync(): void {
    for (const [target, button] of this.targetButtons) {
      button.classList.toggle("on", target === this.target);
      button.disabled = this.busy;
    }
    this.alphaNote.hidden = !(this.options.alpha && this.target === "fullscreen");
    this.startButton.disabled = this.busy;
    this.startButton.textContent = this.busy ? "翻译中…" : "开始翻译";
    this.log.querySelectorAll<HTMLButtonElement>(".ai-retry").forEach((link) => (link.disabled = this.busy));
  }

  get isOpen(): boolean {
    return this.overlay.isConnected;
  }

  open(): void {
    if (!this.overlay.isConnected) {
      document.body.append(this.overlay);
      document.addEventListener("keydown", this.onKey, true);
    }
    this.box.focus();
  }

  close(): void {
    this.overlay.remove();
    document.removeEventListener("keydown", this.onKey, true);
  }

  /** 翻译进行中：开始按钮、目标和「用大模型再试」都点不了（上一节的翻译还没结束时也是） */
  setBusy(busy: boolean): void {
    this.busy = busy;
    this.sync();
    // 按钮一禁用焦点就掉到 body 上了：拉回浮层，Tab 键还在浮层里
    if (this.isOpen && !this.box.contains(document.activeElement)) this.box.focus();
  }

  /** 日志里开一条新的翻译 */
  begin(target: UnityTarget): RequestView {
    return beginRequest(this.log, `翻译成 Unity 着色器（${UNITY_TARGET_LABELS[target]}）`);
  }
}
