/**
 * 打开文件、换标签时着色器编得慢（显卡驱动第一次编大着色器可能要好几秒），盖在预览正中的「正在编译」提示。
 * 驱动不报进度，所以是来回滚动的进度条，不是百分比。
 */
export function compilingHint(): HTMLElement {
  const box = document.createElement("div");
  box.className = "compiling-hint";
  box.hidden = true;
  box.setAttribute("role", "status");
  const title = document.createElement("strong");
  title.textContent = "正在编译着色器…";
  const bar = document.createElement("div");
  bar.className = "compiling-bar";
  bar.append(document.createElement("i"));
  box.append(title, bar);
  return box;
}
