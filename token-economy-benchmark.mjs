import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ContextOrchestrator } from './context-orchestrator.js';
import { buildGhostPayload, buildInlineEditPayload } from './ai-request-builders.js';
import { TOOLS } from './agent.js';
import * as current from './context-budget.js';

const baselineSource = execFileSync('git', ['show', 'c611a40:context-budget.js'], { encoding: 'utf8' });
const baseline = await import(`data:text/javascript;base64,${Buffer.from(baselineSource).toString('base64')}`);
const orchestrator = new ContextOrchestrator();
const system = 'تعليمات سطر الثابتة\n' + 'قاعدة ثابتة\n'.repeat(250);

function row(name, beforeInput, afterInput, beforeOutput, afterOutput, beforeRequests = 1, afterRequests = 1) {
  const beforeReserved = beforeInput + beforeOutput;
  const afterReserved = afterInput + afterOutput;
  return {
    scenario: name,
    before_input: beforeInput,
    after_input: afterInput,
    before_output_limit: beforeOutput,
    after_output_limit: afterOutput,
    before_requests: beforeRequests,
    after_requests: afterRequests,
    input_reduction_pct: +((1 - afterInput / beforeInput) * 100).toFixed(1),
    reserved_capacity_reduction_pct: +((1 - afterReserved / beforeReserved) * 100).toFixed(1),
    actual_cost_usd: null,
    cached_tokens: 0,
    cache_write_tokens: 0,
    reasoning_tokens: 0,
  };
}

const rows = [];
{
  const messages = [{ role: 'user', content: 'ما سبب الخطأ؟' }];
  const oldTools = baseline.selectToolsForRequest(messages, TOOLS);
  const old = baseline.buildContextBudget({ messages, systemText: system, tools: oldTools });
  const next = orchestrator.prepare({ messages, systemText: system, tools: TOOLS, model: 'gpt-5.6-sol-medium' });
  rows.push(row('simple_question', old.inputTokensEstimated, next.context.inputTokensEstimated, 16_000, next.outputTokens));
}
{
  const file = '[محتوى الملف @src/app.js]:\n```\n' + 'const value = 1;\n'.repeat(1200) + '\n```';
  const messages = [{ role: 'user', content: `عدّل @src/app.js\n${file}` }];
  const oldIndex = Array.from({ length: 300 }, (_, i) => `src/file-${i}.js`).join('\n');
  const topIndex = Array.from({ length: 12 }, (_, i) => `src/relevant-${i}.js | javascript | 1200B | hash${i}`).join('\n');
  const oldTools = baseline.selectToolsForRequest(messages, TOOLS);
  const old = baseline.buildContextBudget({ messages, systemText: `${system}\n${oldIndex}`, tools: oldTools });
  const next = orchestrator.prepare({ messages, systemText: `${system}\n${topIndex}`, tools: TOOLS, model: 'gpt-5.6-sol-medium' });
  rows.push(row('single_file_edit', old.inputTokensEstimated, next.context.inputTokensEstimated, 16_000, next.outputTokens));
}
{
  const selected = 'const total = items.reduce((sum, item) => sum + item.price, 0);';
  const fullText = `${'// header\n'.repeat(2200)}${selected}${'// footer\n'.repeat(2200)}`;
  const start = fullText.indexOf(selected);
  const oldContent = `محتوى الملف كاملًا:\n${fullText.slice(0, 30000)}\nالجزء المطلوب:\n${selected}\nالتعليمات: حسّن الوضوح`;
  const built = buildInlineEditPayload({ filePath: 'src/cart.js', language: 'javascript', fullText, selectionStart: start, selectionEnd: start + selected.length, instruction: 'حسّن الوضوح' });
  const oldInput = baseline.estimateRequestTokens({ messages: [{ role: 'user', content: oldContent }], systemText: system });
  const next = orchestrator.prepare({ messages: [{ role: 'user', content: built.content }], systemText: system, requestKind: 'inline_edit', mode: 'utility', model: 'gpt-5.6-sol-medium' });
  rows.push(row('ctrl_k_selection', oldInput, next.context.inputTokensEstimated, 8_000, next.outputTokens));
}
{
  let beforeInput = 0;
  const contexts = ['a', 'ab', 'abc', 'abcd', 'abcde'].map((tail) => buildGhostPayload({ language: 'javascript', before: `const value = ${tail}`, after: ';' }));
  for (const item of contexts) beforeInput += baseline.estimateRequestTokens({ messages: [{ role: 'user', content: item.content }], systemText: system });
  const last = orchestrator.prepare({ messages: [{ role: 'user', content: contexts.at(-1).content }], systemText: system, requestKind: 'ghost', mode: 'utility', model: 'gpt-5.6-sol-medium' });
  rows.push(row('ghost_continuous_typing', beforeInput, last.context.inputTokensEstimated, 160 * 5, last.outputTokens, 5, 1));
}
{
  const messages = Array.from({ length: 70 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i === 0 ? 'قرار: لا تغيّر قاعدة البيانات. ' : ''}${'تفاصيل '.repeat(1500)}` }));
  messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'terminal', content: `ERROR\n${'stack line\n'.repeat(40000)}` }] });
  messages.push({ role: 'user', content: 'أصلح الخطأ وأكمل الاختبارات' });
  const oldTools = baseline.selectToolsForRequest(messages, TOOLS);
  const old = baseline.buildContextBudget({ messages, systemText: system, tools: oldTools });
  const next = orchestrator.prepare({ messages, systemText: system, tools: TOOLS, model: 'gpt-5.6-sol-medium' });
  rows.push(row('long_chat_terminal', old.inputTokensEstimated, next.context.inputTokensEstimated, 16_000, next.outputTokens));
}

console.table(rows);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
console.log('Median input-token reduction:', `${median(rows.map((item) => item.input_reduction_pct)).toFixed(1)}%`);
console.log('Median reserved-capacity/TPM reduction:', `${median(rows.map((item) => item.reserved_capacity_reduction_pct)).toFixed(1)}%`);
console.log('Actual financial savings: unavailable in this synthetic benchmark; calculate from API usage only.');
console.log(JSON.stringify(rows, null, 2));
