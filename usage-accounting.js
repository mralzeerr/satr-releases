export const PRICING_CATALOG = Object.freeze({
  "gpt-5.6-sol": { input: 4, cacheWrite: 5, cachedInput: 0.4, output: 20, currency: "USD", verified: "2026-09-10", source: "https://developers.openai.com/api/docs/models/gpt-5.6-sol" },
  "claude-fable-5": { input: 10, cacheWrite: 12.5, cachedInput: 1, output: 50, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-opus-5": { input: 5, cacheWrite: 6.25, cachedInput: 0.5, output: 25, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-opus-4-8": { input: 5, cacheWrite: 6.25, cachedInput: 0.5, output: 25, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-opus-4-7": { input: 5, cacheWrite: 6.25, cachedInput: 0.5, output: 25, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-opus-4-6": { input: 5, cacheWrite: 6.25, cachedInput: 0.5, output: 25, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-sonnet-5": { input: 3, cacheWrite: 3.75, cachedInput: 0.3, output: 15, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-sonnet-4-6": { input: 3, cacheWrite: 3.75, cachedInput: 0.3, output: 15, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
  "claude-haiku-4-5": { input: 1, cacheWrite: 1.25, cachedInput: 0.1, output: 5, currency: "USD", verified: "2026-09-10", source: "https://platform.claude.com/docs/en/about-claude/pricing" },
});

export function pricingFor(model = "") {
  if (model === "openrouter/free" || String(model).endsWith(":free")) {
    return { input: 0, cacheWrite: 0, cachedInput: 0, output: 0, currency: "USD", verified: "2026-09-10", source: "OpenRouter free model catalog" };
  }
  if (String(model).startsWith("gpt-5.6-sol")) return PRICING_CATALOG["gpt-5.6-sol"];
  return PRICING_CATALOG[model] || null;
}

export function normalizeUsage(raw = {}) {
  const cached = raw.cache_read_input_tokens || raw.cached_input_tokens || 0;
  const cacheWrite = raw.cache_creation_input_tokens || raw.cache_write_input_tokens || 0;
  const rawInput = raw.input_tokens || 0;
  const input = raw.input_tokens_includes_cache ? rawInput : rawInput + cached + cacheWrite;
  const output = raw.output_tokens || 0;
  return {
    input,
    uncachedInput: Math.max(0, input - cached - cacheWrite),
    cachedInput: cached,
    cacheWrite,
    output,
    reasoning: raw.reasoning_tokens || 0,
    total: input + output,
    cacheHitRate: input > 0 ? cached / input : 0,
  };
}

export function calculateUsageCost(raw, model) {
  const usage = normalizeUsage(raw);
  const pricing = pricingFor(model);
  if (!pricing) return { usage, cost: null, savings: null, pricing: null };
  const cost = (
    usage.uncachedInput * pricing.input +
    usage.cacheWrite * pricing.cacheWrite +
    usage.cachedInput * pricing.cachedInput +
    usage.output * pricing.output
  ) / 1_000_000;
  const noCacheCost = (usage.input * pricing.input + usage.output * pricing.output) / 1_000_000;
  // قد تكون كتابة الكاش أغلى من الإدخال غير المخزن في طلبها الأول؛ نحتفظ بالقيمة
  // السالبة حتى يكون التجميع عبر الطلبات صافيًا ماليًا حقيقيًا من usage الفعلي.
  return { usage, cost, savings: noCacheCost - cost, pricing };
}
