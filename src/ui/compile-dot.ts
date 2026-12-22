/**
 * 编辑区顶部的编译状态小圆点（自由模式的标签栏右边、课页的题目页签右边）：通过是成功色，报错是错误色，
 * 还没编过是中性色；后台编译编得久时闪。悬停提示里写明是哪种。
 */
export interface CompileDot {
  readonly el: HTMLElement;
  /** errors：报错的个数；0 是通过；null 是还不知道（刚打开、显卡上下文丢了） */
  set(errors: number | null): void;
  /** 正在后台编译改过的代码，预览还是上一份的。颜色不变，编完要另外 set */
  setBusy(busy: boolean): void;
}

export function compileDot(): CompileDot {
  const el = document.createElement("span");
  el.className = "compile-dot";
  el.setAttribute("role", "img");
  let errors: number | null = null;
  let busy = false;
  const render = () => {
    el.classList.toggle("pass", errors === 0);
    el.classList.toggle("error", !!errors);
    el.classList.toggle("busy", busy);
    const text = busy
      ? "正在编译，预览还是上一份的画面"
      : errors === null
        ? "还没有编译"
        : errors === 0
          ? "编译通过"
          : `编译不过：${errors} 个错误`;
    el.title = text;
    // 提示已经被 tooltip.ts 收走的话（鼠标来过），那边的也跟着换
    if (el.dataset.tip) el.dataset.tip = text;
    el.setAttribute("aria-label", text);
  };
  render();
  return {
    el,
    set(value) {
      errors = value;
      render();
    },
    setBusy(value) {
      if (value === busy) return;
      busy = value;
      render();
    },
  };
}
