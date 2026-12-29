import { findPeek } from "./peek";

export interface PeekRequest {
  id: number;
  source: string;
  name: string;
  pos: number;
}

// 和 worker.ts 一样放在后台线程：大的着色器解析要几百毫秒
self.addEventListener("message", ({ data }: MessageEvent<PeekRequest>) => {
  self.postMessage({ id: data.id, outcome: findPeek(data.source, data.name, data.pos) });
});
