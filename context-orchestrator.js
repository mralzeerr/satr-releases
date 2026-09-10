import {
  BUDGET_PROFILES,
  CONTEXT_HARD_LIMIT_TOKENS,
  MAX_OUTPUT_TOKENS,
  buildContextBudget,
  clampMaxOutputTokens,
  classifyTask,
  safeDiagnostic,
  selectToolsForRequest,
} from "./context-budget.js";

function stableHash(value) {
  let hash = 2166136261;
  for (const char of String(value || "")) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

function abortError() {
  return new DOMException("Aborted", "AbortError");
}

function promptCacheConfig(model, promptCacheKey) {
  const normalized = String(model || "").toLowerCase();
  if (/^gpt-5\.6(?:-|$)/.test(normalized)) {
    return {
      prompt_cache_key: promptCacheKey,
      prompt_cache_options: { mode: "implicit", ttl: "30m" },
    };
  }
  return { prompt_cache_key: promptCacheKey, prompt_cache_retention: "24h" };
}

export const REQUEST_OUTPUT_LIMITS = Object.freeze({
  ghost: 128,
  block_completion: 256,
  simple: 2_000,
  explain_error: 2_000,
  inline_edit: 4_000,
  routine: 8_000,
  deep: 16_000,
  exceptional: 32_000,
});

export class TokenRateQueue {
  constructor({ tpmLimit = 1_000_000, safetyRatio = 0.88, windowMs = 60_000, now = () => Date.now() } = {}) {
    this.tpmLimit = tpmLimit;
    this.safetyRatio = safetyRatio;
    this.windowMs = windowMs;
    this.now = now;
    this.reservations = [];
    this.tail = Promise.resolve();
  }

  _prune() {
    const cutoff = this.now() - this.windowMs;
    this.reservations = this.reservations.filter((item) => item.at > cutoff);
  }

  available() {
    this._prune();
    return Math.max(0, Math.floor(this.tpmLimit * this.safetyRatio)
      - this.reservations.reduce((sum, item) => sum + item.tokens, 0));
  }

  updateFromHeaders(headers) {
    const raw = headers?.get?.("x-ratelimit-limit-tokens") || headers?.get?.("x-ratelimit-limit-tokens-minute");
    const value = Number(String(raw || "").replace(/[^0-9.]/g, ""));
    if (Number.isFinite(value) && value > 0) this.tpmLimit = value;
  }

  async acquire(tokens, { signal, onWait } = {}) {
    const amount = Math.max(1, Math.ceil(tokens));
    if (amount > this.tpmLimit * this.safetyRatio) {
      throw new Error(`الطلب المتوقع ${amount.toLocaleString("en-US")} يتجاوز هامش TPM الآمن؛ قُسّمت المهمة قبل الإرسال.`);
    }
    const enter = async () => {
      while (this.available() < amount) {
        if (signal?.aborted) throw abortError();
        const oldest = this.reservations[0];
        const waitMs = Math.max(50, oldest.at + this.windowMs - this.now());
        onWait?.({ reason: "tpm_queue", remainingSeconds: Math.ceil(waitMs / 1000) });
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, waitMs);
          signal?.addEventListener("abort", () => { clearTimeout(timer); reject(abortError()); }, { once: true });
        });
      }
      this.reservations.push({ at: this.now(), tokens: amount });
      onWait?.({ reason: "tpm_queue", remainingSeconds: 0 });
      return { tokens: amount, at: this.now() };
    };
    // طابور FIFO يمنع سباق عدة محادثات على رصيد الدقيقة نفسه.
    const turn = this.tail.then(enter, enter);
    this.tail = turn.catch(() => {});
    return turn;
  }
}

export class ContextOrchestrator {
  constructor(options = {}) {
    this.rateQueue = options.rateQueue || new TokenRateQueue(options);
  }

  prepare({
    messages = [], systemText = "", tools = [], extras = {}, requestedOutputTokens,
    mode = "agent", requestKind, workspace = "", model = "", userScope = "local",
  } = {}) {
    const inferred = mode === "utility" ? "simple" : classifyTask(messages);
    const taskClass = requestKind && REQUEST_OUTPUT_LIMITS[requestKind] ? requestKind : inferred;
    const budgetClass = ["routine", "deep", "simple"].includes(taskClass)
      ? taskClass
      : taskClass === "ghost" || taskClass === "block_completion" || taskClass === "explain_error"
        ? "simple"
        : taskClass === "inline_edit" ? "routine" : inferred;
    const profile = BUDGET_PROFILES[budgetClass];
    const uniqueTools = [...new Map(tools.map((tool) => [tool.name, tool])).values()];
    const activeTools = mode === "utility" ? [] : selectToolsForRequest(messages, uniqueTools);
    const defaultOutput = REQUEST_OUTPUT_LIMITS[taskClass] || profile.output;
    const requested = requestedOutputTokens == null ? defaultOutput : requestedOutputTokens;
    const outputTokens = clampMaxOutputTokens(taskClass === "exceptional" ? requested : Math.min(requested, defaultOutput));
    if (outputTokens === MAX_OUTPUT_TOKENS && taskClass !== "exceptional") {
      throw new Error("الحد الاستثنائي 32,000 يتطلب requestKind=exceptional وسببًا مسجلًا.");
    }
    const context = buildContextBudget({
      messages,
      systemText,
      tools: activeTools,
      extras,
      targetInputTokens: profile.input,
    });
    if (context.inputTokensEstimated > CONTEXT_HARD_LIMIT_TOKENS || outputTokens > MAX_OUTPUT_TOKENS) {
      throw new Error("أوقف ContextOrchestrator طلبًا يتجاوز الحد الصلب.");
    }
    const cacheKey = this.cacheKey({ workspace, model, userScope, requestKind: taskClass });
    return {
      context, tools: activeTools, outputTokens, taskClass, cacheKey,
      cache: promptCacheConfig(model, cacheKey),
    };
  }

  diagnostic({ model, provider, prepared, requestId, iteration }) {
    return safeDiagnostic({
      model, provider, context: prepared.context, maxOutputTokens: prepared.outputTokens,
      requestId, iteration,
    });
  }

  cacheKey({ workspace, model, userScope = "local", requestKind = "agent" }) {
    // لا يحتوي المفتاح مسار المستخدم أو أي نص حساس.
    return `satr:${stableHash(userScope)}:${stableHash(workspace || "none")}:${stableHash(model || "default")}:${stableHash(requestKind)}:v2`;
  }

  async beforeSend(prepared, options = {}) {
    return this.rateQueue.acquire(prepared.context.inputTokensEstimated + prepared.outputTokens, options);
  }

  updateRateLimits(headers) {
    this.rateQueue.updateFromHeaders(headers);
  }

  complete(diagnostic, usage = {}, { startedAt = Date.now(), attempts = 1 } = {}) {
    const rawInput = usage.input_tokens || 0;
    const cached = usage.cache_read_input_tokens || usage.cached_input_tokens || 0;
    const cacheWrite = usage.cache_creation_input_tokens || usage.cache_write_input_tokens || 0;
    const output = usage.output_tokens || 0;
    const reasoning = usage.reasoning_tokens || 0;
    const input = usage.input_tokens_includes_cache ? rawInput : rawInput + cached + cacheWrite;
    return {
      ...diagnostic,
      event: "ai_request_usage",
      actual_input_tokens: input,
      cached_input_tokens: cached,
      cache_write_tokens: cacheWrite,
      output_tokens: output,
      reasoning_tokens: reasoning,
      total_tokens: input + output,
      cache_hit_rate: input > 0 ? cached / input : 0,
      request_attempts: attempts,
      response_time_ms: Math.max(0, Date.now() - startedAt),
    };
  }
}

export const tokenBudgetManager = new ContextOrchestrator();
