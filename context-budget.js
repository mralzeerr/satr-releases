// أدوات قياس وضغط سياق سطر. تعمل محليًا فقط ولا ترسل النص لأي عدّاد خارجي.
export const BUDGET_PROFILES = Object.freeze({
  simple: { input: 12_000, output: 2_000 },
  routine: { input: 48_000, output: 8_000 },
  deep: { input: 120_000, output: 16_000 },
});
export const CONTEXT_TARGET_TOKENS = BUDGET_PROFILES.deep.input;
export const CONTEXT_HARD_LIMIT_TOKENS = 160_000;
export const CONTEXT_WARNING_RATIO = 0.8;
export const MAX_HISTORY_MESSAGES = 12;
export const DEFAULT_MAX_OUTPUT_TOKENS = BUDGET_PROFILES.deep.output;
export const MAX_OUTPUT_TOKENS = 32_000;

export const EXCLUDED_DIRS = new Set([
  ".git",
  "node_modules",
  "build",
  "dist",
  ".dart_tool",
  "coverage",
  "pods",
  ".gradle",
  ".idea",
  ".next",
  "out",
  ".cache",
  ".satr-cache",
  "deriveddata",
]);
export const EXCLUDED_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".ico",
  ".webp",
  ".bmp",
  ".tiff",
  ".avif",
  ".zip",
  ".rar",
  ".7z",
  ".gz",
  ".tar",
  ".tgz",
  ".map",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".otf",
  ".mp3",
  ".mp4",
  ".wav",
  ".ogg",
  ".mov",
  ".avi",
  ".exe",
  ".dll",
  ".node",
  ".pdf",
  ".db",
  ".sqlite",
  ".class",
  ".jar",
  ".pyc",
  ".wasm",
  ".log",
  ".trace",
  ".dmp",
]);

const encoder = new TextEncoder();
const MEMORY_PREFIX = "[ذاكرة المهمة المضبوطة]";

export function clampMaxOutputTokens(value = DEFAULT_MAX_OUTPUT_TOKENS) {
  const n = Number.isFinite(Number(value)) ? Math.floor(Number(value)) : DEFAULT_MAX_OUTPUT_TOKENS;
  return Math.max(1, Math.min(MAX_OUTPUT_TOKENS, n));
}

// تقدير محافظ. عند غياب tokenizer الرسمي في التطبيق نعلن دائمًا أنه تقديري.
export function estimateTextTokens(value) {
  if (value == null) return 0;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return Math.ceil(encoder.encode(text).byteLength / 3) + 4;
}

export function isExcludedAiPath(filePath = "") {
  const normalized = String(filePath).replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.some((part) => EXCLUDED_DIRS.has(part.toLowerCase()))) return true;
  const name = (parts.at(-1) || "").toLowerCase();
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot) : "";
  return (
    EXCLUDED_EXTENSIONS.has(ext) ||
    (/(?:^|[._-])(?:bundle|min|generated)(?:[._-]|$)/i.test(name) &&
      /\.(?:js|css|map)$/i.test(name)) ||
    /(?:^|\.)env(?:\.|$)/i.test(name) ||
    /(?:secret|credential|private[-_]?key)/i.test(name) ||
    /(?:package-lock|yarn\.lock|pnpm-lock|pubspec\.lock)$/i.test(name)
  );
}

function blockText(block) {
  if (!block || typeof block !== "object") return "";
  if (block.type === "text") return block.text || "";
  if (block.type === "tool_result")
    return typeof block.content === "string"
      ? block.content
      : (block.content || []).map((part) => part.text || "").join("\n");
  if (block.type === "tool_use")
    return JSON.stringify({ name: block.name, input: block.input || {} });
  return "";
}

function messageText(message) {
  if (typeof message?.content === "string") return message.content;
  return (message?.content || []).map(blockText).filter(Boolean).join("\n");
}

export function hashText(text) {
  let hash = 2166136261;
  const value = String(text || "");
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

export function compactTerminalOutput(value, { maxLines = 180, maxChars = 24_000 } = {}) {
  const text = String(value || "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  if (lines.length <= maxLines && text.length <= maxChars) return text;
  const importantRe = /error|exception|failed|failure|fatal|warning|at .+?:\d+|\bERR!\b|خطأ|فشل/i;
  const picked = new Set();
  const edge = Math.max(20, Math.floor(maxLines * 0.22));
  for (let i = 0; i < Math.min(edge, lines.length); i++) picked.add(i);
  for (let i = Math.max(0, lines.length - edge); i < lines.length; i++) picked.add(i);
  for (let i = 0; i < lines.length && picked.size < maxLines; i++) {
    if (!importantRe.test(lines[i])) continue;
    for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 3); j++) picked.add(j);
  }
  const indexes = [...picked].sort((a, b) => a - b).slice(0, maxLines);
  const output = [];
  let previous = -1;
  for (const index of indexes) {
    if (previous >= 0 && index > previous + 1)
      output.push(`[... حُذف ${index - previous - 1} سطرًا ...]`);
    output.push(lines[index]);
    previous = index;
  }
  if (previous < lines.length - 1)
    output.push(`[... حُذف ${lines.length - previous - 1} سطرًا ...]`);
  const joined = output.join("\n");
  if (joined.length <= maxChars) return joined;
  const half = Math.floor((maxChars - 100) / 2);
  return `${joined.slice(0, half)}\n[... حُذف ${joined.length - half * 2} حرفًا ...]\n${joined.slice(-half)}`;
}

function clipText(text, maxChars, keepTail = false) {
  const value = String(text || "");
  if (value.length <= maxChars) return value;
  const kept = keepTail ? value.slice(-maxChars) : value.slice(0, maxChars);
  return `${keepTail ? "" : kept}\n[... حُذف ${value.length - maxChars} حرفًا من السياق المحلي ...]${keepTail ? `\n${kept}` : ""}`;
}

// إزالة التكرار داخل الحمولة: بلوكات متطابقة، نتائج أداة بالمعرّف نفسه، ومرفقات @ المتكررة.
export function deduplicateMessages(messages = []) {
  const seenToolResults = new Set();
  const seenFileBlocks = new Set();
  const filtered = messages.filter(Boolean);
  const latestUserIndex = filtered.findLastIndex((message) => isActualUserMessage(message));
  // أحدث طلب للمستخدم عقد غير قابل للتغيير: لا نقصه ولا نستبدل أجزاءه أثناء إزالة التكرار.
  // تُزال النسخ الأقدم من الملفات المرفقة بدل المساس بالطلب الحالي.
  const latestText = latestUserIndex >= 0 ? messageText(filtered[latestUserIndex]) : "";
  if (latestText.length <= 200_000) {
    for (const match of latestText.matchAll(/\[محتوى الملف @([^\]]+)\]:\s*```[\s\S]*?```/g)) {
      seenFileBlocks.add(String(match[1]).replace(/\\/g, "/").toLowerCase());
    }
  }
  return filtered.map((message, messageIndex) => {
    if (!Array.isArray(message.content)) return { ...message };
    if (messageIndex === latestUserIndex) {
      return { ...message, content: message.content.map((block) => ({ ...block })) };
    }
    const seenBlocks = new Set();
    const content = [];
    for (const block of message.content) {
      if (block.type === "tool_result") {
        const key = block.tool_use_id || hashText(blockText(block));
        if (seenToolResults.has(key)) continue;
        seenToolResults.add(key);
      }
      const signature = `${block.type}:${hashText(blockText(block) || JSON.stringify(block.source || {}))}`;
      if (seenBlocks.has(signature)) continue;
      seenBlocks.add(signature);
      if (block.type === "text") {
        const pattern = /\[محتوى الملف @([^\]]+)\]:\s*```[\s\S]*?```/g;
        let text = block.text || "";
        text = text.replace(pattern, (full, path) => {
          const key = String(path).replace(/\\/g, "/").toLowerCase();
          if (seenFileBlocks.has(key))
            return `[الملف @${path} مرفق مرة واحدة سابقًا في هذه الحمولة]`;
          seenFileBlocks.add(key);
          return full;
        });
        content.push({ ...block, text });
      } else content.push({ ...block });
    }
    return { ...message, content };
  });
}

function compactMessage(message, keepOpenAiOutput, preserveCurrentUser = false) {
  const copy = { ...message };
  if (!keepOpenAiOutput) delete copy.openai_output;
  if (preserveCurrentUser) return copy;
  if (typeof copy.content === "string") {
    copy.content = clipText(copy.content, 60_000, copy.role !== "user");
    return copy;
  }
  copy.content = (copy.content || []).flatMap((block) => {
    if (block.type === "image") {
      if ((block.source?.data?.length || 0) > 8_000_000)
        return [{ type: "text", text: "[استُبعدت صورة أكبر من 6MB]" }];
      return [{ ...block, cache_control: undefined }];
    }
    if (block.type === "thinking" || block.type === "redacted_thinking") return [];
    if (block.type === "tool_result")
      return [
        {
          ...block,
          content: compactTerminalOutput(blockText(block)),
          cache_control: undefined,
        },
      ];
    if (block.type === "tool_use") {
      const input = { ...(block.input || {}) };
      for (const key of ["content", "old_text", "new_text"]) {
        if (typeof input[key] === "string") input[key] = clipText(input[key], 24_000);
      }
      return [{ ...block, input, cache_control: undefined }];
    }
    if (block.type === "text")
      return [{ ...block, text: clipText(block.text, 60_000), cache_control: undefined }];
    return [{ ...block, cache_control: undefined }];
  });
  return copy;
}

function uniqueLines(lines, limit = 12) {
  const seen = new Set();
  const output = [];
  for (const line of lines) {
    const clean = String(line).replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const key = hashText(clean.toLowerCase());
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(`- ${clipText(clean, 420)}`);
    if (output.length >= limit) break;
  }
  return output;
}

export function buildDecisionMemory(messages = []) {
  const categories = {
    "قرارات وقيود المستخدم": [],
    "المهام المفتوحة": [],
    "الملفات المتغيرة": [],
    "الأخطاء الحالية": [],
    "نتائج متحقق منها": [],
  };
  const oldMemory = messages
    .filter((m) => m.context_summary)
    .map(messageText)
    .join("\n");
  for (const raw of oldMemory.split("\n")) {
    const line = raw.replace(/^[-#\s]+/, "");
    if (/قرار|قيد|يجب|لا |must|decision|constraint/i.test(line))
      categories["قرارات وقيود المستخدم"].push(line);
    else if (/مهمة|TODO|مفتوح|pending|next/i.test(line)) categories["المهام المفتوحة"].push(line);
    else if (/ملف|\.\w{1,8}\b|file/i.test(line)) categories["الملفات المتغيرة"].push(line);
    else if (/خطأ|فشل|error|failed|exception/i.test(line)) categories["الأخطاء الحالية"].push(line);
    else if (/نجح|تحقق|PASS|verified/i.test(line)) categories["نتائج متحقق منها"].push(line);
  }
  for (const message of messages.filter((m) => !m.context_summary)) {
    const text = messageText(message).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const role = message.role === "user" ? "المستخدم: " : "النتيجة: ";
    const line = role + text;
    if (message.role === "user" || /قرار|اتفق|يجب|لا (?:تحذف|تغيّر|تستخدم)|must|do not/i.test(text))
      categories["قرارات وقيود المستخدم"].push(line);
    if (/مطلوب|مهمة|TODO|لاحق|أكمل|pending|next/i.test(text))
      categories["المهام المفتوحة"].push(line);
    for (const match of text.matchAll(/(?:[A-Za-z]:[\\/]|\.\/|\/)?[\w.@ -]+\.[a-z0-9]{1,8}/gi))
      categories["الملفات المتغيرة"].push(match[0]);
    if (/خطأ|فشل|error|failed|exception|HTTP \d+/i.test(text))
      categories["الأخطاء الحالية"].push(line);
    if (/نجح|تم التحقق|PASS|tests? passed|كود الخروج: 0/i.test(text))
      categories["نتائج متحقق منها"].push(line);
  }
  const sections = [MEMORY_PREFIX];
  for (const [name, lines] of Object.entries(categories)) {
    const selected = uniqueLines(lines, name === "قرارات وقيود المستخدم" ? 16 : 10);
    if (selected.length) sections.push(`## ${name}\n${selected.join("\n")}`);
  }
  return clipText(sections.join("\n"), 14_000);
}

function isActualUserMessage(message) {
  if (message?.role !== "user" || message.context_summary) return false;
  if (!Array.isArray(message.content)) return true;
  return message.content.some((block) => block.type !== "tool_result");
}

function latestActualUserMessage(messages = []) {
  return [...messages].reverse().find(isActualUserMessage);
}

export function classifyTask(messages = []) {
  const last = latestActualUserMessage(messages);
  const text = messageText(last).toLowerCase();
  if (text.length > 80_000) return "deep";
  const intentText = text.slice(0, 20_000);
  const files = new Set(
    [...intentText.matchAll(/@[\w./\\-]+|[\w./\\-]+\.[a-z0-9]{1,8}/gi)].map((m) => m[0]),
  );
  if (
    files.size >= 3 ||
    /متعدد|عميق|architecture|migration|refactor|مشروع كامل|ثلاثة ملفات/i.test(intentText)
  )
    return "deep";
  if (
    files.size ||
    /عدّل|أنشئ|اصلح|أصلح|نفّ?ذ|ابن|اختبر|شغّل|code|implement|fix|test|run/i.test(intentText)
  )
    return "routine";
  return "simple";
}

export function selectToolsForTask(tools = [], taskClass = "routine", messages = []) {
  if (taskClass === "simple") return [];
  const text = messageText(latestActualUserMessage(messages));
  const names = new Set(["read_file", "write_file", "edit_file", "list_dir"]);
  if (/شغّل|اختبر|بناء|طرفية|command|run|test|build|install/i.test(text) || taskClass === "deep") {
    names.add("run_command");
    names.add("kill_process");
    names.add("read_command_output");
  }
  if (/احذف|إزالة|delete|remove/i.test(text)) names.add("delete_path");
  return tools.filter((tool) => names.has(tool.name));
}

// واجهة مباشرة لحلقة الوكيل: تختار أقل مجموعة أدوات لازمة، ثم تنقل نقطة
// Prompt Cache إلى آخر أداة فعلية بدل فقدها عند ترشيح القائمة الأصلية.
export function selectToolsForRequest(messages = [], tools = []) {
  const selected = selectToolsForTask(tools, classifyTask(messages), messages);
  return selected.map((tool, index) => {
    const copy = { ...tool };
    delete copy.cache_control;
    if (index === selected.length - 1) copy.cache_control = { type: "ephemeral" };
    return copy;
  });
}

function estimateBlock(block) {
  if (block?.type === "image") {
    const bytes = Math.ceil((block.source?.data?.length || 0) * 0.75);
    return Math.ceil(bytes / 50) + 85;
  }
  return estimateTextTokens(blockText(block));
}

export function estimateRequestTokens({ messages = [], systemText = "", tools = [] } = {}) {
  let tokens = estimateTextTokens(systemText) + estimateTextTokens(tools);
  for (const message of messages) {
    tokens += 8;
    if (typeof message.content === "string") tokens += estimateTextTokens(message.content);
    else for (const block of message.content || []) tokens += estimateBlock(block);
    if (message.openai_output) tokens += estimateTextTokens(message.openai_output);
  }
  return tokens;
}

export function estimateConversationTokens(messages = []) {
  return estimateRequestTokens({ messages }) + 4_000;
}

function sourceBreakdown(messages, systemText, tools, extras) {
  const buckets = {
    system_developer_instructions: estimateTextTokens(systemText),
    conversation_history: 0,
    workspace_context:
      estimateTextTokens(extras.projectIndex || "") + estimateTextTokens(extras.rules || ""),
    selected_files: 0,
    tool_definitions: estimateTextTokens(tools),
    tool_results: 0,
    terminal_output: 0,
    attachments: 0,
    current_user_prompt: 0,
  };
  const latestUser = messages.findLastIndex(
    (m) => m.role === "user" && !(m.content || []).some?.((b) => b.type === "tool_result"),
  );
  messages.forEach((message, index) => {
    const blocks =
      typeof message.content === "string"
        ? [{ type: "text", text: message.content }]
        : message.content || [];
    for (const block of blocks) {
      const tokens = estimateBlock(block);
      if (block.type === "image") buckets.attachments += tokens;
      else if (block.type === "tool_result") {
        // الفئات متبادلة كي لا يظهر سجل الطرفية مرتين في نسب الإسناد.
        if (/\[كود الخروج:|\[العملية|error|exception|npm ERR|خطأ|فشل/i.test(blockText(block)))
          buckets.terminal_output += tokens;
        else buckets.tool_results += tokens;
      } else if (/\[محتوى الملف @[^\]]+\]:/.test(blockText(block)))
        buckets.selected_files += tokens;
      else if (index === latestUser) buckets.current_user_prompt += tokens;
      else buckets.conversation_history += tokens;
    }
    if (message.openai_output)
      buckets.conversation_history += estimateTextTokens(message.openai_output);
  });
  // projectIndex/rules جزء من systemText فعليًا؛ لا نعدهما مرتين في الإجمالي التشخيصي.
  buckets.system_developer_instructions = Math.max(
    0,
    buckets.system_developer_instructions - buckets.workspace_context,
  );
  return buckets;
}

function removeOrphanedToolResults(messages) {
  const output = [...messages];
  while (
    output.length &&
    Array.isArray(output[0].content) &&
    output[0].content.length &&
    output[0].content.every((b) => b.type === "tool_result")
  )
    output.shift();
  return output;
}

export function buildContextBudget({
  messages = [],
  systemText = "",
  tools = [],
  extras = {},
  targetInputTokens,
} = {}) {
  const originalLatest = latestActualUserMessage(messages);
  const originalLatestText = messageText(originalLatest);
  // حاجز ثابت الزمن قبل مصنف المسارات؛ يمنع regex من فحص حمولة بملايين الأحرف.
  if (originalLatestText.length > CONTEXT_HARD_LIMIT_TOKENS * 3) {
    const error = new Error(
      `طلبك الحالي محفوظ كاملًا لكنه أكبر من الحد الآمن. لم يُرسل ولم يُقص؛ قسّمه إلى ${Math.ceil(originalLatestText.length / (CONTEXT_HARD_LIMIT_TOKENS * 3))} أجزاء أو أرفق الملفات للاسترجاع المحلي.`,
    );
    error.code = "SATR_CONTEXT_TOO_LARGE";
    error.currentUser = {
      hash: hashText(originalLatestText), originalChars: originalLatestText.length,
      suggestedChunks: Math.ceil(originalLatestText.length / (CONTEXT_HARD_LIMIT_TOKENS * 3)),
    };
    throw error;
  }
  const taskClass = classifyTask(messages);
  const target = Math.min(
    targetInputTokens || BUDGET_PROFILES[taskClass].input,
    CONTEXT_HARD_LIMIT_TOKENS,
  );
  const oversizedImage = Array.isArray(originalLatest?.content)
    && originalLatest.content.find((block) => block.type === "image" && (block.source?.data?.length || 0) > 8_000_000);
  if (oversizedImage) {
    const error = new Error("الصورة الحالية محفوظة لكنها أكبر من حد سياق الذكاء الآمن. لم تُرسل ولم تُضغط سرًا؛ صغّر الصورة ثم أعد المحاولة.");
    error.code = "SATR_ATTACHMENT_TOO_LARGE";
    throw error;
  }
  const minimumEstimate = estimateTextTokens(systemText) + estimateTextTokens(tools) + estimateTextTokens(originalLatestText);
  if (minimumEstimate > CONTEXT_HARD_LIMIT_TOKENS) {
    const error = new Error(
      `طلبك الحالي محفوظ كاملًا لكنه يتجاوز الحد الآمن ${CONTEXT_HARD_LIMIT_TOKENS.toLocaleString("en-US")} توكن (${minimumEstimate.toLocaleString("en-US")}). لم يُرسل ولم يُقص؛ قسّم النص أو أرفق الملفات واطلب مقاطع محددة.`,
    );
    error.code = "SATR_CONTEXT_TOO_LARGE";
    error.currentUser = {
      hash: hashText(originalLatestText), originalChars: originalLatestText.length,
      suggestedChunks: Math.max(2, Math.ceil(minimumEstimate / target)),
    };
    throw error;
  }
  const clean = deduplicateMessages(messages);
  const existingMemory = clean.filter((m) => m.context_summary);
  const ordinary = clean.filter((m) => !m.context_summary);
  const split = Math.max(0, ordinary.length - MAX_HISTORY_MESSAGES);
  const older = [...existingMemory, ...ordinary.slice(0, split)];
  let recent = removeOrphanedToolResults(ordinary.slice(split));
  const lastAssistant = recent.findLastIndex((m) => m.role === "assistant");
  const currentUser = recent.findLastIndex(isActualUserMessage);
  recent = recent.map((m, i) => compactMessage(m, i === lastAssistant, i === currentUser));
  const summarized = [...older];
  const assemble = () => {
    const memory = summarized.length ? buildDecisionMemory(summarized) : "";
    return memory ? [{ role: "user", content: memory, context_summary: true }, ...recent] : recent;
  };
  let budgeted = assemble();
  let estimate = estimateRequestTokens({ messages: budgeted, systemText, tools });
  while (estimate > target && recent.length > 2) {
    summarized.push(recent.shift());
    recent = removeOrphanedToolResults(recent);
    budgeted = assemble();
    estimate = estimateRequestTokens({ messages: budgeted, systemText, tools });
  }
  if (estimate > target) {
    budgeted = budgeted.map((message, index) => {
      if (index === budgeted.length - 1) return message; // لا نقص طلب المستخدم الحالي سرًا
      if (typeof message.content === "string")
        return { ...message, content: clipText(message.content, 24_000, true) };
      return {
        ...message,
        openai_output: undefined,
        content: (message.content || []).map((block) =>
          block.type === "tool_result"
            ? {
                ...block,
                content: compactTerminalOutput(blockText(block), {
                  maxLines: 90,
                  maxChars: 12_000,
                }),
              }
            : block.type === "text"
              ? { ...block, text: clipText(block.text, 24_000, true) }
              : block,
        ),
      };
    });
    estimate = estimateRequestTokens({ messages: budgeted, systemText, tools });
  }
  if (estimate > CONTEXT_HARD_LIMIT_TOKENS) {
    const latest = latestActualUserMessage(budgeted);
    const latestText = messageText(latest);
    const error = new Error(
      `طلبك الحالي محفوظ كاملًا لكنه يتجاوز الحد الآمن ${CONTEXT_HARD_LIMIT_TOKENS.toLocaleString("en-US")} توكن (${estimate.toLocaleString("en-US")}). لم يُرسل ولم يُقص؛ قسّم النص أو أرفق الملفات واطلب مقاطع محددة.`,
    );
    error.code = "SATR_CONTEXT_TOO_LARGE";
    error.currentUser = {
      hash: hashText(latestText),
      originalChars: latestText.length,
      suggestedChunks: Math.max(2, Math.ceil(estimate / target)),
    };
    throw error;
  }
  const breakdown = sourceBreakdown(budgeted, systemText, tools, extras);
  const sources = Object.entries(breakdown).map(([type, estimated_tokens]) => ({
    type,
    name: type,
    estimated_tokens,
    bytes: estimated_tokens * 3,
  }));
  return {
    messages: budgeted,
    inputTokensEstimated: estimate,
    estimateKind: "estimated_utf8_local",
    taskClass,
    targetInputTokens: target,
    compacted: summarized.length > 0 || budgeted.length < clean.length,
    summarizedMessages: summarized.length,
    breakdown,
    sources,
    fileSources: sources.filter((s) => s.type === "selected_files" || s.type === "attachments"),
  };
}

export function safeDiagnostic({
  model,
  provider,
  context,
  maxOutputTokens,
  requestId,
  iteration = 1,
}) {
  const output = clampMaxOutputTokens(maxOutputTokens);
  const topSources = Object.entries(context.breakdown || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([type, tokens]) => ({ type, tokens }));
  return {
    event: "ai_request_budget",
    request_id: String(requestId || "").slice(0, 32),
    model: String(model || "").slice(0, 80),
    provider: String(provider || "").slice(0, 30),
    iteration,
    token_count_kind: context.estimateKind || "estimated",
    task_class: context.taskClass,
    ...context.breakdown,
    max_output_tokens: output,
    input_tokens_estimated: context.inputTokensEstimated,
    total_estimated_tokens: context.inputTokensEstimated + output,
    messages_count: context.messages.length,
    compacted: context.compacted,
    summarized_messages: context.summarizedMessages,
    top_sources: topSources,
  };
}
