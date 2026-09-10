import assert from 'node:assert/strict';
import {
  buildContextBudget,
  clampMaxOutputTokens,
  CONTEXT_HARD_LIMIT_TOKENS,
  CONTEXT_TARGET_TOKENS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  isExcludedAiPath,
  safeDiagnostic,
} from './context-budget.js';
import { fetchWithRateLimit, runAgent } from './agent.js';
import { ContextOrchestrator } from './context-orchestrator.js';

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
  const usage = orchestrator.complete({ event: 'ai_request_budget' }, {
    input_tokens: 100, cached_input_tokens: 25, output_tokens: 10, reasoning_tokens: 3,
  }, { startedAt: Date.now() - 5 });
  assert.equal(usage.actual_input_tokens, 100);
  assert.equal(usage.cached_input_tokens, 25);
  assert.equal(usage.cache_hit_rate, 0.2);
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
    assert.equal(bodies[1].max_output_tokens, 16000);
  } finally { globalThis.fetch = originalFetch; }
});

for (const item of tests) {
  console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `\n  ${item.error.stack}`}`);
}
const failed = tests.filter((item) => !item.ok);
console.log(`\n${tests.length - failed.length}/${tests.length} tests passed`);
if (failed.length) process.exitCode = 1;
