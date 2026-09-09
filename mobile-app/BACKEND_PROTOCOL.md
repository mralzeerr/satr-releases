# عقد الربط الآمن لسطر للموبايل

لا يحتوي تطبيق الـPWA مفتاح OpenAI أو مفتاح مزود آخر. يحتفظ الخادم بالأسرار، بينما يستعمل المتصفح رمز جلسة قصير العمر في الذاكرة فقط.

## النقل والمصادقة

- الإنتاج: `HTTPS` و`WSS` فقط. يسمح بـ`HTTP/WS` على `localhost` للتطوير.
- الهيدر: `Authorization: Bearer <short-lived-session-token>`.
- يجب أن يكون الرمز محدود المستخدم ومساحة العمل والصلاحيات، وقابلًا للإبطال، وقصير العمر.
- لا تُسجل الرموز أو محتويات الملفات أو الأوامر الحساسة.
- يطبّق الخادم origin allowlist، تحديد معدل الطلبات، حدًا لحجم المحتوى، ورفضًا افتراضيًا للأوامر غير المصرح بها.

## المسارات

### `GET /api/mobile/session`

يتحقق من الجلسة ويعيد:

```json
{ "ok": true, "workspace": "project-name", "permissions": ["chat", "tts", "terminal"] }
```

### `POST /api/mobile/chat`

```json
{ "model": "GPT-5.6 Sol · Medium", "message": "...", "file": { "path": "src/app.js", "content": "..." }, "attachment": { "name": "shot.png", "type": "image/png", "data": "data:image/png;base64,..." } }
```

لا يرسل المتصفح `file` إلا بعد موافقة صريحة، ويحد العميل المرفق إلى 5 ميجابايت. يجب أن يعيد الخادم التحقق من النوع والحجم. يعيد الخادم رسالة ومعلومات استهلاك اختيارية:

```json
{ "message": "...", "educational": true, "segments": ["..."], "usage": { "total_tokens": 1200, "percent": 8 } }
```

### `POST /api/mobile/tts`

يستقبل النص واللهجة والجنس والصوت والسرعة، ويعيد `audio/wav`. يستدعي الخادم مزود الصوت بمفتاح مخزن في بيئة الخادم.

### `POST /api/mobile/transcribe`

يستقبل `multipart/form-data` باسم `audio` ويعيد `{ "text": "..." }`.

### `WSS /api/mobile/terminal`

بعد فتح الاتصال يرسل العميل `{ "type": "authenticate", "token": "..." }`. لا تُقبل الأوامر قبل نجاح المصادقة. الرسائل اللاحقة من العميل `{ "type": "command", "command": "..." }`، أو أمر مضبوط مسبقًا `{ "type": "control", "action": "run-project|run-tests|stop-all" }`، ومن الخادم `{ "type": "output|error|system", "data": "..." }`.

إنشاء أو نشر خادم الربط نفسه مؤجل حتى يعتمد المالك بنيته واستضافته وتكلفته.
