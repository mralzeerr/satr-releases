const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

function stableHash(value) {
  let hash = 2166136261;
  for (const char of String(value || '')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

async function main() {
  app.setName('satr');
  await app.whenReady();
  const configPath = path.join(app.getPath('userData'), 'config.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (!config.openaiKeyEnc || !safeStorage.isEncryptionAvailable()) {
    throw new Error('لا يوجد مفتاح OpenAI مشفر متاح للاختبار.');
  }
  const apiKey = safeStorage.decryptString(Buffer.from(config.openaiKeyEnc, 'base64'));
  const stableSystem = `أنت مدقق اقتصادي. أجب بكلمة OK فقط.\n${'تعليمة ثابتة للاختبار. '.repeat(500)}`;
  // مفتاح جديد لكل تشغيل يثبت دورة الكتابة ثم القراءة، مع بقائه ثابتًا بين الطلبين.
  const runId = `${Date.now()}-${process.pid}`;
  const promptCacheKey = `satr:${stableHash('local')}:${stableHash(`token-economy-check-${runId}`)}:${stableHash('gpt-5.6-sol-medium')}:${stableHash('simple')}:v2`;
  const results = [];
  for (const suffix of ['A', 'B']) {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-5.6-sol', instructions: stableSystem, max_output_tokens: 16,
        reasoning: { effort: 'medium' }, store: false,
        prompt_cache_key: promptCacheKey,
        prompt_cache_options: { mode: 'implicit', ttl: '30m' },
        input: [{ role: 'user', content: `تحقق ${suffix}` }],
      }),
    });
    const result = await response.json();
    if (!response.ok || result.status === 'failed') throw new Error(result.error?.message || `HTTP ${response.status}`);
    const usage = result.usage || {};
    results.push({
      input_tokens: usage.input_tokens || 0,
      cached_tokens: usage.input_tokens_details?.cached_tokens || 0,
      cache_write_tokens: usage.input_tokens_details?.cache_write_tokens || 0,
      output_tokens: usage.output_tokens || 0,
      reasoning_tokens: usage.output_tokens_details?.reasoning_tokens || 0,
      output_limit: 16,
      cache_key_present: true,
    });
  }
  console.log(JSON.stringify({ requests: results, total_tokens: results.reduce((sum, item) => sum + item.input_tokens + item.output_tokens, 0) }, null, 2));
}

main().then(() => app.quit()).catch((error) => {
  console.error(String(error?.message || error).slice(0, 500));
  app.exit(1);
});
