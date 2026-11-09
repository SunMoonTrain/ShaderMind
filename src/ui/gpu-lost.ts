/**
 * 显卡上下文丢了（显卡重置）时盖在预览上的提示，自由模式和课页共用。浏览器能恢复时会自己恢复，渲染器接着画；
 * 恢复不了（比如循环停不下来让显卡重置以后，浏览器不让这一页再用 WebGL）只能重启，重启前要先改掉那段循环，
 * 不然一画又会卡住。detail 为 false 时只有第一句（课页的目标窗口用）。
 */
export function gpuLostHint(detail = true): HTMLElement {
  const box = document.createElement("div");
  box.className = "gpu-lost";
  box.hidden = true;
  const title = document.createElement("strong");
  title.textContent = "显卡重置了，等它恢复";
  box.append(title);
  if (detail) {
    const more = document.createElement("span");
    more.textContent = "一直不恢复就重启 ShaderMind，代码都存着。要是刚写的循环停不下来或者太重，先改掉再重启，不然还会卡住。";
    box.append(more);
  }
  return box;
}
