import { loadWorkspace, saveWorkspace } from "./storage.js";
import { languageFromPath, readDirectory, readFileHandles, readInputFiles, writeFile } from "./file-system.js";
import { SecureWorkspaceClient } from "./remote.js";
import { LearningVoice, splitEducationalText } from "./voice.js";

const $ = (id) => document.getElementById(id);
const client = new SecureWorkspaceClient();
const learningVoice = new LearningVoice(client);
const models = new Map();
const translations = new Map([
  ["معاينة النموذج المرئي", "Visual preview"], ["المشروع والملفات", "Project & files"], ["المحرر", "Editor"], ["كوديكس", "Codex"], ["الطرفية والمشكلات", "Terminal & problems"],
  ["نموذج محلي", "Local mode"], ["مساحتك، أينما كنت", "Your workspace, anywhere"], ["مساحة العمل", "Workspace"], ["ابدأ مشروعًا أو افتح ملفات جهازك بأمان.", "Start a project or safely open files on your device."],
  ["فتح مشروع", "Open project"], ["ملف جديد", "New file"], ["حسب دعم المتصفح", "Based on browser support"], ["داخل مساحة سطر", "Inside Satr workspace"], ["الملفات الأخيرة", "Recent files"],
  ["الحفظ الداخلي مفعّل", "Internal saving is enabled"], ["تُحفظ المسودات تلقائيًا وتُستعاد بعد إغلاق التطبيق.", "Drafts are saved automatically and restored after closing the app."],
  ["فتح وحفظ مباشر مدعوم", "Direct open and save supported"], ["استيراد وتصدير مدعوم", "Import and export supported"],
  ["داخل مساحة العمل", "Inside workspace"], ["البحث", "Search"], ["بحث واستبدال", "Find and replace"], ["استبدال", "Replace"], ["اكتب عبارة للبحث في مساحة العمل.", "Type a phrase to search the workspace."],
  ["النموذج", "Model"], ["تعليم صوتي", "Voice learning"], ["مفعّل", "On"], ["متوقف", "Off"], ["الوضع الآمن", "Secure mode"], ["اربط مساحة عمل آمنة لاستخدام كوديكس والصوت الطبيعي. لا يوجد مفتاح API داخل المتصفح.", "Connect a secure workspace to use Codex and natural voice. No API key is stored in the browser."],
  ["حسابك", "Account"], ["الملفات", "Files"], ["بحث", "Search"], ["الطرفية", "Terminal"], ["المشكلات", "Problems"], ["المخرجات", "Output"],
  ["الطرفية تحتاج مساحة عمل متصلة", "Terminal requires a connected workspace"], ["لا يستطيع المتصفح تشغيل أوامر نظام الهاتف. اتصل بمساحة عمل بعيدة موثوقة أو بجسر سطر الآمن على الكمبيوتر.", "A browser cannot run phone system commands. Connect a trusted remote workspace or the secure Satr desktop bridge."], ["الاتصال بمساحة عمل", "Connect workspace"], ["لا توجد طرفية محلية وهمية.", "No fake local terminal is provided."],
  ["لا توجد مشكلات", "No problems"], ["أوامر سطر للموبايل", "Satr mobile commands"], ["القائمة الرئيسية", "Main menu"], ["الأوامر سياقية؛ وظائف كوديكس والتشغيل والطرفية تطلب اتصالًا آمنًا عند الحاجة.", "Commands are contextual; Codex, run, and terminal actions request a secure connection when needed."],
  ["وضع التعليم الصوتي", "Voice learning mode"], ["الصوت والقراءة", "Voice and reading"], ["اللهجة", "Dialect"], ["الجنس", "Gender"], ["الصوت", "Voice"], ["سرعة الصوت", "Voice speed"], ["مستوى الصوت", "Volume"], ["قراءة الكود", "Code reading"],
  ["مساحة العمل الآمنة", "Secure workspace"], ["عنوان الجسر أو الخادم", "Bridge or server URL"], ["رمز جلسة قصير العمر", "Short-lived session token"], ["اتصال آمن", "Secure connect"], ["إدارة الملف", "Manage file"], ["إعادة التسمية", "Rename"], ["إنشاء نسخة", "Duplicate"], ["تصدير الملف", "Export file"], ["حذف من مساحة سطر", "Remove from Satr workspace"],
  ["ملف", "File"], ["تحرير", "Edit"], ["تحديد", "Selection"], ["عرض", "View"], ["انتقال", "Go"], ["تشغيل", "Run"], ["مساعدة", "Help"], ["تبديل اللغة", "Switch language"], ["حول سطر", "About Satr"], ["تثبيت التطبيق", "Install app"], ["إعدادات الاتصال الآمن", "Secure connection settings"],
  ["مشروع جديد", "New project"], ["فتح ملف", "Open file"], ["حفظ", "Save"], ["تصدير نسخة", "Export copy"], ["تراجع", "Undo"], ["إعادة", "Redo"], ["قص", "Cut"], ["نسخ", "Copy"], ["لصق", "Paste"], ["بحث في الملف", "Find"], ["تحديد الكل", "Select all"], ["التفاف الكلمات", "Word wrap"],
]);
const reverseTranslations = new Map([...translations].map(([ar, en]) => [en, ar]));
let editor = null;
let workspace = null;
let saveTimer = null;
let deferredInstall = null;
let mediaRecorder = null;
let mediaChunks = [];
let selectedFilePath = null;
let pendingAttachment = null;
let voiceSettings = { dialect: "الإماراتية", gender: "female", voice: "coral", speed: 1, volume: 0.85, codeMode: "explain" };
let spokenParagraph = null;

const demoWorkspace = {
  id: crypto.randomUUID(), name: "voice-assistant", activePath: "main.cjs", updatedAt: Date.now(),
  files: [
    { path: "main.cjs", language: "javascript", dirty: false, updatedAt: Date.now(), content: `const { app, BrowserWindow } = require("electron");\n\nasync function createWindow() {\n  const mainWindow = new BrowserWindow({\n    width: 1440,\n    height: 900,\n    backgroundColor: "#080c13",\n  });\n}\n` },
    { path: "package.json", language: "json", dirty: false, updatedAt: Date.now(), content: `{\n  "name": "satr",\n  "version": "1.7.4"\n}\n` },
    { path: "README.md", language: "markdown", dirty: false, updatedAt: Date.now(), content: "# سطر\n\nمساحة عمل محلية قابلة للاسترداد.\n" },
  ],
};

function announce(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function translateNode(node, language) {
  const map = language === "en" ? translations : reverseTranslations;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue; const trimmed = text.trim(); const translated = map.get(trimmed);
    if (translated) walker.currentNode.nodeValue = text.replace(trimmed, translated);
    else if (language === "en" && /^\d+ أوامر$/.test(trimmed)) walker.currentNode.nodeValue = text.replace(trimmed, trimmed.replace("أوامر", "commands"));
    else if (language === "ar" && /^\d+ commands$/.test(trimmed)) walker.currentNode.nodeValue = text.replace(trimmed, trimmed.replace("commands", "أوامر"));
  }
}

function applyLanguage(language) {
  workspace.lang = language; document.documentElement.lang = language; document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  translateNode(document.body, language);
  const placeholders = language === "ar" ? { "project-search": "ابحث في الملفات...", "chat-input": "اكتب طلبك..." } : { "project-search": "Search files...", "chat-input": "Ask Codex..." };
  for (const [id, value] of Object.entries(placeholders)) $(id).placeholder = value;
  editor?.updateOptions({ ariaLabel: language === "ar" ? "محرر الشفرة" : "Code editor" }); schedulePersist();
}

function log(message, type = "info") {
  const line = document.createElement("code");
  line.textContent = `[${type}] ${message}`;
  $("output-log").appendChild(line);
}

function activeFile() { return workspace.files.find((file) => file.path === workspace.activePath) || workspace.files[0]; }

function schedulePersist() {
  clearTimeout(saveTimer);
  $("save-status").textContent = "Saving draft";
  $("save-status").className = "saving";
  saveTimer = setTimeout(async () => {
    workspace.updatedAt = Date.now();
    await saveWorkspace(workspace);
    $("save-status").textContent = activeFile()?.dirty ? "Draft saved" : "Saved";
    $("save-status").className = activeFile()?.dirty ? "dirty" : "";
  }, 350);
}

function createFileRow(file) {
  const row = document.createElement("div");
  row.className = `file-row runtime${file.dirty ? " unsaved" : ""}`;
  const button = document.createElement("button"); button.className = "file-open";
  const extension = file.path.split(".").pop().slice(0, 3).toUpperCase();
  const icon = document.createElement("span"); icon.className = "file-icon"; icon.textContent = extension;
  const details = document.createElement("span");
  const name = document.createElement("strong"); name.textContent = file.path;
  const meta = document.createElement("small"); meta.textContent = `${file.language} · ${file.dirty ? "غير محفوظ على الجهاز" : "محفوظ"}`;
  details.append(name, meta);
  button.append(icon, details);
  button.addEventListener("click", () => openFile(file.path));
  const more = document.createElement("button"); more.className = "file-more"; more.type = "button"; more.textContent = "⋮"; more.setAttribute("aria-label", `إدارة ${file.path}`);
  more.addEventListener("click", () => openFileActions(file.path));
  row.append(button, more);
  return row;
}

function renderFiles() {
  const list = $("file-list"); list.replaceChildren();
  workspace.files.forEach((file) => list.appendChild(createFileRow(file)));
  document.querySelector(".brand small bdi").textContent = workspace.name;
  document.querySelector(".section-heading span").textContent = `${workspace.files.length} ملفات`;
}

function renderTabs() {
  const tabs = $("editor-tabs"); tabs.replaceChildren();
  workspace.files.forEach((file) => {
    const button = document.createElement("button");
    button.textContent = file.path.split("/").pop();
    button.classList.toggle("active", file.path === workspace.activePath);
    button.classList.toggle("unsaved", file.dirty);
    button.addEventListener("click", () => openFile(file.path));
    tabs.appendChild(button);
  });
}

function monacoUri(path) { return window.monaco.Uri.parse(`satr-mobile://workspace/${encodeURI(path)}`); }

function ensureModel(file) {
  if (models.has(file.path)) return models.get(file.path);
  const model = window.monaco.editor.createModel(file.content, file.language, monacoUri(file.path));
  model.onDidChangeContent(() => {
    file.content = model.getValue(); file.dirty = true; file.updatedAt = Date.now();
    renderFiles(); renderTabs(); updateEditorStatus(); schedulePersist();
  });
  models.set(file.path, model);
  return model;
}

function openFile(path, line = null, column = 1) {
  const file = workspace.files.find((entry) => entry.path === path); if (!file) return;
  workspace.activePath = path;
  if (editor) {
    editor.setModel(ensureModel(file));
    if (line) { editor.setPosition({ lineNumber: line, column }); editor.revealLineInCenter(line); }
    editor.focus();
  }
  renderTabs(); updateEditorStatus(); schedulePersist();
  location.hash = "editor";
}

function updateEditorStatus() {
  const file = activeFile(); if (!file) return;
  const position = editor?.getPosition() || { lineNumber: 1, column: 1 };
  $("cursor-status").textContent = `Ln ${position.lineNumber}, Col ${position.column}`;
  $("language-status").textContent = file.language;
  $("save-status").textContent = file.dirty ? "Draft saved" : "Saved";
  $("save-status").className = file.dirty ? "dirty" : "";
  renderProblems();
}

function renderProblems() {
  if (!window.monaco) return;
  const markers = window.monaco.editor.getModelMarkers({});
  const errors = markers.filter((marker) => marker.severity === window.monaco.MarkerSeverity.Error);
  const warnings = markers.filter((marker) => marker.severity === window.monaco.MarkerSeverity.Warning);
  $("error-count").textContent = errors.length; $("warning-count").textContent = warnings.length;
  $("problems-summary").textContent = markers.length ? `${markers.length} مشكلات` : "لا توجد مشكلات";
  const list = $("problems-list"); list.replaceChildren();
  for (const marker of markers) {
    const button = document.createElement("button");
    const warning = marker.severity === window.monaco.MarkerSeverity.Warning;
    button.className = `problem-row${warning ? " warning" : ""}`;
    const dot = document.createElement("span"); dot.className = "severity";
    const info = document.createElement("div");
    const title = document.createElement("strong"); title.textContent = marker.message;
    const position = document.createElement("code");
    const path = decodeURI(marker.resource.path.replace(/^\/+/, ""));
    position.textContent = `${path} · Ln ${marker.startLineNumber}, Col ${marker.startColumn}`;
    info.append(title, position); button.append(dot, info);
    button.addEventListener("click", () => openFile(path, marker.startLineNumber, marker.startColumn));
    list.appendChild(button);
  }
}

async function loadMonaco() {
  await new Promise((resolve, reject) => {
    if (!window.require) return reject(new Error("Monaco loader unavailable"));
    window.require.config({ paths: { vs: "../node_modules/monaco-editor/min/vs" } });
    window.require(["vs/editor/editor.main"], resolve, reject);
  });
  $("monaco-editor").replaceChildren();
  window.monaco.editor.defineTheme("satr-mobile", { base: "vs-dark", inherit: true, rules: [], colors: { "editor.background": "#050912", "editor.lineHighlightBackground": "#101827", "editor.selectionBackground": "#3f3a8055", "editorLineNumber.foreground": "#59667e", "editorLineNumber.activeForeground": "#b8c2d6" } });
  editor = window.monaco.editor.create($("monaco-editor"), {
    model: ensureModel(activeFile()), theme: "satr-mobile", automaticLayout: true, fontSize: 14,
    minimap: { enabled: false }, lineNumbersMinChars: 3, wordWrap: "off", smoothScrolling: true,
    padding: { top: 14 }, scrollBeyondLastLine: false, quickSuggestions: true,
  });
  editor.onDidChangeCursorPosition(updateEditorStatus);
  window.monaco.editor.onDidChangeMarkers(renderProblems);
  updateEditorStatus();
}

async function replaceWorkspace(name, files, directoryHandle = null) {
  if (!files.length) throw new Error("لم يعثر سطر على ملفات نصية قابلة للتحرير.");
  models.forEach((model) => model.dispose()); models.clear();
  workspace = { id: crypto.randomUUID(), name, activePath: files[0].path, files, directoryHandle, updatedAt: Date.now() };
  await saveWorkspace(workspace); renderFiles(); renderTabs(); openFile(files[0].path); announce(`فُتحت مساحة ${name}`);
}

async function openProject() {
  try {
    if (window.showDirectoryPicker) {
      const handle = await window.showDirectoryPicker({ mode: "readwrite" });
      await replaceWorkspace(handle.name, await readDirectory(handle), handle);
    } else $("folder-fallback").click();
  } catch (error) { if (error.name !== "AbortError") announce(error.message); }
}

async function importFiles() {
  try {
    if (window.showOpenFilePicker) {
      const handles = await window.showOpenFilePicker({ multiple: true });
      const selected = await readFileHandles(handles);
      for (const file of selected) {
        const existing = workspace.files.find((entry) => entry.path === file.path);
        if (existing) Object.assign(existing, file); else workspace.files.push(file);
      }
      renderFiles(); if (selected[0]) openFile(selected[0].path); schedulePersist();
    } else $("file-fallback").click();
  } catch (error) { if (error.name !== "AbortError") announce(error.message); }
}

async function saveActive() {
  const file = activeFile(); if (!file) return;
  $("save-status").textContent = "Saving"; $("save-status").className = "saving";
  try {
    const method = await writeFile(file, workspace.directoryHandle); file.dirty = false; await saveWorkspace(workspace);
    renderFiles(); renderTabs(); updateEditorStatus();
    announce(method === "direct" ? "حُفظ الملف مباشرة على الجهاز" : "نزّلت نسخة لأن المتصفح لا يتيح الكتابة المباشرة");
  } catch (error) { announce(error.message); }
}

function newFile() {
  const path = prompt("اسم الملف الجديد داخل مساحة سطر:", "untitled.js")?.trim().replaceAll("\\", "/");
  if (!path || path.includes("..") || workspace.files.some((file) => file.path === path)) return;
  workspace.files.push({ path, content: "", language: languageFromPath(path), updatedAt: Date.now(), dirty: true });
  renderFiles(); openFile(path); schedulePersist();
}

function openFileActions(path) {
  selectedFilePath = path; $("file-actions-title").textContent = path; $("file-actions-overlay").hidden = false;
}

function closeFileActions() { $("file-actions-overlay").hidden = true; selectedFilePath = null; }

async function handleFileAction(action) {
  const file = workspace.files.find((entry) => entry.path === selectedFilePath); if (!file) return closeFileActions();
  if (action === "export") { await writeFile({ ...file, handle: null }, null); announce("تم تصدير نسخة من الملف"); }
  if (action === "duplicate") {
    const dot = file.path.lastIndexOf("."); const copyPath = dot > 0 ? `${file.path.slice(0, dot)}-copy${file.path.slice(dot)}` : `${file.path}-copy`;
    if (!workspace.files.some((entry) => entry.path === copyPath)) workspace.files.push({ ...file, path: copyPath, handle: null, dirty: true, updatedAt: Date.now() });
    renderFiles(); openFile(copyPath); schedulePersist();
  }
  if (action === "rename") {
    const next = prompt("الاسم الجديد داخل مساحة سطر:", file.path)?.trim().replaceAll("\\", "/");
    if (next && !next.includes("..") && !workspace.files.some((entry) => entry.path === next)) {
      models.get(file.path)?.dispose(); models.delete(file.path); file.path = next; file.language = languageFromPath(next); file.handle = null; file.dirty = true; workspace.activePath = next; renderFiles(); openFile(next); schedulePersist(); announce("أُعيدت التسمية داخل مساحة سطر؛ احفظ لتصدير الاسم الجديد");
    }
  }
  if (action === "delete" && confirm(`حذف ${file.path} من مساحة سطر الداخلية؟ لن يُحذف الملف الأصلي من جهازك.`)) {
    models.get(file.path)?.dispose(); models.delete(file.path); workspace.files = workspace.files.filter((entry) => entry !== file);
    if (!workspace.files.length) workspace.files.push({ path: "untitled.txt", content: "", language: "plaintext", dirty: true, updatedAt: Date.now() });
    workspace.activePath = workspace.files[0].path; renderFiles(); openFile(workspace.activePath); schedulePersist();
  }
  closeFileActions();
}

function runSearch(query) {
  const list = $("search-results"); list.replaceChildren();
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) { const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = "اكتب عبارة للبحث في مساحة العمل."; list.appendChild(empty); return; }
  let count = 0;
  for (const file of workspace.files) file.content.split(/\r?\n/).forEach((line, index) => {
    if (!line.toLocaleLowerCase().includes(needle) || count >= 200) return;
    count += 1; const button = document.createElement("button"); const title = document.createElement("strong");
    title.textContent = `${file.path} · ${index + 1}`; const snippet = document.createElement("code"); snippet.textContent = line.trim();
    button.append(title, snippet); button.addEventListener("click", () => openFile(file.path, index + 1)); list.appendChild(button);
  });
  document.querySelector(".search-summary span").textContent = `${count} نتائج`;
  if (!count) { const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = "لا توجد نتائج."; list.appendChild(empty); }
}

function addMessage(role, text, meta = "") {
  const article = document.createElement("article"); article.className = `message ${role === "user" ? "user-message" : "assistant-message"}`;
  const header = document.createElement("span"); header.textContent = role === "user" ? "أنت" : (meta || "كوديكس");
  const paragraph = document.createElement("p"); paragraph.textContent = text;
  article.append(header, paragraph); $("message-stream").appendChild(article); article.scrollIntoView({ behavior: "smooth" });
  return paragraph;
}

async function sendChat() {
  const input = $("chat-input"); const message = input.value.trim(); if (!message) return;
  if (!client.connected) { openConnection(); announce("اربط مساحة عمل آمنة أولًا"); return; }
  input.value = ""; addMessage("user", message);
  const file = activeFile();
  const includeFile = file && confirm(`هل تسمح بإرسال محتوى الملف المفتوح (${file.path}) لهذه المهمة؟`);
  $("send-message").disabled = true;
  try {
    const result = await client.chat({ model: document.querySelector(".codex-head select").value, message, file: includeFile ? { path: file.path, content: file.content } : null, attachment: pendingAttachment, voice: voiceSettings });
    pendingAttachment = null;
    const paragraph = addMessage("assistant", result.message || "اكتملت المهمة.", result.stage);
    const usage = result.usage || {}; $("token-count").textContent = Number(usage.total_tokens || 0).toLocaleString("en"); $("usage-percent").textContent = `${usage.percent || 0}%`;
    if (result.educational && $("teach-toggle").getAttribute("aria-pressed") === "true") {
      const segments = result.segments?.length ? result.segments : splitEducationalText(result.message, voiceSettings.codeMode);
      spokenParagraph = paragraph; paragraph.replaceChildren();
      segments.forEach((segment, index) => { const span = document.createElement("span"); span.className = "voice-segment"; span.dataset.voiceIndex = index; span.textContent = `${segment} `; paragraph.appendChild(span); });
      learningVoice.setSegments(segments); await learningVoice.play();
    }
  } catch (error) { addMessage("assistant", `تعذر إكمال الطلب: ${error.message}`, "تنبيه"); }
  finally { $("send-message").disabled = false; }
}

function openConnection() { $("connection-overlay").hidden = false; $("server-url").focus(); }
function closeConnection() { $("connection-overlay").hidden = true; $("session-token").value = ""; }

function appendTerminal(text, type = "output") {
  const line = document.createElement("div"); line.className = `terminal-line ${type}`; line.textContent = text;
  $("terminal-output").appendChild(line); line.scrollIntoView();
}

async function startVoiceInput() {
  if (!client.connected) { openConnection(); return; }
  if (mediaRecorder?.state === "recording") { mediaRecorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); mediaChunks = [];
    mediaRecorder = new MediaRecorder(stream); mediaRecorder.ondataavailable = (event) => mediaChunks.push(event.data);
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop()); const form = new FormData(); form.append("audio", new Blob(mediaChunks, { type: mediaRecorder.mimeType }), "speech.webm");
      try { const response = await client.request("/api/mobile/transcribe", { method: "POST", body: form }); const result = await response.json(); $("chat-input").value = result.text || ""; } catch (error) { announce(error.message); }
    };
    mediaRecorder.start(); announce("يُسجّل الآن — اضغط الميكروفون للإيقاف");
  } catch { announce("تعذر الوصول إلى الميكروفون أو رُفض الإذن."); }
}

function configureAttachmentPicker() {
  const picker = document.createElement("input"); picker.type = "file"; picker.accept = "image/*,.txt,.md,.json,.js,.ts,.css,.html"; picker.hidden = true; document.body.appendChild(picker);
  picker.addEventListener("change", async () => {
    const file = picker.files[0]; if (!file) return;
    if (file.size > 5 * 1024 * 1024) { announce("الملف المرفق أكبر من 5 ميجابايت."); return; }
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
    pendingAttachment = { name: file.name, type: file.type || "application/octet-stream", data };
    announce(`أُرفق ${file.name} بالطلب التالي`); picker.value = "";
  });
  $("attach-file").addEventListener("click", () => picker.click());
}

function configureEditorKeys() {
  const actions = {
    tab: () => editor?.trigger("mobile", "tab", null), escape: () => editor?.focus(), left: () => editor?.trigger("mobile", "cursorLeft", null), right: () => editor?.trigger("mobile", "cursorRight", null),
    paren: () => editor?.executeEdits("mobile", [{ range: editor.getSelection(), text: "()" }]), brace: () => editor?.executeEdits("mobile", [{ range: editor.getSelection(), text: "{}" }]), undo: () => editor?.trigger("mobile", "undo", null), save: saveActive,
  };
  document.querySelectorAll("[data-editor-key]").forEach((button) => button.addEventListener("click", () => actions[button.dataset.editorKey]?.()));
}

function triggerEditor(action) {
  if (!editor) return;
  const aliases = {
    undo: "undo", redo: "redo", cut: "editor.action.clipboardCutAction", copy: "editor.action.clipboardCopyAction",
    paste: "editor.action.clipboardPasteAction", find: "actions.find", replace: "editor.action.startFindReplaceAction",
    comment: "editor.action.commentLine", selectAll: "editor.action.selectAll", expandSelection: "editor.action.smartSelect.expand",
    shrinkSelection: "editor.action.smartSelect.shrink", copyLineUp: "editor.action.copyLinesUpAction", moveLineDown: "editor.action.moveLinesDownAction",
    cursorBelow: "editor.action.insertCursorBelow", definition: "editor.action.revealDefinition", references: "editor.action.goToReferences",
    nextProblem: "editor.action.marker.next",
  };
  editor.getAction(aliases[action])?.run();
}

function selectNextFile() {
  const index = Math.max(0, workspace.files.findIndex((file) => file.path === workspace.activePath));
  openFile(workspace.files[(index + 1) % workspace.files.length].path);
}

function configureCommands() {
  const route = (screen) => { location.hash = screen; };
  const panel = (name) => { route("terminal"); document.querySelector(`[data-panel-tab="${name}"]`)?.click(); };
  const actions = {
    openProject, importFile: importFiles, newFile, save: saveActive, exportFile: saveActive,
    undo: () => triggerEditor("undo"), redo: () => triggerEditor("redo"), cut: () => triggerEditor("cut"), copy: () => triggerEditor("copy"), paste: () => triggerEditor("paste"),
    find: () => triggerEditor("find"), replace: () => triggerEditor("replace"), comment: () => triggerEditor("comment"), selectAll: () => triggerEditor("selectAll"),
    expandSelection: () => triggerEditor("expandSelection"), shrinkSelection: () => triggerEditor("shrinkSelection"), copyLineUp: () => triggerEditor("copyLineUp"),
    moveLineDown: () => triggerEditor("moveLineDown"), cursorBelow: () => triggerEditor("cursorBelow"), filesView: () => route("files"), searchView: () => route("search"),
    codexView: () => route("codex"), problemsView: () => panel("problems"), outputView: () => panel("output"), terminalView: () => panel("terminal"),
    wordWrap: () => editor?.updateOptions({ wordWrap: editor.getRawOptions().wordWrap === "on" ? "off" : "on" }), goFile: () => route("files"),
    goLine: () => { const line = Number(prompt("رقم السطر:")); if (line > 0) openFile(workspace.activePath, line); }, definition: () => triggerEditor("definition"),
    references: () => triggerEditor("references"), nextProblem: () => triggerEditor("nextProblem"), nextTab: selectNextFile,
    runProject: () => { panel("terminal"); if (!client.connected) openConnection(); else client.sendTerminalControl("run-project"); },
    runTests: () => { panel("terminal"); if (!client.connected) openConnection(); else client.sendTerminalControl("run-tests"); },
    stopProcesses: () => { try { client.sendTerminalControl("stop-all"); } catch (error) { announce(error.message); } },
    connectTerminal: openConnection, focusTerminal: () => { panel("terminal"); $("terminal-input").focus(); }, clearTerminal: () => $("terminal-output").replaceChildren(),
    disconnectTerminal: () => client.disconnect(), about: () => alert("سطر للموبايل\nPWA آمن للملفات والتحرير ومساحات العمل المتصلة."),
    install: async () => { if (!deferredInstall) return announce("استخدم أمر تثبيت التطبيق من قائمة المتصفح إذا لم يظهر زر التثبيت."); deferredInstall.prompt(); await deferredInstall.userChoice; },
    connectionSettings: openConnection, toggleLanguage: () => applyLanguage(workspace.lang === "en" ? "ar" : "en"),
  };
  document.addEventListener("satr-command", (event) => {
    try { actions[event.detail]?.(); } catch (error) { announce(error.message); }
  });
}

function configurePWA() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("./sw.js").catch((error) => log(error.message, "service-worker"));
  window.addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); deferredInstall = event; $("install-banner").hidden = false; });
  $("install-app").addEventListener("click", async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $("install-banner").hidden = true; });
  $("dismiss-install").addEventListener("click", () => { $("install-banner").hidden = true; });
  function onlineState() { document.querySelector(".brand small").classList.toggle("offline-badge", !navigator.onLine); log(navigator.onLine ? "Network restored" : "Offline mode", "network"); }
  addEventListener("online", onlineState); addEventListener("offline", onlineState); onlineState();
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", () => {
    const keyboardOpen = location.hash === "#editor" && viewport.height < window.innerHeight * 0.72;
    document.querySelector(".phone").classList.toggle("keyboard-open", keyboardOpen);
  });
}

async function initialize() {
  const initialRoute = location.hash.slice(1) || "files";
  workspace = await loadWorkspace().catch(() => null) || demoWorkspace;
  await saveWorkspace(workspace); renderFiles(); renderTabs();
  applyLanguage(workspace.lang || "ar");
  $("file-capability").textContent = window.showDirectoryPicker ? "فتح وحفظ مباشر مدعوم" : "استيراد وتصدير مدعوم";
  $("open-project").addEventListener("click", openProject); $("new-file").addEventListener("click", newFile);
  $("folder-fallback").addEventListener("change", async (event) => { const files = await readInputFiles(event.target.files); const root = files[0]?.path.split("/")[0] || "مشروع مستورد"; await replaceWorkspace(root, files); event.target.value = ""; });
  document.querySelectorAll("[data-close-file-actions]").forEach((button) => button.addEventListener("click", closeFileActions));
  document.querySelectorAll("[data-file-action]").forEach((button) => button.addEventListener("click", () => handleFileAction(button.dataset.fileAction).catch((error) => announce(error.message))));
  $("project-search").addEventListener("input", (event) => runSearch(event.target.value));
  $("save-status").addEventListener("click", saveActive); addEventListener("keydown", (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); saveActive(); } });
  configureEditorKeys(); configureCommands(); configurePWA(); configureAttachmentPicker(); await loadMonaco(); openFile(workspace.activePath); location.hash = initialRoute;

  $("connect-workspace").addEventListener("click", openConnection); $("account-button").addEventListener("click", openConnection);
  document.querySelectorAll("[data-close-connection]").forEach((button) => button.addEventListener("click", closeConnection));
  $("server-url").value = workspace.serverUrl || "";
  $("connection-form").addEventListener("submit", async (event) => { event.preventDefault(); const message = $("connection-message"); message.textContent = "جارٍ التحقق من الجلسة…"; try { const session = await client.connect($("server-url").value, $("session-token").value); workspace.serverUrl = $("server-url").value; schedulePersist(); message.textContent = "تم الاتصال بأمان."; document.querySelector(".connection-state").textContent = "متصل"; $("terminal-state").hidden = true; $("terminal-live").hidden = false; appendTerminal(`Connected to ${client.serverName}`, "system"); client.openTerminal(); setTimeout(closeConnection, 500); log(`Connected: ${session.workspace || client.serverName}`, "remote"); } catch (error) { message.textContent = error.message; } });
  client.addEventListener("terminal", (event) => appendTerminal(event.detail.data || event.detail.message || "", event.detail.type));
  client.addEventListener("terminalclose", () => appendTerminal("Remote terminal disconnected", "system"));
  client.addEventListener("disconnected", () => { document.querySelector(".connection-state").textContent = workspace.lang === "en" ? "Local mode" : "نموذج محلي"; $("terminal-live").hidden = true; $("terminal-state").hidden = false; });
  $("terminal-form").addEventListener("submit", (event) => { event.preventDefault(); const command = $("terminal-input").value.trim(); if (!command) return; appendTerminal(`› ${command}`); try { client.sendTerminal(command); $("terminal-input").value = ""; } catch (error) { appendTerminal(error.message, "error"); } });
  $("send-message").addEventListener("click", sendChat); $("chat-input").addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendChat(); } });
  $("voice-input").addEventListener("click", startVoiceInput);
  $("file-fallback").addEventListener("change", async (event) => { const selected = await readInputFiles(event.target.files); if (!selected.length) return; const file = selected[0]; const exists = workspace.files.find((entry) => entry.path === file.path); if (exists) Object.assign(exists, file); else workspace.files.push(file); renderFiles(); openFile(file.path); schedulePersist(); event.target.value = ""; });

  const teachToggle = $("teach-toggle"); teachToggle.addEventListener("click", () => { const enabled = teachToggle.getAttribute("aria-pressed") !== "true"; teachToggle.setAttribute("aria-pressed", String(enabled)); teachToggle.querySelector("i").textContent = enabled ? "مفعّل" : "متوقف"; $("voice-controls").hidden = !enabled; if (!enabled) learningVoice.stop(); });
  $("voice-play").addEventListener("click", () => learningVoice.pauseOrResume());
  const voiceButtons = $("voice-controls").querySelectorAll("button"); voiceButtons[0].addEventListener("click", () => learningVoice.previous()); voiceButtons[2].addEventListener("click", () => learningVoice.replay()); voiceButtons[3].addEventListener("click", () => learningVoice.next());
  learningVoice.addEventListener("state", (event) => { $("voice-controls").querySelector("span").textContent = `${event.detail.current} / ${event.detail.total}`; document.querySelectorAll("#message-stream .voice-segment").forEach((item) => item.classList.toggle("speaking", item === spokenParagraph?.querySelector(`[data-voice-index="${event.detail.current - 1}"]`))); });
  learningVoice.addEventListener("error", (event) => announce(event.detail));
  $("rate-range").addEventListener("input", updateVoiceSettings); $("volume-range").addEventListener("input", updateVoiceSettings); document.querySelectorAll(".voice-sheet select,.voice-sheet input[type=radio]").forEach((input) => input.addEventListener("change", updateVoiceSettings)); updateVoiceSettings();
}

function updateVoiceSettings() {
  const selects = document.querySelectorAll(".voice-sheet select"); const code = document.querySelector('input[name="code"]:checked')?.parentElement.textContent.trim();
  voiceSettings = { dialect: selects[0].value, gender: selects[1].value === "ذكر" ? "male" : "female", voice: selects[2].selectedIndex ? "nova" : "coral", speed: Number($("rate-range").value), volume: Number($("volume-range").value) / 100, codeMode: code?.includes("حرفيًا") ? "literal" : code?.includes("تجاوز") ? "skip" : "explain" };
  learningVoice.configure(voiceSettings);
}

initialize().catch((error) => { console.error(error); announce(`تعذر بدء التطبيق: ${error.message}`); });
