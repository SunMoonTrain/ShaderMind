import type { PeekProvider } from "./editor/peek";
import { MODEL_UNSUPPORTED, modelOnly } from "./glsl";
import type { Renderer } from "./renderer";

/** 双击变量的悬浮窗：第一次双击时才加载解析器。renderer 是这个编辑器对应的大预览，时间、鼠标、纹理都跟着它；togglePause 是它的暂停 / 继续。课程模式里没用 3D 模型的节不支持 mainSurface，写明原因 */
export function peekWith(renderer: Renderer, togglePause: () => void): PeekProvider {
  return (host, word) => {
    if (!renderer.models && modelOnly(word.source)) {
      const reason = document.createElement("div");
      reason.className = "sm-peek-reason";
      reason.textContent = MODEL_UNSUPPORTED;
      host.append(reason);
      word.show();
      return () => {};
    }
    let stop: (() => void) | null = null;
    let closed = false;
    import("./formula/peek-view")
      .then(({ showPeek }) => {
        if (!closed) stop = showPeek(host, word, renderer, togglePause);
      })
      .catch((err) => {
        host.textContent = `加载失败：${String(err)}`;
        word.show();
      });
    return () => {
      closed = true;
      stop?.();
    };
  };
}
