/**
 * AI 助手和 Rust 侧的接口。
 *
 * 请求体在前端组装，由 Rust 的 `ai_messages` 带上密钥转发到 Messages API：
 * 保存后的密钥由 Rust 从系统凭据存储读取，WebView 里的脚本拿不到。
 * 这里只用 @anthropic-ai/sdk 的类型定义（import type，不打进包里），不用它发请求。
 */
import { invoke } from "@tauri-apps/api/core";
import type Anthropic from "@anthropic-ai/sdk";

export type MessageParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type Message = Anthropic.Beta.Messages.BetaMessage;
export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
export type Tool = Anthropic.Beta.Messages.BetaTool;
export type Usage = Anthropic.Beta.Messages.BetaUsage;

/**
 * 模型被安全分类器拒绝时，由服务端换一个模型重跑（按拒绝类别自动选），
 * 不支持的模型上等于没开。
 */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function keyStatus(): Promise<boolean> {
  return invoke<boolean>("ai_key_status");
}

export function saveKey(key: string): Promise<void> {
  return invoke("ai_set_key", { key });
}

export function deleteKey(): Promise<void> {
  return invoke("ai_delete_key");
}

/**
 * 发一次请求；HTTP 错误、网络错误、没设密钥都以字符串形式 reject。
 * effort 为空时不传 output_config.effort，用模型自己的默认值。一次请求里的各次调用要用同一个值：中途换了，对话的缓存会失效
 */
export function createMessage(params: MessageParams, effort = "", signal?: AbortSignal, taskBudget = false): Promise<Message> {
  const budget = taskBudget ? taskBudgetFor(params.model, params.max_tokens) : null;
  const outputConfig = {
    ...params.output_config,
    ...(effort ? { effort: effort as "low" } : {}),
    ...(budget ? { task_budget: { type: "tokens" as const, total: budget } } : {}),
  };
  const body: MessageParams = {
    ...params,
    fallbacks: "default",
    ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
  };
  const betas = budget ? [FALLBACK_BETA, TASK_BUDGET_BETA] : [FALLBACK_BETA];
  if (!signal) return invoke<Message>("ai_messages", { body, betas });
  if (signal.aborted) return Promise.reject(new Cancelled());
  const requestId = crypto.randomUUID();
  const request = invoke<Message>("ai_messages", { body, betas, requestId }).catch((err) => {
    throw err === CANCELLED ? new Cancelled() : err;
  });
  // 点了停止：界面马上停下，同时让 Rust 那边断开连接（不等它确认）
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener(
      "abort",
      () => {
        void invoke("ai_cancel", { requestId }).catch(() => {});
        reject(new Cancelled());
      },
      { once: true },
    );
  });
  return Promise.race([request, stopped]);
}

/**
 * 任务预算（设置里打开才用）：告诉模型这次最多能用多少 token（思考 + 工具调用 + 回复），模型看得到倒计时，会自己收着用、在用完前写完。
 * max_tokens 是硬上限，模型自己不知道：思考强度开得高时（尤其 Fable 5.2 的「最高」）可能光思考就写满，一行代码都没写出来。
 * 预算取 max_tokens 的 90%，给写代码留出余量；API 要求至少 20000，上限设得太小时不传。
 * 只发给支持的模型（Claude Sonnet 5 和更早的模型不支持，填了别的模型名也不传）。
 * 被拒绝后回退到不支持任务预算的模型（比如 Sonnet 5）也没关系：FALLBACK_BETA 这一版会忽略它，不报错。
 * Sonnet 5.5 沿用以前的做法不传。
 */
export function taskBudgetFor(model: string, maxTokens: number): number | null {
  if (!TASK_BUDGET_MODELS.test(model)) return null;
  const budget = Math.floor((maxTokens * 0.9) / 1000) * 1000;
  return budget >= 20000 ? budget : null;
}

const TASK_BUDGET_MODELS = /^claude-(fable-5(-[12])?|mythos-5(-[12])?|opus-5(-[56])?|opus-4-[78]|sonnet-5-6|haiku-5-5)$/;
const TASK_BUDGET_BETA = "task-budgets-2026-03-13";

/**
 * 回复一直对不上工具的参数格式（strict），被服务端停下了：Opus 5.6、Sonnet 5.6 会这样结束，HTTP 仍是 200，照常计费。
 * 里面的工具调用可能只有半截，不能执行，也不能接进对话；重发一次可能就好。SDK 1.3.0 的类型里还没有这个值。
 */
export function schemaFailed(message: Message): boolean {
  return (message.stop_reason as string | null) === "schema_enforcement_failed";
}

/** Rust 侧停掉的请求 reject 的内容（见 lib.rs 的 AI_CANCELLED） */
const CANCELLED = "__cancelled__";

/** 用户点了「停止」 */
export class Cancelled extends Error {
  constructor() {
    super("已停止");
  }
}

/** 给用户看的失败原因 */
export function errorText(err: unknown): string {
  // Rust 侧的错误是字符串；其余是 Error
  return err instanceof Error ? err.message : String(err);
}
