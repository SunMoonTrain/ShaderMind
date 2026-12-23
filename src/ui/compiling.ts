/**
 * small 为 false：打开文件、换标签时着色器编得慢（显卡驱动第一次编大着色器可能要好几秒），盖在预览正中的「正在编译」提示。
 * small 为 true：拖参数时要等编译，放在预览上边，不挡画面。
 * 驱动不报进度，所以是来回滚动的进度条，不是百分比。
 */
export function compilingHint(text = "正在编译着色器…", small = false): HTMLElement {
  const box = document.createElement("div");
  box.className = small ? "compiling-hint small" : "compiling-hint";
  box.hidden = true;
  box.setAttribute("role", "status");
  const title = document.createElement("strong");
  title.textContent = text;
  const bar = document.createElement("div");
  bar.className = "compiling-bar";
  bar.append(document.createElement("i"));
  box.append(title, bar);
  return box;
}
