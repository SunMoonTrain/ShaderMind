/** 有余量时多久画一次、最慢多久画一次（毫秒） */
const FAST_MS = 30;
const SLOW_MS = 100;
/** 大预览平均一帧超过这么久，不管什么屏幕都算不流畅 */
const SMOOTH_FRAME_MS = 20;
/** 比最顺的时候慢这么多就算掉帧 */
const DROPPED = 1.15;
/** 最顺的一帧多久：慢慢往上放，换到刷新率低的屏幕上也跟得过来 */
const BEST_DRIFT = 1.0005;
/** 每过这么久看一次；掉帧时快快让开，顺了慢慢加回来 */
const ADJUST_MS = 200;
const BACK_OFF = 0.15;
const SPEED_UP = 0.03;
/** 花在小图上的主线程时间占到这么多就不再加，再多就往回让：界面还要留时间响应打字、拖动 */
const ENOUGH_WORK = 0.3;
const TOO_MUCH_WORK = 0.38;

/**
 * 节点预览画得多勤：看大预览掉没掉帧。load 是 0 时都画得勤，涨到 0.5 时盒子里的小图先降到最慢，
 * 再往上才轮到盯着看的那一张（内容面板的大图、双击变量的悬浮窗）。
 */
export class Pace {
  /** 从中间开始：盯着看的那张一打开就画得勤，小图看有余量再加 */
  private load = 0.5;
  private best = Infinity;
  private frameMs = 0;
  private last = 0;
  private adjustedAt = 0;
  private workMs = 0;

  /** 每帧调一次 */
  frame(now: number): void {
    if (this.last) {
      // 窗口被挡住、最小化以后回来的那一下不算
      const elapsed = Math.min(now - this.last, 250);
      this.frameMs = this.frameMs ? this.frameMs + (elapsed - this.frameMs) * 0.1 : elapsed;
      this.best = Math.min(this.best * BEST_DRIFT, this.frameMs);
    }
    this.last = now;
    const since = now - this.adjustedAt;
    if (since < ADJUST_MS) return;
    const work = this.workMs / since;
    this.adjustedAt = now;
    this.workMs = 0;
    const step = !this.smooth ? BACK_OFF : work > TOO_MUCH_WORK ? SPEED_UP : work > ENOUGH_WORK ? 0 : -SPEED_UP;
    this.load = Math.min(1, Math.max(0, this.load + step));
  }

  /** 这一帧在主线程上花了多久 */
  work(ms: number): void {
    this.workMs += ms;
  }

  /** 停下又开始：中间空的那段不算一帧 */
  restart(): void {
    this.last = 0;
  }

  get smooth(): boolean {
    return this.frameMs > 0 && this.frameMs < SMOOTH_FRAME_MS && this.frameMs < this.best * DROPPED;
  }

  /** 小图还有多少余量：1 是放开画，0 是画得最少 */
  get spare(): number {
    return 1 - Math.min(1, this.load * 2);
  }

  /** 离上次画了 elapsed 毫秒，该不该再画。按整帧数算：不凑整的话忽快忽慢 */
  due(elapsed: number, focus: boolean): boolean {
    const slow = focus ? Math.max(0, this.load * 2 - 1) : 1 - this.spare;
    const interval = FAST_MS + (SLOW_MS - FAST_MS) * slow;
    if (slow === 1) return elapsed >= SLOW_MS;
    const frame = this.frameMs || interval;
    return elapsed >= (Math.max(1, Math.round(interval / frame)) - 0.5) * frame;
  }
}
