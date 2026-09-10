import {
  clampMaxOutputTokens,
  isExcludedAiPath,
} from './context-budget.js';
import { tokenBudgetManager } from './context-orchestrator.js';

// ============================================================
//  وكيل الذكاء الاصطناعي — Claude Fable 5
//  يبني التطبيقات، يعدّل الملفات، يشغّل الأوامر، ويصلح الأخطاء
//  ذاتيًا في حلقة متكررة.
// ============================================================

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
// نقطة Moonshot المتوافقة مع صيغة Anthropic — نفس شكل الطلبات والردود والأدوات
const MOONSHOT_URL = 'https://api.moonshot.ai/anthropic/v1/messages';
// OpenRouter يستخدم صيغة OpenAI (chat/completions) — نترجم إليها ومنها في المحوّل أدناه
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';
const FALLBACK_MODEL = 'claude-opus-4-8';

// الموديلات المتاحة للاختيار — الأسعار بالدولار لكل مليون توكن (إدخال/إخراج)
// الموديلات المجانية (free) عبر OpenRouter: تلزمها مفتاح OpenRouter مجاني، وقائمتها
// تتغير باستمرار — عند تحديثها اختر فقط موديلات تدعم الأدوات (tools=true في /api/v1/models)
export const MODELS = [
  { id: 'claude-fable-5',   label: 'Fable 5',   in: 10, out: 50 },
  { id: 'claude-opus-5',    label: 'Opus 5',    in: 5,  out: 25 },
  { id: 'claude-sonnet-5',  label: 'Sonnet 5',  in: 3,  out: 15 },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', in: 1,  out: 5 },
  { id: 'claude-opus-4-8',  label: 'Opus 4.8',  in: 5,  out: 25 },
  { id: 'claude-opus-4-7',  label: 'Opus 4.7',  in: 5,  out: 25 },
  { id: 'claude-opus-4-6',  label: 'Opus 4.6',  in: 5,  out: 25 },
  { id: 'claude-opus-3',    label: 'Opus 3',    in: 15, out: 75 },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6', in: 3, out: 15 },
  { id: 'kimi-k3',          label: 'Kimi K3',   in: 3,  out: 15, provider: 'moonshot' },
  { id: 'gpt-5.6-sol-medium',  label: 'GPT-5.6 Sol — Medium', provider: 'openai', apiModel: 'gpt-5.6-sol', reasoning: 'medium', in: 4, out: 20 },
  { id: 'gpt-5.6-sol-high',    label: 'GPT-5.6 Sol — High', provider: 'openai', apiModel: 'gpt-5.6-sol', reasoning: 'high', in: 4, out: 20 },
  { id: 'gpt-5.6-sol-xhigh',   label: 'GPT-5.6 Sol — Extra High', provider: 'openai', apiModel: 'gpt-5.6-sol', reasoning: 'xhigh', in: 4, out: 20 },
  { id: 'gpt-5.6-terra-medium', label: 'GPT-5.6 Terra — Balanced', provider: 'openai', apiModel: 'gpt-5.6-terra', reasoning: 'medium', in: 2, out: 12 },
  { id: 'gpt-5.6-luna-medium',  label: 'GPT-5.6 Luna — Economy', provider: 'openai', apiModel: 'gpt-5.6-luna', reasoning: 'medium', in: 0.2, out: 1.2 },
  // OpenRouter free catalog verified 2026-09-10. The automatic router is first so
  // the editor can keep working when an individual free provider is temporarily full.
  { id: 'openrouter/free',                         label: 'Auto Free — Best Available', in: 0, out: 0, provider: 'openrouter', free: true },
  { id: 'nex-agi/nex-n2.5-pro:free',              label: 'Nex N2.5 Pro',                in: 0, out: 0, provider: 'openrouter', free: true },
  { id: 'cohere/north-mini-code:free',             label: 'North Mini Code',             in: 0, out: 0, provider: 'openrouter', free: true },
  { id: 'poolside/laguna-s-2.1:free',              label: 'Laguna S 2.1',                 in: 0, out: 0, provider: 'openrouter', free: true },
  { id: 'nvidia/nemotron-3.5-lightning:free',      label: 'Nemotron 3.5 Lightning',       in: 0, out: 0, provider: 'openrouter', free: true },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', label: 'Nemotron 3 Ultra',             in: 0, out: 0, provider: 'openrouter', free: true },
];
export const DEFAULT_MODEL = 'claude-fable-5';

export function providerOf(model) {
  return MODELS.find((m) => m.id === model)?.provider || 'anthropic';
}
export function isFreeModel(model) {
  return !!MODELS.find((m) => m.id === model)?.free;
}
const modelInfo = (model) => MODELS.find((m) => m.id === model);
const apiModelFor = (model) => modelInfo(model)?.apiModel || model;
const apiUrlFor = (model) => (providerOf(model) === 'moonshot' ? MOONSHOT_URL : ANTHROPIC_URL);

// أدوات الوكيل — يقرأها Claude ويقرر متى يستخدمها
export const TOOLS = [
  {
    name: 'read_file',
    description: 'اقرأ محتوى ملف من مساحة العمل. استخدمه قبل تعديل أي ملف لمعرفة محتواه الحالي.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'المسار الكامل للملف' },
        query: { type: 'string', description: 'رمز أو نص لاسترجاع مقطع قريب منه بدل الملف كاملًا' },
        start_line: { type: 'number', description: 'أول سطر مطلوب (اختياري)' },
        end_line: { type: 'number', description: 'آخر سطر مطلوب (اختياري، بحد 300 سطر)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'أنشئ ملفًا جديدًا أو استبدل محتوى ملف موجود بالكامل. ينشئ المجلدات الأب تلقائيًا.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'المسار الكامل للملف' },
        content: { type: 'string', description: 'المحتوى الكامل للملف' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'list_dir',
    description: 'اعرض قائمة الملفات والمجلدات داخل مسار معيّن.',
    input_schema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'مسار المجلد' } },
      required: ['path'],
    },
  },
  {
    name: 'edit_file',
    description: 'عدّل جزءًا من ملف موجود: استبدل نصًا محددًا بنص جديد دون إعادة كتابة الملف كاملًا. يجب أن يطابق old_text محتوى الملف حرفيًا (بما في ذلك المسافات) وأن يظهر مرة واحدة فقط، أو استخدم replace_all لاستبدال كل التكرارات. فضّله على write_file عند تعديل ملفات كبيرة.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'المسار الكامل للملف' },
        old_text: { type: 'string', description: 'النص الحالي المطلوب استبداله (مطابقة حرفية)' },
        new_text: { type: 'string', description: 'النص الجديد' },
        replace_all: { type: 'boolean', description: 'استبدال كل التكرارات (افتراضيًا: false ويجب أن يكون النص فريدًا)' },
      },
      required: ['path', 'old_text', 'new_text'],
    },
  },
  {
    name: 'run_command',
    description: 'شغّل أمرًا في الطرفية (PowerShell على ويندوز) داخل مجلد المشروع. استخدمه لتثبيت الحزم، تشغيل البناء، أو تشغيل الاختبارات. النتيجة (stdout+stderr) تُعاد إليك لتقرأ الأخطاء وتصلحها. للعمليات الطويلة التي لا تنتهي (مثل خوادم التطوير npm run dev / npm start) مرّر background=true حتى لا تنتظر انتهاءها — ستحصل على المخرجات الأولية ومعرّف العملية.',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'الأمر المطلوب تنفيذه' },
        background: { type: 'boolean', description: 'true للعمليات المستمرة (خوادم التطوير) — يعيد المخرجات الأولية ويترك العملية تعمل' },
      },
      required: ['command'],
    },
  },
  {
    name: 'read_command_output',
    description: 'اقرأ جزءًا محدودًا من مخرجات أمر شُغّل سابقًا عبر run_command. استخدم المعرّف المعاد من الأمر، ومرّر offset لمتابعة القراءة دون إعادة إدخال السجل كاملًا في السياق.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'معرّف الأمر' },
        offset: { type: 'number', description: 'موضع بدء القراءة؛ القيمة السالبة تقرأ من نهاية المخرجات' },
        limit: { type: 'number', description: 'الحد الأقصى للحروف (حتى 24000)' },
      },
      required: ['id'],
    },
  },
  {
    name: 'kill_process',
    description: 'أوقف عملية تعمل في الخلفية بمعرّفها (الذي أعاده run_command).',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'معرّف العملية' } },
      required: ['id'],
    },
  },
  {
    name: 'delete_path',
    description: 'احذف ملفًا أو مجلدًا.',
    input_schema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'المسار المطلوب حذفه' } },
      required: ['path'],
    },
  },
];

function systemPrompt(workspace, extras = {}) {
  const sections = [];
  if (extras.rules) {
    sections.push(`تعليمات المستخدم الدائمة لهذا المشروع (من ملف satr.md — التزم بها دائمًا):\n${extras.rules}`);
  }
  if (extras.learningMode) {
    sections.push(`وضع التعلّم مفعّل: المستخدم يتعلم البرمجة. اشرح بالعربية المبسطة قبل كل خطوة ماذا ستفعل ولماذا، وبعد كل ملف تنشئه لخّص فكرته التقنية في سطرين كدرس صغير. اجعل الشرح ممتعًا وتدريجيًا دون إطالة مملة.`);
  }
  return `أنت وكيل برمجي خبير مدمج داخل محرر أكواد اسمه "سطر (Satr)". تعمل بشكل مستقل لبناء التطبيقات وإصلاح الأخطاء دون أن يكتب المستخدم أي كود.

مجلد العمل الحالي: ${workspace || '(لم يُفتح مجلد بعد)'}
${sections.length ? '\n' + sections.join('\n\n') + '\n' : ''}

مبادئ العمل:
- عندما يطلب المستخدم بناء شيء، خطّط ثم نفّذ مباشرة باستخدام الأدوات. لا تكتفِ بالشرح.
- استخدم write_file لإنشاء الملفات الجديدة، و edit_file للتعديلات الجزئية على الملفات الموجودة (أوفر وأدق من إعادة كتابة الملف كاملًا).
- استخدم run_command لتثبيت الحزم وتشغيل المشاريع. للخوادم المستمرة (npm run dev ونحوها) مرّر background=true حتى لا تعلق في الانتظار، وأوقفها لاحقًا بـ kill_process إن لزم.
- بعد أي أمر، اقرأ النتيجة. إن ظهر خطأ، أصلحه بنفسك وأعد المحاولة حتى ينجح — لا تتوقف وتسأل المستخدم عن أخطاء يمكنك إصلاحها.
- اكتب كودًا نظيفًا وحديثًا. للواجهات: صمّم واجهات جميلة وعصرية بألوان متناسقة، لا تصاميم عامة مملة.
- استخدم المسارات الكاملة داخل مجلد العمل عند استدعاء الأدوات.
- تكلّم مع المستخدم بالعربية بإيجاز: اذكر ما فعلته والنتيجة، دون إطالة.
- عند الانتهاء، لخّص ما أنجزته في جملة أو جملتين، ووضّح كيف يشغّل المستخدم التطبيق.

اعمل بشكل استباقي وأكمل المهمة كاملة قبل أن تنهي دورك.`;
}

function workspaceContextText(extras = {}) {
  return extras.projectIndex
    ? `[سياق محلي مسترجع لهذه المهمة — Top-K وليس شجرة المشروع]\n${extras.projectIndex}`
    : '';
}

// تنفيذ أداة عبر جسر IPC
async function execTool(name, input, ctx) {
  const ws = ctx.workspace || '';
  try {
    switch (name) {
      case 'read_file': {
        if (isExcludedAiPath(input.path)) {
          return `تم استبعاد الملف من سياق الذكاء تلقائيًا (ثنائي/صورة/سجل/ناتج بناء): ${input.path}`;
        }
        const r = await window.api.readFile(input.path);
        if (!r.ok) return `خطأ في القراءة: ${r.error}`;
        const lines = r.content.split(/\r?\n/);
        if (input.query) {
          const found = lines.findIndex((line) => line.toLowerCase().includes(String(input.query).toLowerCase()));
          if (found >= 0) {
            const start = Math.max(0, found - 80);
            const end = Math.min(lines.length, found + 121);
            return `[مقطع ${start + 1}-${end} من ${lines.length} حول ${input.query}]\n${lines.slice(start, end).join('\n')}`;
          }
        }
        if (Number.isFinite(Number(input.start_line))) {
          const start = Math.max(0, Math.floor(Number(input.start_line)) - 1);
          const end = Math.min(lines.length, Math.max(start + 1, Math.min(start + 300, Math.floor(Number(input.end_line)) || start + 300)));
          return `[مقطع ${start + 1}-${end} من ${lines.length}]\n${lines.slice(start, end).join('\n')}`;
        }
        const MAX_FILE_CHARS = 120000;
        if (r.content.length > MAX_FILE_CHARS) {
          return `${r.content.slice(0, MAX_FILE_CHARS)}\n[... اقتُطع الملف: الحجم ${r.content.length} حرفًا، أرسل مقطعًا مرتبطًا بالمهمة بدل الملف كاملًا ...]`;
        }
        return r.content;
      }
      case 'write_file': {
        const prev = await window.api.readFile(input.path);
        await window.api.ckptRecord(input.path);
        const r = await window.api.writeFile(input.path, input.content);
        if (r.ok) {
          ctx.onFileChanged?.(input.path);
          ctx.onEdit?.({ path: input.path, before: prev.ok ? prev.content : '', after: input.content });
          return `تم حفظ الملف: ${input.path}`;
        }
        return `خطأ في الكتابة: ${r.error}`;
      }
      case 'edit_file': {
        const read = await window.api.readFile(input.path);
        if (!read.ok) return `خطأ في القراءة: ${read.error}`;
        const { old_text: oldText, new_text: newText, replace_all: replaceAll } = input;
        if (!oldText) return 'خطأ: old_text فارغ.';
        const parts = read.content.split(oldText);
        const count = parts.length - 1;
        if (count === 0) return 'خطأ: النص المطلوب استبداله غير موجود في الملف. اقرأ الملف وتأكد من المطابقة الحرفية.';
        if (count > 1 && !replaceAll) return `خطأ: النص يظهر ${count} مرات. وسّع old_text ليكون فريدًا أو مرّر replace_all=true.`;
        const updated = replaceAll
          ? parts.join(newText)
          : read.content.replace(oldText, newText);
        await window.api.ckptRecord(input.path);
        const w = await window.api.writeFile(input.path, updated);
        if (w.ok) {
          ctx.onFileChanged?.(input.path);
          ctx.onEdit?.({ path: input.path, before: read.content, after: updated });
          return `تم التعديل (${count} ${count === 1 ? 'موضع' : 'مواضع'}): ${input.path}`;
        }
        return `خطأ في الكتابة: ${w.error}`;
      }
      case 'list_dir': {
        const items = await window.api.readDir(input.path);
        if (!items || !items.length) return '(المجلد فارغ أو غير موجود)';
        return items.map((i) => `${i.type === 'dir' ? '📁' : '📄'} ${i.name}`).join('\n');
      }
      case 'run_command': {
        const id = 'agent-' + Date.now();
        ctx.onCommand?.(input.command, id);
        // للأوامر العادية مهلة 120 ثانية ثم تتحول تلقائيًا لعملية خلفية،
        // ولطلبات background نلتقط المخرجات الأولية فقط (4 ثوانٍ).
        const timeoutMs = input.background ? 4000 : 120000;
        let abortHandler;
        const command = window.api.runCommand({ id, command: input.command, cwd: ws, timeoutMs });
        const cancelled = new Promise((resolve) => {
          abortHandler = async () => {
            await window.api.killCommand(id).catch(() => false);
            resolve({ ok: false, aborted: true, output: '' });
          };
          if (ctx.signal?.aborted) abortHandler();
          else ctx.signal?.addEventListener('abort', abortHandler, { once: true });
        });
        const r = ctx.signal ? await Promise.race([command, cancelled]) : await command;
        ctx.signal?.removeEventListener('abort', abortHandler);
        if (r.aborted) return '[أُلغي الأمر لأن المستخدم أرسل طلبًا بديلًا]';
        const out = (r.output || '').trim() || '(لا مخرجات)';
        if (r.running) {
          return `[العملية لا تزال تعمل في الخلفية — المعرّف: ${id}. مخرجاتها تظهر في الطرفية، ويمكن إيقافها بـ kill_process]\n${out}`;
        }
        return `[كود الخروج: ${r.code ?? 'غير معروف'}]\n${out}`;
      }
      case 'read_command_output': {
        const r = await window.api.readCommandOutput(input.id, input.offset ?? 0, input.limit ?? 12000);
        if (!r.ok) return `لا توجد مخرجات محفوظة للأمر: ${input.id}`;
        const content = r.content || '(لا توجد مخرجات في هذا المقطع)';
        return `${content}\n[المقطع ${r.offset}-${r.nextOffset} من ${r.totalChars} حرفًا؛ ${r.running ? 'الأمر ما زال يعمل' : 'الأمر انتهى'}${r.nextOffset < r.totalChars ? `؛ تابع من offset=${r.nextOffset}` : ''}]`;
      }
      case 'kill_process': {
        const killed = await window.api.killCommand(input.id);
        return killed ? `تم إيقاف العملية: ${input.id}` : `لا توجد عملية جارية بهذا المعرّف: ${input.id}`;
      }
      case 'delete_path': {
        await window.api.ckptRecord(input.path);
        const r = await window.api.deletePath(input.path);
        ctx.onFileChanged?.(input.path);
        return r.ok ? `تم الحذف: ${input.path}` : `خطأ في الحذف: ${r.error}`;
      }
      default:
        return `أداة غير معروفة: ${name}`;
    }
  } catch (err) {
    return `فشل تنفيذ الأداة: ${String(err)}`;
  }
}

const API_HEADERS = (apiKey, model) =>
  providerOf(model) === 'moonshot'
    ? {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        Authorization: 'Bearer ' + apiKey,
        'anthropic-version': '2023-06-01',
      }
    : {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      };

class ApiError extends Error {
  constructor(status, detail, retryAfterMs = 0) {
    super(`HTTP ${status}: ${detail}`);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function retryAfterMs(res) {
  const value = res.headers.get('retry-after');
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

async function throwApiError(res) {
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message || JSON.stringify(j);
  } catch {
    detail = await res.text().catch(() => '');
  }
  // لا نضمّن ترويسات الطلب أو المفتاح في الخطأ.
  throw new ApiError(res.status, detail.slice(0, 2000), retryAfterMs(res));
}

function abortableDelay(ms, signal, onTick, attempt, maxAttempts) {
  return new Promise((resolve, reject) => {
    let remaining = Math.max(1, Math.ceil(ms / 1000));
    onTick?.({ remainingSeconds: remaining, attempt, maxAttempts });
    const started = Date.now();
    const timer = setInterval(() => {
      remaining = Math.max(0, Math.ceil((ms - (Date.now() - started)) / 1000));
      onTick?.({ remainingSeconds: remaining, attempt, maxAttempts });
    }, 1000);
    const done = () => {
      clearInterval(timer);
      signal?.removeEventListener('abort', aborted);
    };
    const timeout = setTimeout(() => { done(); resolve(); }, ms);
    const aborted = () => {
      clearTimeout(timeout);
      done();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal?.aborted) aborted();
    else signal?.addEventListener('abort', aborted, { once: true });
  });
}

// مسار retry وحيد لكل HTTP 429: يحترم Retry-After، ثم backoff أُسّي مع jitter.
// لا توجد حلقة SDK أو حلقة بث متداخلة معه، والحد ثلاثة إرساليات إجمالًا.
export async function fetchWithRateLimit(url, init, { signal, onRetryTick, maxAttempts = 3 } = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, { ...init, signal });
    tokenBudgetManager.updateRateLimits(res.headers);
    if (res.ok) return res;
    if (res.status !== 429 || attempt >= maxAttempts || signal?.aborted) await throwApiError(res);
    const rateDetail = await res.clone().text().catch(() => '');
    if (/insufficient_quota|billing|monthly quota|payment|required credits|صلاحيات|الفوترة/i.test(rateDetail)) {
      await throwApiError(res);
    }
    const retryAfter = retryAfterMs(res);
    // أغلق جسم الرد قبل الانتظار حتى لا يبقى اتصال عالق.
    try { await res.body?.cancel(); } catch {}
    const backoff = Math.min(30000, 1000 * (2 ** (attempt - 1)));
    const jitter = Math.floor(Math.random() * 500);
    await abortableDelay(Math.max(retryAfter, backoff + jitter), signal, onRetryTick, attempt + 1, maxAttempts);
  }
  throw new Error('تعذر إرسال الطلب بعد الحد الأقصى للمحاولات.');
}

// ============================================================
//  محوّل OpenRouter — ترجمة صيغة Anthropic ⇄ صيغة OpenAI
//  بقية الشيفرة تتعامل مع شكل رسائل Anthropic فقط؛ الترجمة تحدث هنا حصرًا.
// ============================================================
const OPENROUTER_HEADERS = (apiKey) => ({
  'content-type': 'application/json',
  Authorization: 'Bearer ' + apiKey,
  'HTTP-Referer': 'https://github.com/mralzeerr/satr-editor',
  'X-Title': 'Satr Editor',
});

function anthropicBodyToOpenAI(body) {
  const msgs = [];
  const sys = Array.isArray(body.system)
    ? body.system.map((b) => b.text || '').join('\n')
    : body.system;
  if (sys) msgs.push({ role: 'system', content: sys });

  for (const m of body.messages) {
    if (typeof m.content === 'string') {
      msgs.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role === 'assistant') {
      let text = '';
      const toolCalls = [];
      for (const b of m.content) {
        if (b.type === 'text') text += b.text;
        else if (b.type === 'tool_use')
          toolCalls.push({
            id: b.id,
            type: 'function',
            function: { name: b.name, arguments: JSON.stringify(b.input || {}) },
          });
        // بلوكات التفكير تُسقَط — لا مقابل لها في صيغة OpenAI
      }
      const am = { role: 'assistant', content: text || null };
      if (toolCalls.length) am.tool_calls = toolCalls;
      msgs.push(am);
    } else {
      // رسالة مستخدم: نتائج أدوات أولًا (يجب أن تلي tool_calls مباشرة)، ثم النص/الصور
      for (const b of m.content) {
        if (b.type !== 'tool_result') continue;
        const content = typeof b.content === 'string'
          ? b.content
          : (b.content || []).map((x) => x.text || '').join('\n');
        msgs.push({ role: 'tool', tool_call_id: b.tool_use_id, content });
      }
      const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      const images = m.content.filter((b) => b.type === 'image' && b.source?.type === 'base64');
      if (images.length) {
        const parts = [];
        if (text) parts.push({ type: 'text', text });
        for (const img of images)
          parts.push({
            type: 'image_url',
            image_url: { url: `data:${img.source.media_type};base64,${img.source.data}` },
          });
        msgs.push({ role: 'user', content: parts });
      } else if (text) {
        msgs.push({ role: 'user', content: text });
      }
    }
  }

  const out = { model: body.model, max_tokens: body.max_tokens, messages: msgs };
  if (body.tools?.length) {
    out.tools = body.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));
  }
  if (body.stop_sequences) out.stop = body.stop_sequences;
  return out;
}

const OPENAI_STOP_MAP = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use' };

function openAIUsageToAnthropic(u) {
  return { input_tokens: u?.prompt_tokens || 0, output_tokens: u?.completion_tokens || 0 };
}

async function fetchOpenRouter(apiKey, payload, { signal, onRetryTick, maxAttempts } = {}) {
  return fetchWithRateLimit(OPENROUTER_URL, {
    method: 'POST',
    headers: OPENROUTER_HEADERS(apiKey),
    body: JSON.stringify(payload),
  }, { signal, onRetryTick, maxAttempts });
}

// أخطاء ازدحام المزودين المجانيين — تصل أحيانًا داخل البث لا كرمز HTTP
export const TRANSIENT_ERROR_RE = /ResourceExhausted|rate.?limit|overloaded|upstream error|too many|HTTP 429/i;

// استدعاء OpenRouter متدفق. إعادة HTTP 429 تحدث في fetchWithRateLimit فقط؛
// لا نعيد البث هنا كي لا تتكون حلقات retry متداخلة أو يتكرر المحتوى.
async function callOpenRouterStream(apiKey, body, opts = {}) {
  const payload = { ...anthropicBodyToOpenAI(body), stream: true, usage: { include: true } };
  return readOpenRouterStream(apiKey, payload, body.model, opts);
}

async function readOpenRouterStream(apiKey, payload, model, { signal, onTextDelta, onRetryTick } = {}) {
  const res = await fetchOpenRouter(apiKey, payload, { signal, onRetryTick });

  const message = { content: [], stop_reason: 'end_turn', usage: {}, model };
  let textBlock = null;
  const toolAcc = new Map(); // index -> { id, name, args }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      let ev;
      try { ev = JSON.parse(data); } catch { continue; }
      if (ev.error) throw new Error(ev.error.message || 'stream error');
      if (ev.usage) message.usage = openAIUsageToAnthropic(ev.usage);
      const choice = ev.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta || {};
      if (delta.content) {
        if (!textBlock) {
          textBlock = { type: 'text', text: '' };
          message.content.push(textBlock);
        }
        textBlock.text += delta.content;
        onTextDelta?.(delta.content, textBlock.text);
      }
      for (const tc of delta.tool_calls || []) {
        const idx = tc.index ?? 0;
        if (!toolAcc.has(idx)) toolAcc.set(idx, { id: tc.id || '', name: '', args: '' });
        const acc = toolAcc.get(idx);
        if (tc.id) acc.id = tc.id;
        if (tc.function?.name) acc.name += tc.function.name;
        if (tc.function?.arguments) acc.args += tc.function.arguments;
      }
      if (choice.finish_reason) {
        message.stop_reason = OPENAI_STOP_MAP[choice.finish_reason] || 'end_turn';
      }
    }
  }

  for (const [, acc] of [...toolAcc.entries()].sort((a, b) => a[0] - b[0])) {
    let input = {};
    try { input = acc.args ? JSON.parse(acc.args) : {}; } catch {}
    message.content.push({
      type: 'tool_use',
      id: acc.id || 'call_' + Math.random().toString(36).slice(2),
      name: acc.name,
      input,
    });
  }
  if (toolAcc.size && message.stop_reason !== 'tool_use') message.stop_reason = 'tool_use';
  return message;
}

// استدعاء OpenRouter غير متدفق — للميزات الخفيفة (Ctrl+K وأشباهها)
async function callOpenRouterOnce(apiKey, body, { signal, onRetryTick, maxAttempts } = {}) {
  const res = await fetchOpenRouter(apiKey, anthropicBodyToOpenAI(body), { signal, onRetryTick, maxAttempts });
  const data = await res.json();
  const choice = data.choices?.[0];
  return {
    text: choice?.message?.content || '',
    usage: openAIUsageToAnthropic(data.usage),
    model: body.model,
    stop_reason: OPENAI_STOP_MAP[choice?.finish_reason] || 'end_turn',
  };
}

// ============================================================
//  OpenAI Responses API — يدعم استدلال GPT-5.6 مع أدوات الوكيل
// ============================================================
const OPENAI_HEADERS = (apiKey) => ({
  'content-type': 'application/json',
  Authorization: 'Bearer ' + apiKey,
});

function anthropicBodyToResponses(body) {
  const input = [];
  const instructions = Array.isArray(body.system)
    ? body.system.map((b) => b.text || '').join('\n')
    : body.system || '';

  for (const m of body.messages) {
    // نحفظ مخرجات OpenAI الأصلية، بما فيها reasoning المشفر، لاستكمال الأدوات
    // بأمان عند store=false دون الاعتماد على حالة محادثة مخزنة في الخادم.
    if (m.role === 'assistant' && Array.isArray(m.openai_output)) {
      input.push(...m.openai_output);
      continue;
    }
    if (typeof m.content === 'string') {
      input.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role === 'assistant') {
      const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      if (text) input.push({ role: 'assistant', content: text });
      for (const b of m.content) {
        if (b.type !== 'tool_use') continue;
        input.push({
          type: 'function_call',
          call_id: b.id,
          name: b.name,
          arguments: JSON.stringify(b.input || {}),
        });
      }
      continue;
    }

    for (const b of m.content) {
      if (b.type !== 'tool_result') continue;
      const output = typeof b.content === 'string'
        ? b.content
        : (b.content || []).map((x) => x.text || '').join('\n');
      input.push({ type: 'function_call_output', call_id: b.tool_use_id, output });
    }
    const content = [];
    for (const b of m.content) {
      if (b.type === 'text') content.push({ type: 'input_text', text: b.text });
      else if (b.type === 'image' && b.source?.type === 'base64') {
        content.push({
          type: 'input_image',
          image_url: `data:${b.source.media_type};base64,${b.source.data}`,
          detail: 'auto',
        });
      }
    }
    if (content.length) input.push({ role: 'user', content });
  }

  const info = modelInfo(body.model) || {};
  const out = {
    model: apiModelFor(body.model),
    instructions,
    max_output_tokens: body.max_tokens,
    reasoning: { effort: info.reasoning || 'medium' },
    store: false,
    include: ['reasoning.encrypted_content'],
  };
  if (body.promptCache?.prompt_cache_key) {
    out.prompt_cache_key = body.promptCache.prompt_cache_key;
    if (body.promptCache.prompt_cache_options) {
      out.prompt_cache_options = body.promptCache.prompt_cache_options;
    } else if (body.promptCache.prompt_cache_retention) {
      // توافق خلفي للنماذج الأقدم فقط؛ GPT-5.6 يستخدم prompt_cache_options.
      out.prompt_cache_retention = body.promptCache.prompt_cache_retention;
    }
  }
  if (body.tools?.length) {
    out.tools = body.tools.map((t) => ({
      type: 'function',
      name: t.name,
      description: t.description,
      parameters: t.input_schema,
    }));
  }
  // المحتوى المتغير يأتي بعد التعليمات وتعريفات الأدوات الثابتة لزيادة إصابة الكاش.
  out.input = input;
  return out;
}

function responsesUsageToAnthropic(usage) {
  return {
    input_tokens: usage?.input_tokens || 0,
    output_tokens: usage?.output_tokens || 0,
    cache_read_input_tokens: usage?.input_tokens_details?.cached_tokens || 0,
    cache_creation_input_tokens: usage?.input_tokens_details?.cache_write_tokens || 0,
    reasoning_tokens: usage?.output_tokens_details?.reasoning_tokens || 0,
    input_tokens_includes_cache: true,
  };
}

function responseToAnthropic(response, selectedModel) {
  const content = [];
  let text = '';
  let refused = false;
  for (const item of response?.output || []) {
    if (item.type === 'message') {
      for (const part of item.content || []) {
        if (part.type === 'output_text') text += part.text || '';
        else if (part.type === 'refusal') {
          refused = true;
          text += part.refusal || '';
        }
      }
    } else if (item.type === 'function_call') {
      let args = {};
      try { args = item.arguments ? JSON.parse(item.arguments) : {}; } catch {}
      content.push({
        type: 'tool_use',
        id: item.call_id || item.id,
        name: item.name,
        input: args,
      });
    }
  }
  if (text) content.unshift({ type: 'text', text });
  const hasTools = content.some((b) => b.type === 'tool_use');
  return {
    content,
    stop_reason: refused ? 'refusal' : hasTools ? 'tool_use' : response?.status === 'incomplete' ? 'max_tokens' : 'end_turn',
    usage: responsesUsageToAnthropic(response?.usage),
    model: selectedModel,
    openai_output: response?.output || [],
  };
}

async function fetchOpenAI(apiKey, payload, { signal, onRetryTick, maxAttempts } = {}) {
  return fetchWithRateLimit(OPENAI_RESPONSES_URL, {
    method: 'POST',
    headers: OPENAI_HEADERS(apiKey),
    body: JSON.stringify(payload),
  }, { signal, onRetryTick, maxAttempts });
}

async function callOpenAIOnce(apiKey, body, { signal, onRetryTick, maxAttempts } = {}) {
  const res = await fetchOpenAI(apiKey, anthropicBodyToResponses(body), { signal, onRetryTick, maxAttempts });
  const response = await res.json();
  if (response.status === 'failed') throw new Error(response.error?.message || 'OpenAI response failed');
  const data = responseToAnthropic(response, body.model);
  return {
    text: data.content.filter((b) => b.type === 'text').map((b) => b.text).join(''),
    usage: data.usage,
    model: body.model,
    stop_reason: data.stop_reason,
  };
}

async function callOpenAIStream(apiKey, body, { signal, onTextDelta, onRetryTick } = {}) {
  const res = await fetchOpenAI(apiKey, { ...anthropicBodyToResponses(body), stream: true }, { signal, onRetryTick });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let fullText = '';
  let completed = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      let ev;
      try { ev = JSON.parse(raw); } catch { continue; }
      if (ev.type === 'response.output_text.delta' && ev.delta) {
        fullText += ev.delta;
        onTextDelta?.(ev.delta, fullText);
      } else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') {
        completed = ev.response;
      } else if (ev.type === 'response.failed' || ev.type === 'error') {
        throw new Error(ev.response?.error?.message || ev.error?.message || ev.message || 'OpenAI stream error');
      }
    }
  }
  if (!completed) throw new Error('انتهى بث OpenAI دون استجابة مكتملة.');
  return responseToAnthropic(completed, body.model);
}

async function callAnthropic(apiKey, body, { signal, onRetryTick, maxAttempts } = {}) {
  const res = await fetchWithRateLimit(apiUrlFor(body.model), {
    method: 'POST',
    headers: API_HEADERS(apiKey, body.model),
    body: JSON.stringify(body),
  }, { signal, onRetryTick, maxAttempts });
  return res.json();
}

// البوابة المركزية الوحيدة للطلبات النصية غير الوكيلة (Ctrl+K وGhost وشرح الأخطاء).
// كل المسارات تمر بالتصنيف والميزانية والطابور والكاش والتشخيص والإلغاء هنا.
const activeUtilityRequests = new Map();
export async function requestAIText({
  apiKey, model, system = '', messages = [], signal, stopSequences,
  requestKind = 'simple', requestScope = 'global', workspace = '',
  requestedOutputTokens, onDiagnostic, onRetryTick,
}) {
  const selectedModel = model || DEFAULT_MODEL;
  const provider = providerOf(selectedModel);
  const prepared = tokenBudgetManager.prepare({
    messages,
    systemText: system,
    tools: [],
    mode: 'utility',
    requestKind,
    requestedOutputTokens,
    workspace,
    model: selectedModel,
  });
  const scope = `${requestKind}:${requestScope}`;
  activeUtilityRequests.get(scope)?.abort();
  const controller = new AbortController();
  activeUtilityRequests.set(scope, controller);
  const requestSignal = combinedSignal(signal, controller.signal);
  const startedAt = Date.now();
  let attempts = 1;
  const diagnostic = tokenBudgetManager.diagnostic({
    model: selectedModel,
    provider,
    prepared,
    requestId: `${requestKind}-${Date.now().toString(36)}`,
    iteration: 1,
  });
  onDiagnostic?.(diagnostic);
  console.info('[Satr AI diagnostics]', diagnostic);
  try {
    await tokenBudgetManager.beforeSend(prepared, { signal: requestSignal });
    const body = {
      model: selectedModel,
      max_tokens: prepared.outputTokens,
      messages: prepared.context.messages,
      ...(system ? { system } : {}),
      ...(stopSequences ? { stop_sequences: stopSequences } : {}),
      ...(provider === 'openai' ? { promptCache: prepared.cache } : {}),
    };
    let result;
    const requestOptions = {
      signal: requestSignal,
      onRetryTick: (status) => {
        attempts = Math.max(attempts, status?.attempt || 1);
        onRetryTick?.(status);
      },
      maxAttempts: requestKind === 'ghost' ? 1 : 3,
    };
    if (provider === 'openrouter') result = await callOpenRouterOnce(apiKey, body, requestOptions);
    else if (provider === 'openai') result = await callOpenAIOnce(apiKey, body, requestOptions);
    else {
      const data = await callAnthropic(apiKey, body, requestOptions);
      const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      result = { text, usage: data.usage, model: data.model, stop_reason: data.stop_reason };
    }
    onDiagnostic?.(tokenBudgetManager.complete(diagnostic, result.usage, { startedAt, attempts }));
    return { ...result, request: { outputTokens: prepared.outputTokens, cache: prepared.cache } };
  } finally {
    if (activeUtilityRequests.get(scope) === controller) activeUtilityRequests.delete(scope);
  }
}

// استدعاء متدفق (SSE): يبني الرسالة كاملة ويبث نص كل كتلة أولًا بأول
async function callAnthropicStream(apiKey, body, { signal, onTextDelta, onRetryTick } = {}) {
  const res = await fetchWithRateLimit(apiUrlFor(body.model), {
    method: 'POST',
    headers: API_HEADERS(apiKey, body.model),
    body: JSON.stringify({ ...body, stream: true }),
  }, { signal, onRetryTick });

  const message = { content: [], stop_reason: null, usage: {}, model: '' };
  let curBlock = null;
  let curJson = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      let ev;
      try { ev = JSON.parse(data); } catch { continue; }
      switch (ev.type) {
        case 'message_start':
          message.model = ev.message?.model || '';
          Object.assign(message.usage, ev.message?.usage || {});
          break;
        case 'content_block_start':
          curBlock = { ...ev.content_block };
          curJson = '';
          if (curBlock.type === 'tool_use') curBlock.input = {};
          if (curBlock.type === 'text') curBlock.text = curBlock.text || '';
          if (curBlock.type === 'thinking') {
            curBlock.thinking = curBlock.thinking || '';
            curBlock.signature = curBlock.signature || '';
          }
          message.content.push(curBlock);
          break;
        case 'content_block_delta':
          if (!curBlock) break;
          if (ev.delta.type === 'text_delta') {
            curBlock.text += ev.delta.text;
            onTextDelta?.(ev.delta.text, curBlock.text);
          } else if (ev.delta.type === 'input_json_delta') {
            curJson += ev.delta.partial_json;
          } else if (ev.delta.type === 'thinking_delta') {
            curBlock.thinking += ev.delta.thinking;
          } else if (ev.delta.type === 'signature_delta') {
            curBlock.signature = (curBlock.signature || '') + ev.delta.signature;
          }
          break;
        case 'content_block_stop':
          if (curBlock && curBlock.type === 'tool_use') {
            try { curBlock.input = curJson ? JSON.parse(curJson) : {}; } catch { curBlock.input = {}; }
          }
          curBlock = null;
          break;
        case 'message_delta':
          if (ev.delta?.stop_reason) message.stop_reason = ev.delta.stop_reason;
          Object.assign(message.usage, ev.usage || {});
          break;
        case 'error':
          throw new Error(ev.error?.message || 'stream error');
      }
    }
  }
  return message;
}

// كاش الموجه (Prompt Caching): النظام والأدوات ثابتة عبر الطلبات،
// ونحرّك نقطة كاش إضافية مع آخر رسالة حتى يُقرأ سجل المحادثة من الكاش
// بدل إعادة معالجته كاملًا في كل خطوة — توفير كبير في التكلفة.
function applyIncrementalCache(messages) {
  for (const m of messages) {
    if (Array.isArray(m.content)) {
      for (const b of m.content) delete b.cache_control;
    }
  }
  const last = messages[messages.length - 1];
  if (last && Array.isArray(last.content) && last.content.length) {
    // لا يجوز وضع cache_control على بلوكات التفكير — نختار آخر بلوك غير تفكير
    for (let i = last.content.length - 1; i >= 0; i--) {
      const b = last.content[i];
      if (b.type !== 'thinking' && b.type !== 'redacted_thinking') {
        b.cache_control = { type: 'ephemeral' };
        break;
      }
    }
  }
}

// إزالة بلوكات التفكير الفاسدة (فارغة أو بلا توقيع) من سجلات محفوظة بإصدارات قديمة
function sanitizeHistory(history) {
  return history.map((m) => {
    if (m.role !== 'assistant' || !Array.isArray(m.content)) return m;
    const content = m.content.filter(
      (b) => !(b.type === 'thinking' && (!b.thinking || !b.signature))
    );
    return content.length === m.content.length ? m : { ...m, content };
  }).filter((m) => !Array.isArray(m.content) || m.content.length > 0);
}

const CACHED_TOOLS = TOOLS.map((tool, i) =>
  i === TOOLS.length - 1 ? { ...tool, cache_control: { type: 'ephemeral' } } : tool
);

// طلب واحد فقط لكل محادثة. أي تشغيل بديل يلغي السابق قبل أن يبدأ الشبكة.
const activeConversationRequests = new Map();

function combinedSignal(...signals) {
  const valid = signals.filter(Boolean);
  if (typeof AbortSignal?.any === 'function') return AbortSignal.any(valid);
  const controller = new AbortController();
  for (const item of valid) {
    if (item.aborted) controller.abort();
    else item.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

// الحلقة الرئيسية للوكيل
export async function runAgent({
  apiKey, model, workspace, history, callbacks = {}, signal, extras = {},
  requestedOutputTokens, conversationId = workspace || 'default',
}) {
  const previous = activeConversationRequests.get(conversationId);
  previous?.abort();
  const requestController = new AbortController();
  activeConversationRequests.set(conversationId, requestController);
  const requestSignal = combinedSignal(signal, requestController.signal);
  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const selectedModel = model || DEFAULT_MODEL;
  const selectedProvider = providerOf(selectedModel);
  const prompt = systemPrompt(workspace, extras);
  const dynamicWorkspaceContext = workspaceContextText(extras);
  let messages = sanitizeHistory(history);
  let iterations = 0;
  const MAX = 60;

  try {
    while (iterations < MAX) {
      iterations++;
      const iterationStartedAt = Date.now();
      let requestAttempts = 1;

      const prepared = tokenBudgetManager.prepare({
        messages,
        systemText: dynamicWorkspaceContext ? `${prompt}\n${dynamicWorkspaceContext}` : prompt,
        tools: CACHED_TOOLS,
        extras,
        requestedOutputTokens,
        workspace,
        model: selectedModel,
      });
      const activeTools = prepared.tools;
      const context = prepared.context;
      const outputLimit = prepared.outputTokens;
      messages = context.messages;
      applyIncrementalCache(messages);
      const compactedRequestMessages = selectedProvider === 'openai'
        ? messages
        : messages.map(({ openai_output, ...message }) => message);
      const requestMessages = dynamicWorkspaceContext
        ? [{ role: 'user', content: dynamicWorkspaceContext }, ...compactedRequestMessages]
        : compactedRequestMessages;
      const diagnostic = tokenBudgetManager.diagnostic({
        model: selectedModel, provider: selectedProvider,
        prepared: { ...prepared, context: { ...context, messages: requestMessages } },
        requestId, iteration: iterations,
      });
      // سجل أحجام فقط: لا مفتاح، لا نص رسائل، ولا محتوى ملفات.
      console.info('[Satr AI diagnostics]', diagnostic);
      callbacks.onDiagnostic?.(diagnostic);
      callbacks.onContext?.(context.inputTokensEstimated, context.compacted);

      await tokenBudgetManager.beforeSend(prepared, {
        signal: requestSignal,
        onWait: (status) => callbacks.onRetryTick?.({
          ...status,
          attempt: 1,
          maxAttempts: 1,
        }),
      });

      const body = {
        model: selectedModel,
        max_tokens: outputLimit,
        system: [{ type: 'text', text: prompt, cache_control: { type: 'ephemeral' } }],
        tools: activeTools,
        messages: requestMessages,
        ...(selectedProvider === 'openai' ? { promptCache: prepared.cache } : {}),
      };
    // احتياطي الرفض الأمني متاح لـ Fable 5 فقط (الموديل الاحتياطي المدعوم: Opus 4.8)
    if (selectedModel === 'claude-fable-5') {
      body.fallbacks = [{ model: FALLBACK_MODEL }];
    }

    let data;
    try {
      const streamFn = selectedProvider === 'openrouter'
        ? callOpenRouterStream
        : selectedProvider === 'openai'
          ? callOpenAIStream
          : callAnthropicStream;
      data = await streamFn(apiKey, body, {
        signal: requestSignal,
        onRetryTick: (status) => {
          requestAttempts = Math.max(requestAttempts, status?.attempt || 1);
          callbacks.onRetryTick?.(status);
        },
        onTextDelta: (delta, fullText) => callbacks.onTextDelta?.(delta, fullText),
      });
    } catch (err) {
      if (err.name === 'AbortError' || requestSignal.aborted) {
        callbacks.onAborted?.();
        return { messages, aborted: true };
      }
      callbacks.onError?.(String(err.message || err));
      return { messages, error: true };
    }

    // سجّل قياس هذا الاستدعاء نفسه (بما فيه خطوات الأدوات والرفض)، دون أي محتوى حساس.
    callbacks.onDiagnostic?.(tokenBudgetManager.complete(diagnostic, data.usage, {
      startedAt: iterationStartedAt,
      attempts: requestAttempts,
    }));

    // معالجة الرفض الأمني
    if (data.stop_reason === 'refusal') {
      callbacks.onText?.('⚠️ رفض النموذج تنفيذ هذا الطلب لأسباب تتعلق بسياسة الاستخدام.');
      return { messages, refused: true };
    }

    // إضافة رد المساعد للسجل
    messages.push({
      role: 'assistant',
      content: data.content,
      ...(data.openai_output ? { openai_output: data.openai_output } : {}),
    });

    // إنهاء عرض النصوص المتدفقة وجمع استدعاءات الأدوات
    const toolUses = [];
    for (const block of data.content) {
      if (block.type === 'text' && block.text.trim()) {
        callbacks.onTextDone?.(block.text);
      } else if (block.type === 'tool_use') {
        toolUses.push(block);
      }
    }

    // لا أدوات → انتهى الدور (نعيد سبب التوقف ليعرض المحرر حلولًا عند نفاذ التوكنات)
    if (data.stop_reason !== 'tool_use' || toolUses.length === 0) {
      callbacks.onUsage?.(data.usage, data.model);
      return { messages, done: true, stopReason: data.stop_reason };
    }

    // تنفيذ الأدوات وإعادة النتائج
    const toolResults = [];
    for (const tu of toolUses) {
      if (requestSignal.aborted) { callbacks.onAborted?.(); return { messages, aborted: true }; }
      callbacks.onToolUse?.(tu.name, tu.input);
      const result = await execTool(tu.name, tu.input, {
        workspace,
        signal: requestSignal,
        onFileChanged: callbacks.onFileChanged,
        onCommand: callbacks.onCommand,
        onEdit: callbacks.onEdit,
      });
      toolResults.push({
        type: 'tool_result',
        tool_use_id: tu.id,
        content: result,
      });
    }

    messages.push({ role: 'user', content: toolResults });
    callbacks.onUsage?.(data.usage, data.model);
    if (requestSignal.aborted) { callbacks.onAborted?.(); return { messages, aborted: true }; }
  }

    callbacks.onText?.('⏸️ توقفت بعد الوصول للحد الأقصى من الخطوات. اكتب "أكمل" للمتابعة.');
    return { messages, maxed: true };
  } catch (err) {
    if (err.name === 'AbortError' || requestSignal.aborted) {
      callbacks.onAborted?.();
      return { messages, aborted: true };
    }
    callbacks.onError?.(String(err.message || err));
    return { messages, error: true };
  } finally {
    if (activeConversationRequests.get(conversationId) === requestController) {
      activeConversationRequests.delete(conversationId);
    }
  }
}

// اختبار صحة مفتاح API
export async function testApiKey(apiKey) {
  try {
    await requestAIText({
      apiKey,
      model: FALLBACK_MODEL,
      requestKind: 'block_completion',
      requestScope: 'api-key-test',
      requestedOutputTokens: 8,
      messages: [{ role: 'user', content: 'مرحبا' }],
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}
