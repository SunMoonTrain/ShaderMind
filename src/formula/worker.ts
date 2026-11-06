import { buildSkeleton } from "./skeleton";

// 解析放在后台线程：3 KB 的着色器要 60~150 ms、9 KB 要 160~450 ms（实测），放在主线程上每次改代码预览都要卡一下
self.addEventListener("message", (event: MessageEvent<string>) => {
  self.postMessage(buildSkeleton(event.data));
});
