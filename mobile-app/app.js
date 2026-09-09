const screens = [...document.querySelectorAll("[data-screen]")];
const navButtons = [...document.querySelectorAll("[data-nav]")];
const previewButtons = [...document.querySelectorAll("[data-preview-screen]")];
const toast = document.getElementById("toast");

// سجل أوامر الموبايل؛ تسلّم runtime.js التنفيذ السياقي لكل معرّف.
const menuSections = [
  ["ملف", ["openProject", "فتح مشروع"], ["importFile", "فتح ملف"], ["newFile", "ملف جديد"], ["save", "حفظ"], ["exportFile", "تصدير نسخة"]],
  ["تحرير", ["undo", "تراجع"], ["redo", "إعادة"], ["cut", "قص"], ["copy", "نسخ"], ["paste", "لصق"], ["find", "بحث في الملف"], ["replace", "بحث واستبدال"], ["comment", "تبديل تعليق السطر"]],
  ["تحديد", ["selectAll", "تحديد الكل"], ["expandSelection", "توسيع التحديد"], ["shrinkSelection", "تقليص التحديد"], ["copyLineUp", "نسخ السطر لأعلى"], ["moveLineDown", "نقل السطر لأسفل"], ["cursorBelow", "إضافة مؤشر أسفل"]],
  ["عرض", ["filesView", "مستكشف الملفات"], ["searchView", "البحث"], ["codexView", "المساعد الذكي"], ["problemsView", "المشكلات"], ["outputView", "المخرجات"], ["terminalView", "الطرفية"], ["wordWrap", "التفاف الكلمات"]],
  ["انتقال", ["goFile", "فتح ملف"], ["goLine", "الانتقال إلى سطر"], ["definition", "الانتقال إلى التعريف"], ["references", "عرض المراجع"], ["nextProblem", "المشكلة التالية"], ["nextTab", "التبويب التالي"]],
  ["تشغيل", ["runProject", "تشغيل المشروع المتصل"], ["runTests", "تشغيل الاختبارات وإصلاحها"], ["stopProcesses", "إيقاف كل العمليات"]],
  ["الطرفية", ["connectTerminal", "الاتصال بالطرفية"], ["focusTerminal", "التركيز على الطرفية"], ["clearTerminal", "مسح الطرفية"], ["disconnectTerminal", "إنهاء الاتصال"]],
  ["مساعدة", ["toggleLanguage", "تبديل اللغة"], ["about", "حول سطر"], ["install", "تثبيت التطبيق"], ["connectionSettings", "إعدادات الاتصال الآمن"]],
];

let toastTimer;

function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function showScreen(name) {
  if (!screens.some((screen) => screen.dataset.screen === name)) return;
  screens.forEach((screen) => screen.classList.toggle("active", screen.dataset.screen === name));
  navButtons.forEach((button) => button.classList.toggle("active", button.dataset.nav === name));
  previewButtons.forEach((button) => button.classList.toggle("active", button.dataset.previewScreen === name));
  document.querySelector(`[data-screen="${name}"] .screen-scroll`)?.scrollTo({ top: 0 });
  if (location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
}

navButtons.forEach((button) => button.addEventListener("click", () => showScreen(button.dataset.nav)));
previewButtons.forEach((button) => button.addEventListener("click", () => showScreen(button.dataset.previewScreen)));

document.querySelectorAll("[data-open-file]").forEach((button) => button.addEventListener("click", () => {
  showScreen("editor");
  showToast(`فُتحت معاينة ${button.dataset.openFile} في المحرر`);
}));

document.querySelectorAll("[data-show-problems]").forEach((button) => button.addEventListener("click", () => {
  showScreen("terminal");
  document.querySelector('[data-panel-tab="problems"]').click();
}));

document.querySelectorAll("[data-demo-action]").forEach((button) => button.addEventListener("click", () => {
  showToast(`${button.dataset.demoAction}: متاح بعد اعتماد النموذج وربط المرحلة التالية`);
}));

const replaceToggle = document.getElementById("replace-toggle");
const replacePanel = document.getElementById("replace-panel");
replaceToggle.addEventListener("click", () => {
  const open = replaceToggle.getAttribute("aria-expanded") === "true";
  replaceToggle.setAttribute("aria-expanded", String(!open));
  replacePanel.hidden = open;
});

document.querySelectorAll("[data-panel-tab]").forEach((button) => button.addEventListener("click", () => {
  document.querySelectorAll("[data-panel-tab]").forEach((tab) => tab.classList.toggle("active", tab === button));
  document.querySelectorAll("[data-panel]").forEach((panel) => panel.classList.toggle("active", panel.dataset.panel === button.dataset.panelTab));
}));

const soundButton = document.getElementById("sound-button");
soundButton.addEventListener("click", () => {
  const enabled = soundButton.getAttribute("aria-pressed") !== "true";
  soundButton.setAttribute("aria-pressed", String(enabled));
  showToast(enabled ? "صوت المراحل المهمة مفعّل — معاينة فقط" : "صوت المراحل المهمة متوقف");
});

const menuOverlay = document.getElementById("menu-overlay");
const voiceOverlay = document.getElementById("voice-overlay");
const overlays = [menuOverlay, voiceOverlay];
function setOverlay(overlay, open) {
  overlay.hidden = !open;
  document.body.style.overflow = open ? "hidden" : "";
}
document.getElementById("more-button").addEventListener("click", () => setOverlay(menuOverlay, true));
document.getElementById("voice-settings").addEventListener("click", () => setOverlay(voiceOverlay, true));
document.querySelectorAll("[data-close-overlay]").forEach((button) => button.addEventListener("click", () => overlays.forEach((overlay) => setOverlay(overlay, false))));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") overlays.forEach((overlay) => setOverlay(overlay, false));
});

const menuContainer = document.getElementById("menu-sections");
for (const [title, ...items] of menuSections) {
  const section = document.createElement("section");
  section.className = "menu-section";
  section.innerHTML = `<button type="button" aria-expanded="false"><span>${title}</span><small>${items.length} أوامر</small></button><div class="menu-items">${items.map(([id, label]) => `<button type="button" data-command="${id}">${label}</button>`).join("")}</div>`;
  section.firstElementChild.addEventListener("click", (event) => {
    const shouldOpen = !section.classList.contains("open");
    document.querySelectorAll(".menu-section").forEach((entry) => {
      entry.classList.remove("open");
      entry.firstElementChild.setAttribute("aria-expanded", "false");
    });
    section.classList.toggle("open", shouldOpen);
    event.currentTarget.setAttribute("aria-expanded", String(shouldOpen));
  });
  section.querySelectorAll("[data-command]").forEach((button) => button.addEventListener("click", () => {
    document.dispatchEvent(new CustomEvent("satr-command", { detail: button.dataset.command }));
    setOverlay(menuOverlay, false);
  }));
  menuContainer.appendChild(section);
}

const rateRange = document.getElementById("rate-range");
const volumeRange = document.getElementById("volume-range");
rateRange.addEventListener("input", () => { document.getElementById("rate-output").value = `${Number(rateRange.value).toFixed(1)}×`; });
volumeRange.addEventListener("input", () => { document.getElementById("volume-output").value = `${volumeRange.value}%`; });

function updateClock() {
  document.getElementById("clock").textContent = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", hour12: false }).format(new Date());
}
updateClock();
setInterval(updateClock, 30000);
showScreen(location.hash.slice(1) || "files");
window.addEventListener("hashchange", () => showScreen(location.hash.slice(1) || "files"));
