# خريطة تكافؤ وظائف واجهة سطر

تاريخ الجرد: 2026-09-09. المصدر الوظيفي المعتمد هو `renderer.js` ثم جسر `preload.js` ومعالجات `main.js`. لا تغيّر إعادة التصميم أسماء العناصر الحالية أو قنوات IPC.

| العنصر | مكانه قبل التصميم | الوظيفة والمسار الفعلي | طريقة التحقق | مكانه بعد التصميم |
|---|---|---|---|---|
| مشروع جديد | الشريط العلوي وواجهة الترحيب | `openNewProject` → `createNewProject` → `api.mkdir/writeFile` → `fs:mkdir/fs:writeFile` ثم `openWorkspace` | إنشاء مشروع مؤقت والتأكد من فتحه وظهور ملفاته | شريط المشروع العلوي، أول أمر من اليمين بالعربية |
| فتح/إغلاق مجلد | الشريط العلوي | `dialog:openFolder` أو تصفير `state.workspace` وحفظ `config:set` | فتح مجلد ثم إغلاقه ومراجعة المستكشف/الترحيب | شريط المشروع العلوي بالترتيب المطلوب |
| مستكشف الملفات | اللوحة اليسرى الحالية | `refreshTree/renderTreeItems` → `fs:readTree/readDir`، فتح عبر `openFile`؛ قائمة السياق تربط إنشاء/إعادة تسمية/حذف | فتح مجلد، توسيع مجلدات، فتح ملف، وتجربة قائمة السياق | يسار ثابت بجوار شريط النشاط |
| ملف/مجلد جديد وتحديث | رأس المستكشف | `createFileIn/createFolderIn/refreshTree` → `fs:writeFile/fs:mkdir/fs:readTree` | إنشاء عنصرين ثم تحديث الشجرة | رأس المستكشف بأيقونات موحدة |
| البحث والاستبدال | تبويب المستكشف | `runSearch/openFileAt` و`search:inFiles`؛ `search:replace` للاستبدال | بحث نصي، فتح نتيجة، واستبدال في مجلد اختبار | أيقونة البحث في شريط النشاط ولوحة اليسار |
| Git | تبويب المستكشف وشارة علوية | `refreshGit/renderGitPane/updateGutter` → قنوات `git:status/init/stage/unstage/commit/log/branches/checkout/push/pull/show` | مستودع محلي: حالة، stage، diff، commit وفرع؛ push/pull بحسب توفر remote | أيقونة Git في شريط النشاط، والفرع في شريط الحالة |
| تشغيل/تصحيح/أوامر سريعة | زر الأوامر ولوحة منسدلة | `renderActionsPanel` يرسل طلبات التشغيل/الاختبار/البناء للمساعد أو يوقف العمليات؛ لوحة الأوامر `COMMANDS` | فتح القائمة وتشغيل أمر آمن/إيقافه | «أوامر» في شريط المحرر وأيقونة تشغيل في شريط النشاط |
| فتح الملفات وتبويبات المحرر | وسط الواجهة | `openFile/activateFile/renderTabs/closeFile`، نماذج Monaco وحالة `openFiles` | فتح عدة ملفات، التبديل، الإغلاق، وفحص علامة غير المحفوظ | تبويبات وسطية أسفل شريط أوامر المحرر |
| الحفظ | الشريط العلوي و`Ctrl+S` | `saveActiveFile` → تنسيق اختياري → `fs:writeFile` → تحديث Git والمعاينة | تعديل ملف وحفظه ومراجعة القرص | أول أمر من اليمين في شريط المحرر بالعربية |
| المعاينة | الشريط العلوي ولوحة وسطية | `showPreview/hidePreview/detectPreviewUrl/refreshPreviewSoon`، webview وعنوان محلي وفتح خارجي | تشغيل خادم محلي آمن ثم فتح/تحديث/إغلاق المعاينة | شريط المحرر، بعد الحفظ |
| الموبايل | الشريط العلوي ولوحة المعاينة | `mobile:open/setUrl/reload` لنافذة Electron الحرة، و`setMobileMode/layoutPhone` لمحاكاة الجهاز | فتح النافذة، تغيير الجهاز/الدوران، الإغلاق | شريط المحرر بعد المعاينة |
| المساعد الذكي | اللوحة اليمنى | `sendMessage/runAgentTurn` → `runAgent` في `agent.js` مع callbacks للأدوات والملفات والطرفية والاستهلاك | طلب آمن على مزود مهيأ، ومراجعة البث/الأدوات/النتيجة | لوحة يمين ثابتة RTL للعربية |
| اختيار الموديل | رأس الدردشة | `initModelSelect` + `ensureModelKey` + `config:set`; المزود عبر `providerOf/keyForModel` | تبديل موديل والتأكد من حفظه وطلب مفتاح المزود عند الحاجة | رأس المساعد، مع عداد/شارة النموذج أسفل الإدخال |
| المحادثات/محادثة جديدة | رأس الدردشة | `startNewChat/renderSessionsPanel/saveSession/renderHistory` → `sessions:list/save/load/delete` | إنشاء جلسة وحفظها وإعادة تحميلها وحذفها | أيقونات رأس المساعد (إضافة وسجل) |
| القبعة/وضع التعلم | رأس الدردشة | `toggleLearn/updateLearnBtn` → `state.learnMode` و`config:set` وتغيير موجه النظام | تبديله ومراجعة الحالة المحفوظة | أيقونة القبعة في رأس المساعد |
| التعليم الصوتي الطبيعي | رأس الدردشة وشريط تحكم أسفله | `toggleVoiceLearning/startVoiceReading/speakSpeechSegment` → `POST /v1/audio/speech` بنموذج `gpt-4o-mini-tts` ومفتاح OpenAI نفسه للنموذج المحدد؛ WAV صريح يُفك ويُشغّل عبر Web Audio؛ تقسيم الرد إلى جمل مع تمييزها | اختبار Electron بطلب `fetch` معزول وملف WAV صالح: تحقق من endpoint والموديل وAuthorization واللهجة والجنس والصوت وفك الصوت وتشغيله والتمييز دون استهلاك رصيد | زر صوت بجانب وضع التعلم؛ إيقاف/استكمال، إعادة الفقرة، جملة تالية/سابقة، سرعة، مستوى، لهجة، جنس وصوت |
| الشبح/الإكمال الذكي | الشريط العلوي | `toggleGhost/setupGhostProvider` → اقتراح Monaco عبر `callOnce` | تفعيل، كتابة سياق، والتحقق بحسب توفر API | شريط النشاط وأوامر المحرر |
| الإرفاق و`@` | صندوق الدردشة | لصق/سحب الصور `addPendingImage`، و`refreshFileList/updateMentionPop/expandMentions` | لصق صورة وذكر ملف موجود | صندوق المساعد مع زر إرفاق ظاهر وذكر ملفات |
| الميكروفون | صندوق الدردشة | `transcribeAudio` عبر Groq ثم إدراج النص | تسجيل قصير عند توفر إذن الميكروفون ومفتاح Groq | صف أدوات الإدخال |
| الإرسال/الإيقاف | صندوق الدردشة | `sendMessage`؛ أثناء التشغيل يتحول الزر إلى إيقاف عبر AbortController | إرسال طلب ثم إيقافه | زر بنفسجي في أسفل يمين صندوق الإدخال |
| الاستهلاك والتوكنات | زر علوي وشارة الدردشة | `trackUsage/updateUsageUI/renderModelRates/persistUsage` → `config:set` | رد API حقيقي ثم فتح اللوحة ومراجعة القيم | زر «الاستهلاك» أسفل لوحة المساعد؛ العداد بجوار النموذج |
| الطرفية والجلسات | أسفل المحرر | `createTerminalTab/renderTermTabs`، التنفيذ `term:run`، البث `term:data/exit`، الإيقاف `term:kill/list` | `pwd`/`Get-Location` أو `dir` والتحقق من الخرج وكود الخروج | أسفل المحرر مع إدخال مباشر داخل xterm؛ بلا حقل منفصل |
| تبويبات المشكلات/المخرجات | غير منفذة سابقًا كلوحات مستقلة | «المشكلات» مشتقة فعليًا من `monaco.editor.getModelMarkers`؛ «المخرجات» تعرض سجل الخرج الحقيقي المرسل إلى xterm. لا توجد جلسة Debug Adapter، لذلك لا يظهر تبويب تصحيح | توليد marker من Monaco ومراجعة العداد؛ تشغيل أمر طرفية ومراجعة سجل المخرجات | رأس اللوحة السفلية؛ لا يوجد تبويب تصحيح شكلي |
| الأخطاء والتحذيرات | لا يوجد شريط حالة | علامات Monaco متاحة من النماذج؛ لم تكن معروضة عدديًا | تغيير ملف يولّد علامات ثم مقارنة `getModelMarkers` | شريط الحالة السفلي بأعداد حقيقية لا ثابتة |
| موضع المؤشر/نوع الملف/الترميز/EOL | داخل Monaco فقط | `onDidChangeCursorPosition`، لغة النموذج، `getEOL`; القراءة/الكتابة UTF-8 في `main.js` | تحريك المؤشر وفتح أنواع ملفات مختلفة | شريط الحالة السفلي |
| تغيير اللغة | زر علوي والإعدادات | `applyLang` + `config:set`; يغيّر نصوص UI فقط ويحافظ على LTR للكود والمسارات والطرفية | العربية والإنجليزية ومراجعة مواضع اللوحات | شريط الحالة/الإعدادات؛ التخطيط الفيزيائي ثابت |
| تغيير المظهر | زر علوي والإعدادات | `applyTheme` + `config:set` + Monaco/xterm themes | التبديل بين الداكن والفاتح | شريط النشاط السفلي والإعدادات |
| الإعدادات | الشريط العلوي | `openSettings` وجميع مفاتيح المزودين، التنسيق، الكتابة الحية، التعلم، الإكمال وتقارير الأعطال | فتح المودال وتغيير خيار ثم إعادة التشغيل | أسفل شريط النشاط |
| الاختصارات والقوائم السياقية | نافذة التطبيق/المحرر/الشجرة/حقول الإدخال | قائمة Electron القياسية في `main.js`؛ `Ctrl+S/P/Shift+P/K`؛ قوائم `showCtxMenu/editCtxItems` | تشغيل كل اختصار وفتح قوائم السياق | محفوظة؛ مركز أوامر ظاهر في شريط العنوان |
| نقاط الاسترجاع | رأس الدردشة | `ckpt:begin/record/count/list/undoLast/undoTo` مع لقطات ملفات في `main.js` | مهمة تعدّل ملفًا ثم استرجاعها | زر التراجع/لوحته في رأس المساعد |
| تغيير أحجام اللوحات | الفواصل الحالية | `initSplitters/makeSplitter/persistLayout` → `config:set(layout)` | سحب فواصل المساعد/المستكشف/الطرفية/المعاينة وإعادة التشغيل | الفواصل نفسها مع التخطيط الجديد |

## خط الأساس

- نجحت فحوصات الصياغة: `node --check agent.js renderer.js main.js preload.js mobile.js mobile-preload.js`.
- لا يعرّف `package.json` سكربت اختبار أو lint؛ سكربتاه الوحيدان `start` و`dist`.
- ملفات `main-check.mjs` و`renderer-check.mjs` و`preload-check.cjs` الموجودة مسبقًا ليست harness مستقلًا: تفشل خارج Electron بسبب `require`/`window`/`contextBridge`. هذا سابق لإعادة التصميم.
- تشغيل Electron احتاج إزالة `ELECTRON_RUN_AS_NODE=1` للعملية فقط. اشتغل التطبيق مع تحذيرات cache صلاحيات غير مانعة، ووُثقت لقطة خط الأساس في `docs/baseline-ui.png`.

## سجل القوائم العلوية

البنية الوحيدة للقوائم موجودة في `APP_MENU_REGISTRY` داخل `renderer.js`. الاختصارات الخاصة بالتطبيق تُستخرج من السجل نفسه عبر `findGlobalMenuCommand`، وأوامر Monaco تستخدم `runEditorAction` بدل معالجة النص يدويًا. الرمز «سياقي» يعني أن الوظيفة موجودة ولكن العنصر يتعطل عند غياب ملف/مجلد/جلسة مناسبة.

| القائمة | العنصر/الوظيفة | المعالج الفعلي | الاختصار | شرط التمكين | نتيجة التحقق |
|---|---|---|---|---|---|
| ملف | مشروع جديد | `openNewProject` | `Ctrl+Shift+N` | دائم | مرتبط بالسجل والاختصار العام |
| ملف | فتح ملف | `openPalette('files')` ثم `openFile` | `Ctrl+P` | مجلد مفتوح | نفس معالج الفتح السريع في قائمة «انتقال» |
| ملف | فتح مجلد | زر `btn-open-folder` → `dialog:openFolder` | `Ctrl+O` | دائم | مرتبط بالسجل والاختصار العام |
| ملف | ملف جديد | `createFileIn(state.workspace)` | `Ctrl+Alt+N` | مجلد مفتوح | سياقي؛ مرتبط بالسجل |
| ملف | مجلد جديد | `createFolderIn(state.workspace)` | — | مجلد مفتوح | سياقي؛ مرتبط بالسجل |
| ملف | فتح حديثًا | `openRecentWorkspace` ثم `openWorkspace` | — | وجود عناصر حديثة | قائمة فرعية حقيقية؛ المسار يبقى LTR |
| ملف | حفظ | `saveActiveFile` | `Ctrl+S` | ملف نشط | المعالج نفسه للزر والاختصار والقائمة |
| ملف | إغلاق المحرر | `closeFile(state.activeFile)` | `Ctrl+F4` | ملف نشط | سياقي؛ مرتبط بالسجل |
| ملف | إغلاق المجلد | زر `btn-close-folder` | — | مجلد مفتوح | سياقي؛ مرتبط بالمعالج الحالي |
| ملف | إغلاق النافذة | `window.close` مع حارس الملفات غير المحفوظة في `main.js` | `Alt+F4` | دائم | وظيفة Electron فعلية |
| تحرير | تراجع | `runEditorAction('undo')` | `Ctrl+Z` | نموذج Monaco | موجود في Monaco؛ سياقي |
| تحرير | إعادة | `runEditorAction('redo')` | `Ctrl+Y` | نموذج Monaco | موجود في Monaco؛ سياقي |
| تحرير | قص | `editor.action.clipboardCutAction` | `Ctrl+X` | نموذج Monaco | تم التحقق من المعرّف في Monaco 0.52 |
| تحرير | نسخ | `editor.action.clipboardCopyAction` | `Ctrl+C` | نموذج Monaco | تم التحقق من المعرّف في Monaco 0.52 |
| تحرير | لصق | `editor.action.clipboardPasteAction` | `Ctrl+V` | نموذج Monaco | تم التحقق من المعرّف في Monaco 0.52 |
| تحرير | بحث داخل الملف | `actions.find` | `Ctrl+F` | نموذج Monaco | تم التحقق من المعرّف في Monaco 0.52 |
| تحرير | استبدال داخل الملف | `editor.action.startFindReplaceAction` | `Ctrl+H` | نموذج Monaco | تم التحقق من المعرّف في Monaco 0.52 |
| تحرير | بحث في الملفات | `showSideTab('search')` | `Ctrl+Shift+F` | مجلد مفتوح | المعالج نفسه للقائمة وشريط النشاط |
| تحرير | استبدال في الملفات | `showSideTab('search')` ثم حقل الاستبدال | `Ctrl+Shift+H` | مجلد مفتوح | سياقي؛ مرتبط بالسجل |
| تحرير | تعليق السطر | `editor.action.commentLine` | `Ctrl+/` | نموذج Monaco يدعم اللغة | تم التحقق من المعرّف في Monaco 0.52 |
| تحرير | تعليق الكتلة | `editor.action.blockComment` | `Shift+Alt+A` | نموذج Monaco يدعم اللغة | تم التحقق من المعرّف في Monaco 0.52 |
| تحديد | تحديد الكل | `editor.action.selectAll` | `Ctrl+A` | نموذج Monaco | تم التحقق من المعرّف |
| تحديد | توسيع/تقليص التحديد | `editor.action.smartSelect.expand/shrink` | `Shift+Alt+Right/Left` | نموذج Monaco | تم التحقق من المعرّفين |
| تحديد | نسخ السطر أعلى/أسفل | `editor.action.copyLinesUpAction/DownAction` | `Shift+Alt+Up/Down` | نموذج Monaco | تم التحقق من المعرّفين |
| تحديد | نقل السطر أعلى/أسفل | `editor.action.moveLinesUpAction/DownAction` | `Alt+Up/Down` | نموذج Monaco | تم التحقق من المعرّفين |
| تحديد | تكرار التحديد | `editor.action.duplicateSelection` | — | نموذج Monaco | تم التحقق من المعرّف |
| تحديد | مؤشر أعلى/أسفل | `editor.action.insertCursorAbove/Below` | `Ctrl+Alt+Up/Down` | نموذج Monaco | تم التحقق من المعرّفين |
| تحديد | مؤشرات نهايات الأسطر | `editor.action.insertCursorAtEndOfEachLineSelected` | `Shift+Alt+I` | نموذج Monaco | تم التحقق من المعرّف |
| تحديد | التطابق التالي | `editor.action.addSelectionToNextFindMatch` | `Ctrl+D` | نموذج Monaco | تم التحقق من المعرّف |
| تحديد | جميع التطابقات | `editor.action.selectHighlights` | `Ctrl+Shift+L` | نموذج Monaco | تم التحقق من المعرّف |
| تحديد | وضع تحديد الأعمدة | `monacoEditor.updateOptions({columnSelection})` | — | نموذج Monaco | يستخدم واجهة Monaco الرسمية مع علامة اختيار |
| عرض | لوحة الأوامر | `openPalette('commands')` | `Ctrl+Shift+P` | دائم | المعالج نفسه لمركز الأوامر والاختصار |
| عرض/المظهر | داكن/فاتح | `setEditorTheme` → `applyTheme/config:set` | — | دائم | قائمة فرعية وعلامة اختيار للحالة |
| عرض/المظهر | تكبير/تصغير/إعادة التكبير | `setUiZoom` | `Ctrl++/Ctrl-/Ctrl+0` | دائم | مرتبطة بالسجل والاختصارات العامة |
| عرض | شريط النشاط | `toggleWorkbenchPanel('.activitybar')` | — | دائم | علامة اختيار من الحالة المرئية |
| عرض | مستكشف الملفات | `showSideTab('files')` | `Ctrl+Shift+E` | دائم | المعالج نفسه لشريط النشاط |
| عرض | البحث | `showSideTab('search')` | `Ctrl+Shift+F` | دائم | نفس وظيفة «بحث في الملفات» |
| عرض | Git | `showSideTab('git')` | `Ctrl+Shift+G` | دائم | واجهة Git منفذة؛ مرتبط بالسجل |
| عرض | المساعد الذكي | `toggleWorkbenchPanel('.chat')` | `Ctrl+Alt+I` | دائم | علامة اختيار واختصار عام |
| عرض | المشكلات | `renderBottomView('problems')` | `Ctrl+Shift+M` | دائم | بيانات Monaco فعلية لا placeholder |
| عرض | المخرجات | `renderBottomView('output')` | — | دائم | سجل طرفية فعلي |
| عرض | الطرفية | `toggleTerminalPanel` | `Ctrl+Backtick` | دائم | نفس معالج إظهار/إخفاء الطرفية |
| عرض | الخريطة المصغرة | `toggleMinimap` | — | نموذج Monaco | علامة اختيار من خيارات Monaco |
| عرض | شريط الحالة | `toggleWorkbenchPanel('.statusbar')` | — | دائم | علامة اختيار من الحالة المرئية |
| عرض | التفاف الكلمات | `toggleWordWrap` | `Alt+Z` | نموذج Monaco | علامة اختيار من خيارات Monaco |
| عرض | المعاينة | زر `btn-preview` → `showPreview/hidePreview` | — | دائم | علامة اختيار من حالة لوحة المعاينة |
| عرض | معاينة الموبايل | زر `btn-mobile` → نافذة/محاكي الموبايل | — | دائم | مرتبط بالوظيفة الحالية |
| عرض | تبديل اللغة | زر `btn-lang` → `applyLang/config:set` | — | دائم | يعيد بناء القوائم بالاتجاه الصحيح |
| انتقال | فتح ملف | `openPalette('files')` | `Ctrl+P` | مجلد مفتوح | سياقي؛ نفس مركز الفتح السريع |
| انتقال | سطر/عمود | `editor.action.gotoLine` | `Ctrl+G` | نموذج Monaco | تم التحقق من المعرّف |
| انتقال | تعريف | `editor.action.revealDefinition` | `F12` | نموذج/مزود لغة | تم التحقق من المعرّف؛ سياقي |
| انتقال | مراجع | `editor.action.goToReferences` | `Shift+F12` | نموذج/مزود لغة | تم التحقق من المعرّف؛ سياقي |
| انتقال | القوس المطابق | `editor.action.jumpToBracket` | `Ctrl+Shift+Backslash` | نموذج Monaco | تم التحقق من المعرّف |
| انتقال | المشكلة التالية/السابقة | `editor.action.marker.next/prev` | `F8/Shift+F8` | نموذج Monaco | تم التحقق من المعرّفين |
| انتقال | التبويب التالي/السابق | `cycleOpenFile(1/-1)` | `Ctrl+PageDown/PageUp` | أكثر من ملف | سياقي؛ مرتبط بالسجل العام |
| تشغيل | تشغيل المشروع | `runAgentShortcut('qaRunP')` | `Ctrl+F5` | مجلد مفتوح | يطلب التشغيل الحقيقي من الوكيل؛ لا يدّعي Debugger |
| تشغيل | الاختبارات وإصلاحها | `runAgentShortcut('qaTestsP')` | — | مجلد مفتوح | مرتبط بالفعل الحالي في لوحة الأوامر |
| تشغيل | إنشاء المثبت | `runAgentShortcut('qaInstallerP')` | — | مجلد مفتوح | مرتبط بالفعل الحالي في لوحة الأوامر |
| تشغيل | إيقاف العمليات | `stopAllCommands` + `agentAbort.abort` | — | وكيل أو عملية طرفية نشطة | سياقي؛ معطل عند عدم وجود جلسة |
| تشغيل | إصلاح آخر خطأ | زر `fixBtn` | — | خطأ سابق والوكيل متوقف | سياقي؛ مرتبط بالمعالج الحالي |
| الطرفية | طرفية جديدة | `openNewTerminal` → `createTerminalTab` | `Ctrl+Shift+Backtick` | دائم | تظهر اللوحة وتمنح xterm التركيز |
| الطرفية | تركيز الطرفية | `focusTerminal` | — | دائم | طرفية xterm الحالية |
| الطرفية | التالية/السابقة | `cycleTerminal(1/-1)` | — | أكثر من طرفية | سياقي |
| الطرفية | إعادة التسمية | `renameCurrentTerminal` | — | طرفية حالية | سياقي؛ يحدّث اسم التبويب |
| الطرفية | مسح | زر `btn-clear-term` | — | طرفية حالية | يستخدم `term.clear` الحالي |
| الطرفية | تكبير/استعادة | زر `btn-max-term` | — | طرفية حالية | تبديل حقيقي لحجم اللوحة |
| الطرفية | إنهاء الحالية/الكل | `terminateTerminal/terminateAllTerminals` | — | طرفية/طرفيات موجودة | يقتل العمليات ثم يتخلص من xterm |
| الطرفية | إظهار/إخفاء | `toggleTerminalPanel` | — | دائم | المعالج نفسه لقائمة «عرض» |
| مساعدة | الجولة التعريفية | `startTour` | — | دائم | دليل موجود داخل التطبيق |
| مساعدة | اختصارات لوحة المفاتيح | `showKeyboardShortcuts` | — | دائم | بطاقة مساعدة فعلية |
| مساعدة | الإعدادات والمفاتيح | `openSettings` | — | دائم | مودال الإعدادات الحالي |
| مساعدة | الإبلاغ عن مشكلة | `set-report` → رابط GitHub Issues مع معلومات الإصدار | — | دائم | قناة إبلاغ حقيقية |
| مساعدة | حول سطر | `showAboutSatr` → `api.getInfo` | — | دائم | يعرض الإصدار وElectron فعليًا |

### تحقق القوائم

- فحص الصياغة يغطي ملفات JavaScript الأساسية.
- فحص معرفات DOM: 200 معرفًا، بلا تكرار وبلا مراجع `getElementById` مفقودة.
- فحص أوامر Monaco المستخدمة في القوائم: 28 معرفًا، وكلها موجودة في حزمة Monaco المثبتة؛ لا توجد معرفات مفقودة.
- لا توجد عناصر Emmet أو Debugger أو Extensions أو Browser أو Workspace/Profile/Share مزعومة.
- تنقل القوائم يدعم `ArrowUp` و`ArrowDown` و`ArrowLeft` و`ArrowRight` و`Enter` و`Space` و`Escape`، مع عكس اتجاه فتح القائمة الفرعية في العربية.
- نجح اختبار Electron الآلي للقوائم الثماني: محتوى مختلف لكل قائمة بالعربية والإنجليزية، ترتيب RTL/LTR صحيح، فتح وإغلاق القائمة الفرعية بالأسهم، علامة الاختيار، و`Enter` و`Escape`. أعداد العناصر الفعلية: ملف 9، تحرير 11، تحديد 14، عرض 16، انتقال 9، تشغيل 5، الطرفية 10، مساعدة 5 (عند عدم وجود عناصر حديثة).
- نجح اختبار التعليم الصوتي داخل Electron باستخدام مفتاح وهمي واستجابة WAV محلية معزولة: أُرسل `gpt-4o-mini-tts` والصوت `onyx` وتعليمات اللهجة الإماراتية والأداء الذكوري، ثم نجح `AudioContext.decodeAudioData` والتشغيل بلا خطأ، وظهر شريط التحكم وتمييز الجملة؛ لم يُرسل الاختبار إلى الشبكة ولم يستهلك رصيدًا.

## نسخة PWA للموبايل

المسار المستقل `mobile-app/` يحافظ على Electron دون تعديل. الربط الحالي كالتالي:

| وظيفة سطح المكتب | تنفيذ الموبايل |
|---|---|
| الملفات والمشروعات | File System Access عند توفره، واستيراد/تنزيل كبديل، ومسودات IndexedDB مع مرآة OPFS |
| Monaco | محرر فعلي LTR وتبويبات وأوامر لمس وحفظ واستعادة |
| البحث والمشكلات | بحث محلي في مساحة العمل وMarkers من Monaco مع فتح الملف والموضع |
| القوائم الثماني | سجل أوامر موبايل مستقل بمعرفات فعلية ومعالجات سياقية؛ الأوامر البعيدة تطلب اتصالًا آمنًا |
| كوديكس والاستهلاك | `POST /api/mobile/chat` عبر رمز جلسة قصير العمر؛ لا يُرسل الملف إلا بموافقة صريحة، والاستهلاك خارج صندوق الرسالة |
| الصوت والتعليم | `POST /api/mobile/tts` لصوت طبيعي، تحكم كامل وتقسيم المحتوى وتمييز الجملة المقروءة |
| الإملاء | تسجيل MediaRecorder ثم `POST /api/mobile/transcribe` عبر الجلسة الآمنة |
| الطرفية | WebSocket آمن فقط لمساحة عمل متصلة؛ لا توجد محاكاة محلية |
| PWA | Manifest، أيقونات 192/512، Service Worker، تثبيت، واستعادة المحرر دون اتصال |

التحقق الآلي عبر `mobile-app/browser-test.mjs` يغطي الشاشات الخمس عند 320 و390 بكسل بلا تمرير أفقي عام، تحميل Monaco، استعادة مسودة بعد reload، 8 قوائم و43 أمرًا، RTL/LTR، البحث، جلسة خلفية محلية معزولة، رد كوديكس والاستهلاك، طلب WAV واحد وتشغيله، وتحميل المحرر دون اتصال. لا يتصل الاختبار بـOpenAI ولا يستهلك رصيدًا.
