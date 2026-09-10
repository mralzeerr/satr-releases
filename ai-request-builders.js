import { hashText } from "./context-budget.js";

function languageSymbols(text = "") {
  const lines = String(text).split(/\r?\n/);
  const imports = lines.filter((line) => /^\s*(?:import|export\s+.*from|const\s+.*require\(|use\s+|from\s+\S+\s+import)/.test(line)).slice(0, 20);
  const symbols = lines.filter((line) => /\b(?:class|function|interface|type|enum|def|struct|fn)\s+[A-Za-z_$][\w$]*/.test(line)).slice(0, 30);
  return [...imports, ...symbols].join("\n");
}

export function buildInlineEditPayload({
  filePath, language, fullText = "", selectionStart, selectionEnd, cursorOffset = 0, instruction = "",
}) {
  const hasSelection = Number.isInteger(selectionStart) && Number.isInteger(selectionEnd) && selectionEnd > selectionStart;
  const start = hasSelection ? selectionStart : Math.max(0, cursorOffset - 4_000);
  const end = hasSelection ? selectionEnd : Math.min(fullText.length, cursorOffset + 2_000);
  const selected = hasSelection ? fullText.slice(start, end) : "";
  const before = hasSelection ? fullText.slice(Math.max(0, start - 2_000), start) : "";
  const after = hasSelection ? fullText.slice(end, Math.min(fullText.length, end + 2_000)) : "";
  const symbols = languageSymbols(fullText.slice(0, 80_000));
  const rangeId = `${start}:${end}:${hashText(selected || fullText.slice(start, end))}`;
  const sections = [
    `الملف: ${filePath}`,
    `اللغة: ${language}`,
    `Range-ID: ${rangeId}`,
    symbols ? `الاستيرادات والرموز المرتبطة:\n${symbols}` : "",
    before ? `السياق قبل النطاق:\n\`\`\`\n${before}\n\`\`\`` : "",
    hasSelection ? `النص المحدد (أرسِل بديله فقط):\n\`\`\`\n${selected}\n\`\`\`` : `السياق حول المؤشر:\n\`\`\`\n${fullText.slice(start, end)}\n\`\`\``,
    after ? `السياق بعد النطاق:\n\`\`\`\n${after}\n\`\`\`` : "",
    `التعليمات: ${instruction}`,
    hasSelection ? "أعد النص البديل للنطاق فقط داخل كتلة كود واحدة." : "أعد التعديل المقترح للمنطقة المعروضة داخل كتلة كود واحدة.",
  ].filter(Boolean);
  return {
    content: sections.join("\n\n"),
    target: hasSelection ? selected : fullText.slice(start, end),
    hasSelection,
    rangeId,
    selectedHash: hasSelection ? hashText(selected) : "",
    originalChars: fullText.length,
    start,
    end,
  };
}

export function buildGhostPayload({ language, before = "", after = "" }) {
  const nearBefore = before.slice(-8_000);
  const nearAfter = after.slice(0, 2_000);
  const content = `اللغة: ${language}\n${nearBefore}<CURSOR>${nearAfter}`;
  return { content, fingerprint: hashText(content), contextChars: content.length };
}

export class LatestRequestController {
  constructor({ cacheTtlMs = 30_000 } = {}) {
    this.controller = null;
    this.sequence = 0;
    this.cacheTtlMs = cacheTtlMs;
    this.cache = new Map();
  }

  begin() {
    this.controller?.abort();
    this.controller = new AbortController();
    const sequence = ++this.sequence;
    return { signal: this.controller.signal, sequence };
  }

  isCurrent(sequence) {
    return sequence === this.sequence && !this.controller?.signal.aborted;
  }

  cancel(sequence) {
    if (sequence != null && sequence !== this.sequence) return;
    this.controller?.abort();
    this.sequence++;
  }

  getCached(key, now = Date.now()) {
    const item = this.cache.get(key);
    if (!item || now - item.at > this.cacheTtlMs) return null;
    return item.value;
  }

  setCached(key, value, now = Date.now()) {
    this.cache.set(key, { value, at: now });
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
  }
}
