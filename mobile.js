// ============================================================
//  نافذة معاينة الموبايل الحرة — منطق الواجهة
// ============================================================
const $ = (id) => document.getElementById(id);
const stage = $("m-stage");
const frame = $("m-frame");
const notch = $("m-notch");
const webview = $("m-webview");
const urlInput = $("m-url");
const deviceSel = $("m-device");

// أجهزة جاهزة بمقاساتها الحقيقية (CSS pixels)
const DEVICES = [
  { id: "iphone15", name: "iPhone 15 Pro", w: 393, h: 852, notch: true },
  { id: "iphonese", name: "iPhone SE", w: 375, h: 667, notch: true },
  { id: "pixel", name: "Pixel 8", w: 412, h: 915, notch: false },
  { id: "galaxy", name: "Galaxy S", w: 360, h: 780, notch: false },
  { id: "ipad", name: "iPad Mini", w: 744, h: 1133, notch: false },
];

// تفضيلات النافذة تُحفظ محليًا وتُستعاد عند فتحها مجددًا
let device = localStorage.getItem("mwin-device") || "iphone15";
let landscape = localStorage.getItem("mwin-landscape") === "1";

function currentDevice() {
  return DEVICES.find((d) => d.id === device) || DEVICES[0];
}

for (const d of DEVICES) {
  const opt = document.createElement("option");
  opt.value = d.id;
  opt.textContent = `${d.name} — ${d.w}×${d.h}`;
  deviceSel.appendChild(opt);
}
deviceSel.value = device;

// إطار الهاتف بمقاس الجهاز الحقيقي، ويُصغَّر بـ scale إن ضاقت النافذة —
// التصغير بـ transform يبقي المحتوى بدقته الحقيقية (واضح غير مشوّه)
function layout() {
  const d = currentDevice();
  const w = landscape ? d.h : d.w;
  const h = landscape ? d.w : d.h;
  const scale = Math.min((stage.clientWidth - 32) / w, (stage.clientHeight - 32) / h, 1);
  frame.style.width = w + "px";
  frame.style.height = h + "px";
  frame.style.transform = `scale(${scale})`;
  notch.style.display = d.notch && !landscape ? "" : "none";
}
window.addEventListener("resize", layout);

deviceSel.addEventListener("change", () => {
  device = deviceSel.value;
  localStorage.setItem("mwin-device", device);
  layout();
});
$("m-rotate").addEventListener("click", () => {
  landscape = !landscape;
  localStorage.setItem("mwin-landscape", landscape ? "1" : "0");
  layout();
});
$("m-reload").addEventListener("click", () => {
  try {
    webview.reload();
  } catch {}
});

function setUrl(u) {
  if (!u) return;
  urlInput.value = u;
  if (webview.getAttribute("src") !== u) webview.setAttribute("src", u);
}
function goManual() {
  let u = urlInput.value.trim();
  if (!u) return;
  if (!/^(https?|file):/i.test(u)) u = "http://" + u;
  setUrl(u);
}
urlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") goManual();
});
$("m-go").addEventListener("click", goManual);

// أوامر المحرر الرئيسي: رابط جديد (خادم تطوير اكتُشف) أو تحديث حي بعد الحفظ
window.mapi.onSetUrl((u) => setUrl(u));
window.mapi.onReload(() => {
  if (urlInput.value.trim()) {
    try {
      webview.reload();
    } catch {}
  }
});

// الرابط الافتتاحي يأتي من المحرر ضمن عنوان الصفحة
const initial = new URLSearchParams(location.search).get("url");
if (initial) setUrl(initial);
layout();
