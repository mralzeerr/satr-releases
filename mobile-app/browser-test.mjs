import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";

const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = mkdtempSync(join(tmpdir(), "satr-mobile-cdp-"));
const browser = spawn(edge, ["--headless=new", "--disable-gpu", "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let speechRequests = 0;
function silentWav() {
  const samples = 1600; const dataSize = samples * 2; const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + dataSize, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(dataSize, 40); return wav;
}
const mock = createServer((request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "http://127.0.0.1:4173");
  response.setHeader("Access-Control-Allow-Headers", "authorization,content-type");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (request.method === "OPTIONS") { response.writeHead(204); return response.end(); }
  response.setHeader("Content-Type", "application/json");
  if (request.url === "/api/mobile/session") return response.end(JSON.stringify({ ok: true, workspace: "test-workspace", permissions: ["chat", "tts"] }));
  if (request.url === "/api/mobile/chat") return response.end(JSON.stringify({ message: "Secure mock response", educational: true, segments: ["Secure mock response"], usage: { total_tokens: 42, percent: 1 } }));
  if (request.url === "/api/mobile/tts") { speechRequests += 1; response.setHeader("Content-Type", "audio/wav"); return response.end(silentWav()); }
  response.writeHead(404); response.end(JSON.stringify({ error: "not found" }));
});
await new Promise((resolve) => mock.listen(4175, "127.0.0.1", resolve));

async function waitForJson(url) {
  for (let index = 0; index < 50; index += 1) {
    try { const response = await fetch(url); if (response.ok) return response.json(); } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("CDP did not start");
}

function protocol(socketUrl) {
  const socket = new WebSocket(socketUrl); let nextId = 1; const pending = new Map();
  socket.onmessage = ({ data }) => { const message = JSON.parse(data); if (!message.id) return; const callback = pending.get(message.id); pending.delete(message.id); if (message.error) callback.reject(new Error(message.error.message)); else callback.resolve(message.result); };
  const ready = new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  return { ready, send(method, params = {}) { const id = nextId++; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); }); }, close() { socket.close(); } };
}

try {
  await waitForJson("http://127.0.0.1:9333/json/version");
  const pages = await waitForJson("http://127.0.0.1:9333/json/list");
  const page = pages.find((item) => item.type === "page");
  const cdp = protocol(page.webSocketDebuggerUrl); await cdp.ready;
  await cdp.send("Runtime.enable"); await cdp.send("Page.enable");
  const results = [];
  for (const route of ["files", "editor", "codex", "terminal", "search"]) {
    const width = route === "editor" ? 320 : 390;
    const height = route === "editor" ? 800 : 844;
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:4173/mobile-app/?cdp=2#${route}` });
    await new Promise((resolve) => setTimeout(resolve, route === "editor" ? 7000 : 1800));
    const evaluation = await cdp.send("Runtime.evaluate", { returnByValue: true, expression: `({
      route: '${route}', innerWidth, scrollWidth: document.documentElement.scrollWidth,
      active: document.querySelector('.screen.active')?.dataset.screen,
      monaco: Boolean(document.querySelector('.monaco-editor .view-lines')),
      files: document.querySelectorAll('#file-list .file-row').length,
      tabs: document.querySelectorAll('#editor-tabs button').length,
      errorToast: document.querySelector('#toast.show')?.textContent || null,
      controlled: Boolean(navigator.serviceWorker?.controller)
    })` });
    results.push(evaluation.result.value);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(new URL(`./preview-${route}.png`, import.meta.url), Buffer.from(screenshot.data, "base64"));
  }
  await cdp.send("Runtime.evaluate", { expression: `location.hash='editor'; monaco.editor.getEditors()[0].setValue('// restored-draft-test\\nconst works = true;')` });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await cdp.send("Page.reload", { ignoreCache: true });
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const behavior = await cdp.send("Runtime.evaluate", { returnByValue: true, expression: `(async()=>{
    document.querySelector('#more-button').click();
    const menuCount=document.querySelectorAll('.menu-section').length;
    const enabledCommands=document.querySelectorAll('.menu-items [data-command]:not(:disabled)').length;
    document.dispatchEvent(new CustomEvent('satr-command',{detail:'toggleLanguage'}));
    const english=document.documentElement.lang==='en'&&document.documentElement.dir==='ltr';
    document.dispatchEvent(new CustomEvent('satr-command',{detail:'toggleLanguage'}));
    location.hash='search'; const search=document.querySelector('#project-search'); search.value='restored-draft-test'; search.dispatchEvent(new Event('input',{bubbles:true}));
    location.hash='codex'; window.confirm=()=>false;
    document.querySelector('#server-url').value='http://127.0.0.1:4175'; document.querySelector('#session-token').value='temporary-test-token'; document.querySelector('#connection-form').requestSubmit();
    await new Promise(r=>setTimeout(r,700)); document.querySelector('#chat-input').value='test'; document.querySelector('#send-message').click(); await new Promise(r=>setTimeout(r,700));
    return {route:'behavior',draftRestored:monaco.editor.getEditors()[0].getValue().includes('restored-draft-test'),menuCount,enabledCommands,english,searchResults:document.querySelectorAll('#search-results button').length,secureSession:document.querySelector('.connection-state').textContent.includes('متصل'),chatReply:document.querySelector('#message-stream').textContent.includes('Secure mock response'),tokens:document.querySelector('#token-count').textContent,voicePosition:document.querySelector('#voice-controls span').textContent.trim()};
  })()` , awaitPromise: true });
  results.push(behavior.result.value);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp.send("Page.navigate", { url: "http://127.0.0.1:4173/mobile-app/#editor" });
  await new Promise((resolve) => setTimeout(resolve, 4500));
  const offline = await cdp.send("Runtime.evaluate", { returnByValue: true, expression: `({ route: 'offline', active: document.querySelector('.screen.active')?.dataset.screen, monaco: Boolean(document.querySelector('.monaco-editor .view-lines')), files: document.querySelectorAll('#file-list .file-row').length, controlled: Boolean(navigator.serviceWorker?.controller) })` });
  results.push(offline.result.value);
  results.push({ route: "mock", speechRequests });
  console.log(JSON.stringify(results));
  cdp.close();
} finally {
  browser.kill();
  mock.close();
  setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} }, 500);
}
