/**
 * 拖滑条、取色、拖数字时的预览：正在拖的数换成 uniform 编一份（knob.ts），编好以后每次只传新的数值，不重新编译。
 * 停下来以后照旧编译真正的代码，编好就换回去（见 Renderer.setKnob）。换不了、编不过的，调用方照旧每次重新编译。
 */
import { knobAt, knobSource, sameKnob, type Knob } from "./knob";

/** 这里用到的渲染器的方法（测试里给假的） */
export interface KnobRenderer {
  compileKnob(source: string): Promise<boolean | null>;
  setKnob(values: readonly number[]): boolean;
}

export class LiveKnob {
  private knob: Knob | null = null;
  private state: "compiling" | "ready" | "failed" = "failed";
  /** 动过了：只是点开滑条、还没拖时，画面不变 */
  moved = false;

  constructor(
    private readonly renderer: KnobRenderer,
    /** 这份编完了（ok 为 false 是换不了、编不过）：真正的代码等着它没编的，调用方现在可以编了 */
    private readonly onDone: (ok: boolean) => void,
  ) {}

  /** 上一份编了多少毫秒 */
  compileMs = 0;

  /** 编好之前画面不动。这时别去编真正的代码：两份抢着编，重的着色器要多等一倍 */
  get compiling(): boolean {
    return this.state === "compiling";
  }

  /** 编好了，正在用：画面已经是最新的，真正的代码不急着编 */
  get ready(): boolean {
    return this.state === "ready";
  }

  /** 点开了滑条，还没拖：先编着，拖的时候多半已经好了 */
  prepare(source: string, from: number, to: number): void {
    const knob = knobAt(source, from, to);
    if (knob && !(this.knob && sameKnob(this.knob, knob))) this.begin(knob);
  }

  /** 拖到了新的数值。返回 false 时这个数换不了，调用方照旧重新编译 */
  drag(source: string, from: number, to: number): boolean {
    const knob = knobAt(source, from, to);
    if (!knob) {
      this.end();
      return false;
    }
    if (this.knob && sameKnob(this.knob, knob)) this.knob = knob;
    else this.begin(knob);
    this.moved = true;
    // 显卡上下文丢过，编好的那份没了
    if (this.state === "ready" && !this.renderer.setKnob(knob.values)) this.state = "failed";
    return this.state !== "failed";
  }

  /** 不拖了：代码改了别处、换了标签。画面不用管，等真正的代码编好自己换过去 */
  end(): void {
    this.knob = null;
    this.state = "failed";
  }

  private begin(knob: Knob): void {
    this.knob = knob;
    this.moved = false;
    const source = knobSource(knob);
    this.state = source ? "compiling" : "failed";
    if (source) void this.compile(source, knob);
  }

  private async compile(source: string, begun: Knob): Promise<void> {
    const started = performance.now();
    const ok = await this.renderer.compileKnob(source);
    // 编的时候又换了别的数来拖
    if (ok === null || !this.knob || !sameKnob(this.knob, begun)) return;
    this.state = ok && (!this.moved || this.renderer.setKnob(this.knob.values)) ? "ready" : "failed";
    this.compileMs = performance.now() - started;
    this.onDone(this.state === "ready");
  }
}
