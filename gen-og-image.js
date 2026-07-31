// مولّد صور المعاينة الاجتماعية — يلتقط صفحات HTML كصور JPEG عبر Electron
// التشغيل: npx electron gen-og-image.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SHOTS = [
  { html: 'og-image.html',    w: 1200, h: 630,  out: 'og-image.jpg' },    // معاينة الروابط (واتساب/تيك توك/إنستغرام)
  { html: 'story-image.html', w: 1080, h: 1920, out: 'story-image.jpg' }, // ستوري/حالة واتساب
];

async function capture(shot) {
  const win = new BrowserWindow({
    width: shot.w,
    height: shot.h,
    show: false,
    webPreferences: { offscreen: true },
  });
  win.webContents.setFrameRate(60);

  await win.loadFile(path.join(__dirname, shot.html));

  // انتظر تحميل الخطوط والصور ثم امنح المتصفح لحظة رسم
  await win.webContents.executeJavaScript(
    'Promise.all([document.fonts.ready, ...[...document.images].map(i => i.complete ? 1 : i.decode())]).then(() => new Promise(r => setTimeout(r, 600)))'
  );

  const image = await win.webContents.capturePage();
  const jpg = image.toJPEG(88); // JPEG مضغوط — واتساب يشترط صورة أصغر من ~300KB

  for (const dir of [__dirname, path.join(__dirname, 'docs')]) {
    const out = path.join(dir, shot.out);
    fs.writeFileSync(out, jpg);
    console.log(`✅ ${shot.out} (${shot.w}×${shot.h}) — ${(jpg.length / 1024).toFixed(1)} كيلوبايت → ${dir}`);
  }
  win.destroy();
}

// لا تُنهِ التطبيق عند إغلاق نافذة اللقطة — نملك نوافذ أخرى بعدها
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  for (const shot of SHOTS) await capture(shot);
  app.quit();
});
