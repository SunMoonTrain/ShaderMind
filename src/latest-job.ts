/**
 * 后台做一件事，同一时间只做一份，只关心最新的结果。用在后台编译上：改代码、拖滑条时新代码来得比编译快，
 * 每来一份就顶掉前一份的话永远编不完，画面不动；每份都编又会积压。所以正在编的编完，中间的跳过，接着编最新的。
 */
export class LatestJob {
  private current: object | null = null;
  private again = false;
  private waiting: (() => void)[] = [];

  /**
   * run：做一次，要用的东西（比如代码）在开始时自己取最新的。
   * wanted() 变成 false 说明这次作废了（又 start 或者 cancel 过），结果丢掉，什么也别动
   */
  constructor(private readonly run: (wanted: () => boolean) => Promise<void>) {}

  /** 马上开始，正在做的作废：换了一份代码，旧的不用等 */
  start(): void {
    const job = {};
    this.current = job;
    this.again = false;
    void this.run(() => this.current === job)
      .catch((err) => console.error(err))
      .then(() => {
        if (this.current !== job) return;
        if (this.again) this.start();
        else this.finish();
      });
  }

  /** 没在做就开始；正在做就等它做完，再照最新的做一次 */
  request(): void {
    if (this.current) this.again = true;
    else this.start();
  }

  /** 正在做的作废，排着的也不做了 */
  cancel(): void {
    this.finish();
  }

  /** 等到没有在做的，也没有排着的 */
  idle(): Promise<void> {
    return this.current ? new Promise((resolve) => this.waiting.push(resolve)) : Promise.resolve();
  }

  private finish(): void {
    this.current = null;
    this.again = false;
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }
}
