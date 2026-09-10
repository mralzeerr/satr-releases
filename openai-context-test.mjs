import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  buildContextBudget,
  clampMaxOutputTokens,
  CONTEXT_HARD_LIMIT_TOKENS,
  CONTEXT_TARGET_TOKENS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  isExcludedAiPath,
  safeDiagnostic,
} from './context-budget.js';
import { fetchWithRateLimit, requestAIText, runAgent } from './agent.js';
import { ContextOrchestrator } from './context-orchestrator.js';
import { buildInlineEditPayload, LatestRequestController } from './ai-request-builders.js';
import { calculateUsageCost, normalizeUsage } from './usage-accounting.js';
const require = createRequire(import.meta.url);
const { LocalProjectIndex } = require('./project-index.cjs');

const tests = [];
async function test(name, fn) {
  try { await fn(); tests.push({ name, ok: true }); }
  catch (error) { tests.push({ name, ok: false, error }); }
}

await test('محادثة طويلة تُلخّص وتحفظ القرارات والمهام', () => {
  const history = Array.from({ length: 80 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: i === 0
      ? 'قرار مهم: استخدم PostgreSQL. المهمة المفتوحة: إضافة النسخ الاحتياطي.'
      : `رسالة ${i} ${'تفاصيل '.repeat(3000)}`,
  }));
  const result = buildContextBudget({ messages: history, systemText: 'system', tools: [] });
  assert.ok(result.messages.length <= 21); // ملخص + آخر 20 كحد أعلى
  assert.ok(result.inputTokensEstimated <= CONTEXT_HARD_LIMIT_TOKENS);
  assert.match(JSON.stringify(result.messages), /PostgreSQL|النسخ الاحتياطي/);
  assert.ok(result.summarizedMessages >= 60);
  const continued = buildContextBudget({
    messages: [...result.messages, { role: 'assistant', content: 'سأتابع.' }, { role: 'user', content: 'أكمل المهمة.' }],
    systemText: 'system',
  });
  assert.match(JSON.stringify(continued.messages), /PostgreSQL|النسخ الاحتياطي/);
});

await test('مشروع كبير: منع مجلدات البناء والثنائيات والصور والسجلات', () => {
  for (const path of [
    '.git/objects/a', 'node_modules/x.js', 'build/app.js', 'dist/a.css', '.dart_tool/a',
    'coverage/a.json', 'Pods/X/a.m', 'photo.png', 'archive.zip', 'server.log',
  ]) assert.equal(isExcludedAiPath(path), true, path);
  assert.equal(isExcludedAiPath('src/editor.js'), false);
  const hugeIndex = Array.from({ length: 10000 }, (_, i) => `src/file-${i}.js`).join('\n');
  const result = buildContextBudget({ messages: [{ role: 'user', content: 'أصلح src/editor.js' }], systemText: hugeIndex });
  assert.ok(result.inputTokensEstimated < CONTEXT_HARD_LIMIT_TOKENS);
});

await test('سجل طرفية ضخم يُقتطع ولا يتجاوز الحد الصلب', () => {
  const history = [{
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: 'call-1', content: `ERROR\n${'stack line\n'.repeat(300000)}` }],
  }, { role: 'user', content: 'أصلح الخطأ مع الإبقاء على القرار: لا تغيّر قاعدة البيانات.' }];
  const result = buildContextBudget({ messages: history, systemText: 'system' });
  assert.ok(result.inputTokensEstimated < CONTEXT_TARGET_TOKENS);
  assert.ok(JSON.stringify(result.messages).length < 100000);
});

await test('max_output_tokens افتراضي 16000 وبحد أقصى 32000', () => {
  assert.equal(DEFAULT_MAX_OUTPUT_TOKENS, 16000);
  assert.equal(clampMaxOutputTokens(9_999_999), 32000);
  assert.equal(clampMaxOutputTokens(), 16000);
  const context = buildContextBudget({ messages: [{ role: 'user', content: 'x' }] });
  const diagnostic = safeDiagnostic({ model: 'gpt', provider: 'openai', context, maxOutputTokens: 9_999_999, requestId: 'safe' });
  assert.equal(diagnostic.max_output_tokens, 32000);
  assert.equal(diagnostic.total_estimated_tokens, diagnostic.input_tokens_estimated + 32000);
  assert.equal('apiKey' in diagnostic, false);
});

await test('ContextOrchestrator filters built-in tools and reports safe usage metrics', () => {
  const orchestrator = new ContextOrchestrator();
  const prepared = orchestrator.prepare({
    messages: [{ role: 'user', content: 'read package.json then edit it' }],
    tools: [
      { name: 'read_file', description: 'read', input_schema: { type: 'object' } },
      { name: 'edit_file', description: 'edit', input_schema: { type: 'object' } },
      { name: 'web_search', description: 'web', input_schema: { type: 'object' } },
    ],
  });
  assert.deepEqual(prepared.tools.map((tool) => tool.name), ['read_file', 'edit_file']);
  assert.equal(new ContextOrchestrator().prepare({ messages: [{ role: 'user', content: 'سؤال بسيط' }] }).outputTokens, 2000);
  assert.equal(new ContextOrchestrator().prepare({ messages: [{ role: 'user', content: 'x' }], mode: 'utility', requestKind: 'explain_error' }).outputTokens, 2000);
  assert.equal(new ContextOrchestrator().prepare({ messages: [{ role: 'user', content: 'x' }], mode: 'utility', requestKind: 'inline_edit' }).outputTokens, 4000);
  assert.equal(new ContextOrchestrator().prepare({ messages: [{ role: 'user', content: 'x' }], mode: 'utility', requestKind: 'ghost' }).outputTokens, 128);
  const usage = orchestrator.complete({ event: 'ai_request_budget' }, {
    input_tokens: 100, cached_input_tokens: 25, output_tokens: 10, reasoning_tokens: 3,
    input_tokens_includes_cache: true,
  }, { startedAt: Date.now() - 5 });
  assert.equal(usage.actual_input_tokens, 100);
  assert.equal(usage.cached_input_tokens, 25);
  assert.equal(usage.cache_hit_rate, 0.25);
  assert.equal(usage.total_tokens, 110);
  assert.ok(usage.response_time_ms >= 0);
  assert.equal(JSON.stringify(usage).includes('package.json'), false);
});
await test('429 يحترم Retry-After ويعرض عدادًا ثم يعيد تلقائيًا', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const ticks = [];
  globalThis.fetch = async () => {
    calls++;
    return calls === 1
      ? new Response('{}', { status: 429, headers: { 'Retry-After': '0.05' } })
      : new Response('{}', { status: 200 });
  };
  try {
    const response = await fetchWithRateLimit('https://example.test', {}, {
      onRetryTick: (tick) => ticks.push(tick),
      maxAttempts: 3,
    });
    assert.equal(response.status, 200);
    assert.equal(calls, 2);
    assert.ok(ticks.some((tick) => tick.remainingSeconds > 0));
  } finally { globalThis.fetch = originalFetch; }
});

await test('ضغط الإرسال المتوازي يلغي الطلب السابق في المحادثة نفسها', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const bodies = [];
  globalThis.fetch = (_url, init) => {
    calls++;
    bodies.push(JSON.parse(init.body));
    if (calls === 1) {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    }
    const completed = {
      type: 'response.completed',
      response: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'تم' }] }], usage: {} },
    };
    return Promise.resolve(new Response(`data: ${JSON.stringify(completed)}\n\ndata: [DONE]\n\n`, {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    }));
  };
  try {
    const common = {
      apiKey: 'not-logged', model: 'gpt-5.6-sol-medium', workspace: 'C:/safe',
      history: [{ role: 'user', content: 'نفّذ' }], conversationId: 'same-chat', callbacks: {},
    };
    const first = runAgent(common);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = runAgent({ ...common, history: [{ role: 'user', content: 'طلب بديل' }] });
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.aborted, true);
    assert.equal(b.done, true);
    assert.equal(calls, 2);
    assert.equal(bodies[1].max_output_tokens, 2000);
    assert.match(bodies[1].prompt_cache_key, /^satr:/);
    assert.deepEqual(bodies[1].prompt_cache_options, { mode: 'implicit', ttl: '30m' });
    assert.equal(bodies[1].prompt_cache_retention, undefined);
  } finally { globalThis.fetch = originalFetch; }
});

await test('أحدث طلب مستخدم يبقى مطابقًا ولا يُقص سرًا', () => {
  const current = `نفّذ كل التعليمات التالية دون حذف:\n${'سطر مهم '.repeat(9000)}`;
  const result = buildContextBudget({
    messages: [{ role: 'user', content: 'قديم '.repeat(20000) }, { role: 'assistant', content: 'حسنًا' }, { role: 'user', content: current }],
    systemText: 'system',
  });
  assert.equal(result.messages.at(-1).content, current);
});

await test('Ctrl+K لا يكرر التحديد ويستخدم سياقًا محيطًا محدودًا', () => {
  const selected = 'const UNIQUE_SELECTED = calculateTotal(items);';
  const fullText = `${'// before\n'.repeat(1000)}${selected}${'// after\n'.repeat(1000)}`;
  const start = fullText.indexOf(selected);
  const payload = buildInlineEditPayload({
    filePath: 'src/app.js', language: 'javascript', fullText,
    selectionStart: start, selectionEnd: start + selected.length, instruction: 'حسّن الاسم',
  });
  assert.equal(payload.content.split(selected).length - 1, 1);
  assert.ok(payload.content.length < fullText.length);
  assert.match(payload.rangeId, /^\d+:\d+:/);
});

await test('محاسبة OpenAI لا تجمع Cached أو Reasoning مرتين', () => {
  const raw = {
    input_tokens: 1000, cache_read_input_tokens: 400, cache_creation_input_tokens: 100,
    output_tokens: 200, reasoning_tokens: 150, input_tokens_includes_cache: true,
  };
  const usage = normalizeUsage(raw);
  assert.equal(usage.total, 1200);
  assert.equal(usage.input, 1000);
  assert.equal(usage.reasoning, 150);
  const priced = calculateUsageCost(raw, 'gpt-5.6-sol-medium');
  assert.equal(priced.cost, (500 * 4 + 100 * 5 + 400 * 0.4 + 200 * 20) / 1e6);
  assert.equal(priced.savings, (1000 * 4 + 200 * 20) / 1e6 - priced.cost);
  const cacheWriteOnly = calculateUsageCost({
    input_tokens: 1000, cache_creation_input_tokens: 1000,
    input_tokens_includes_cache: true,
  }, 'gpt-5.6-sol-medium');
  assert.ok(cacheWriteOnly.savings < 0);
});

await test('Ghost Text يلغي طلب الشبكة القديم ويستخدم 128 توكن وكاشًا معزولًا', async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  let calls = 0;
  globalThis.fetch = (_url, init) => {
    calls++;
    bodies.push(JSON.parse(init.body));
    if (calls === 1) return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    return Promise.resolve(new Response(JSON.stringify({
      status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'x' }] }],
      usage: { input_tokens: 20, input_tokens_details: { cached_tokens: 5 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 } },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  };
  try {
    const common = {
      apiKey: 'not-logged', model: 'gpt-5.6-sol-medium', requestKind: 'ghost',
      requestScope: 'file:///app.js', workspace: 'C:/safe', messages: [{ role: 'user', content: 'x<CURSOR>' }],
    };
    const first = requestAIText(common);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = requestAIText({ ...common, messages: [{ role: 'user', content: 'xy<CURSOR>' }] });
    const settled = await Promise.allSettled([first, second]);
    assert.equal(settled[0].reason?.name, 'AbortError');
    assert.equal(settled[1].status, 'fulfilled');
    assert.equal(bodies[1].max_output_tokens, 128);
    assert.match(bodies[1].prompt_cache_key, /^satr:/);
    assert.deepEqual(bodies[1].prompt_cache_options, { mode: 'implicit', ttl: '30m' });
  } finally { globalThis.fetch = originalFetch; }
});

await test('LatestRequestController يتجاهل الاستجابة القديمة ويخزن الاقتراح المتطابق محليًا', () => {
  const controller = new LatestRequestController({ cacheTtlMs: 1000 });
  const first = controller.begin();
  const second = controller.begin();
  assert.equal(first.signal.aborted, true);
  assert.equal(controller.isCurrent(first.sequence), false);
  assert.equal(controller.isCurrent(second.sequence), true);
  controller.setCached('same', 'completion', 100);
  assert.equal(controller.getCached('same', 500), 'completion');
  assert.equal(controller.getCached('same', 1200), null);
});

await test('الفهرس المحلي يحترم gitignore ويحدث ملفًا واحدًا ويسترجع الرمز', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'satr-index-'));
  try {
    fs.mkdirSync(path.join(root, 'src'));
    fs.mkdirSync(path.join(root, 'ignored'));
    fs.writeFileSync(path.join(root, '.gitignore'), 'ignored/\n*.log\n');
    fs.writeFileSync(path.join(root, 'src', 'api.js'), 'export function loadCustomer() {}\n');
    fs.writeFileSync(path.join(root, 'src', 'view.js'), "import { loadCustomer } from './api.js';\n");
    fs.writeFileSync(path.join(root, 'ignored', 'secret.js'), 'function hidden() {}');
    fs.writeFileSync(path.join(root, 'debug.log'), 'large log');
    const index = new LocalProjectIndex(root);
    const first = index.update();
    assert.equal(first.indexed, 3); // .gitignore + ملفان نصيان
    assert.equal(index.entries.has('ignored/secret.js'), false);
    assert.equal(index.entries.has('debug.log'), false);
    const second = index.update();
    assert.equal(second.indexed, 0);
    fs.writeFileSync(path.join(root, 'src', 'api.js'), 'export function loadCustomer() {}\nexport class CustomerCache {}\n');
    const third = index.update();
    assert.equal(third.indexed, 1);
    assert.equal(index.search('CustomerCache', { topK: 1 })[0].path, 'src/api.js');
    assert.equal(index.context('CustomerCache').includes('300 paths'), false);
  } finally {
    const safeRoot = path.resolve(root);
    if (safeRoot.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(safeRoot).startsWith('satr-index-')) {
      fs.rmSync(safeRoot, { recursive: true, force: true });
    }
  }
});

await test('كل مسارات النص والكود العامة تمر عبر prepare ولا يوجد callOnce متجاوز', () => {
  const agentSource = fs.readFileSync(new URL('./agent.js', import.meta.url), 'utf8');
  const rendererSource = fs.readFileSync(new URL('./renderer.js', import.meta.url), 'utf8');
  assert.equal(/export\s+async\s+function\s+callOnce/.test(agentSource), false);
  assert.equal(/\bcallOnce\s*\(/.test(rendererSource), false);
  assert.ok((agentSource.match(/tokenBudgetManager\.prepare\s*\(/g) || []).length >= 2);
  assert.ok((rendererSource.match(/requestAIText\s*\(/g) || []).length >= 3);
});

await test('لا يمكن تكوين طلب قريب من 844 ألف توكن عبر الواجهة', () => {
  assert.throws(() => buildContextBudget({
    messages: [{ role: 'user', content: 'x'.repeat(2_600_000) }],
    systemText: 'system',
  }), (error) => error?.code === 'SATR_CONTEXT_TOO_LARGE' && error.currentUser?.originalChars === 2_600_000);
});

await test('429 الخاص بالفوترة لا يعاد تلقائيًا', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ error: { code: 'insufficient_quota', message: 'billing quota exhausted' } }), { status: 429 });
  };
  try {
    await assert.rejects(fetchWithRateLimit('https://example.test', {}, { maxAttempts: 3 }), /HTTP 429/);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});

await test('لوحة الاستهلاك عربية RTL وتعرض التفاصيل دون جمع مضاعف', () => {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const renderer = fs.readFileSync(new URL('./renderer.js', import.meta.url), 'utf8');
  assert.match(html, /<html[^>]+dir="rtl"/);
  for (const id of ['st-cache-read', 'st-cache-write', 'st-reasoning', 'st-cache-rate', 'st-savings', 'st-reserved-capacity', 'st-actual-request-total', 'st-session-cost', 'st-day-cost', 'st-top-sources', 'st-attempts', 'st-waste', 'st-retry-state']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(renderer, /return u\.input \+ u\.output/);
});

for (const item of tests) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `\n  ${item.error.stack}`}`);
}
const failed = tests.filter((item) => !item.ok);
console.log(`\n${tests.length - failed.length}/${tests.length} tests passed`);
if (failed.length) process.exitCode = 1;
