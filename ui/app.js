(() => {
  'use strict';

  const STRINGS = {
    ar: {
      brandSub: 'ذاكرة محلية للوكلاء',
      skip: 'انتقل للمحتوى',
      scopeLabel: 'النطاق',
      global: 'عام (كل المشاريع)',
      includeGlobal: 'إظهار الدروس العامة',
      langSwitch: 'English',
      themeDark: 'داكن',
      themeLight: 'فاتح',
      closeUi: 'إغلاق الواجهة',
      closedMsg: 'تم إغلاق خدمة الواجهة المحلية. محرك الذاكرة لا يزال يعمل، ويمكنك إغلاق هذه الصفحة.',
      offlineMsg: 'تعذر الاتصال بخادم الواجهة المحلية. لم يُعَد إرسال أي طلب تلقائيًا.',
      authError: 'انتهت الجلسة المحلية أو الرمز غير صحيح. افتح الرابط الذي طبعه أمر zakera ui.',
      nav: {
        library: 'المكتبة',
        review: 'صندوق المراجعة',
        health: 'صحة الذاكرة',
        tools: 'الأدوات المتصلة',
        data: 'الإعدادات والبيانات',
      },
      searchPlaceholder: 'ابحث بالعربي أو المصري أو الإنجليزي...',
      searchBtn: 'بحث',
      clearBtn: 'مسح',
      addLessonBtn: 'أضف درسًا',
      hideForm: 'إخفاء النموذج',
      statusAll: 'كل الحالات (بدون المحذوف)',
      kindAll: 'كل الأنواع',
      pinnedOnly: 'المثبت فقط',
      statuses: {
        approved: 'معتمد',
        proposed: 'مقترح',
        rejected: 'مرفوض',
        expired: 'منتهي',
        superseded: 'مستبدل',
        archived: 'مؤرشف',
        deleted: 'في سلة المهملات',
        incomplete: 'ناقص',
      },
      kinds: {
        mistake: 'خطأ',
        fix: 'حل',
        decision: 'قرار',
        preference: 'تفضيل',
      },
      emptyTitle: 'أضف أول درس',
      emptyBody: 'لا توجد دروس محفوظة في هذا المخزن بعد. يمكنك تجربة المثال المحلي التالي ثم إرساله كمقترح لاعتماده في الطرفية.',
      emptyExampleLabel: 'مثال محلي (مصري + إنجليزي) — غير محفوظ تلقائيًا:',
      emptyExampleRule: 'الأسعار تتخزن بالقروش الصحيحة مش بالأرقام العشرية عشان الجمع مايطلعش فرق قرش.',
      emptyExampleWhat: 'إجمالي السلة كان بيفرق قرش بسبب أرقام الفلوت.',
      useExample: 'ضع المثال في النموذج',
      noResults: 'لا توجد نتائج مطابقة في هذا النطاق.',
      modelDownBanner: 'الموديل متوقف والبحث بالكلمات متاح حاليًا.',
      modelOffBanner: 'البحث بالمعنى معطّل في الإعدادات؛ البحث بالكلمات متاح.',
      readErrorBanner: 'تعذر قراءة الدروس من المخزن المحلي.',
      retry: 'إعادة المحاولة',
      selectHint: 'اختر درسًا من القائمة لعرض التفاصيل والتاريخ والفرق بين النسخ.',
      backToList: 'رجوع للقائمة',
      ruleLabel: 'القاعدة',
      whatLabel: 'ما حدث',
      causeLabel: 'السبب الجذري',
      evidenceLabel: 'الدليل',
      errorSigLabel: 'سطر الخطأ الحرفي',
      topicLabel: 'مفتاح الموضوع (اختياري)',
      previewBtn: 'معاينة النص المنقح',
      proposeBtn: 'إرسال كمقترح',
      unsafeSecret: 'تم اكتشاف تعيين سري غير آمن. احذف السر قبل الإرسال.',
      ruleTooShort: 'القاعدة أقصر من ١٢ حرفًا.',
      ruleTooLong: 'القاعدة تجاوزت الحد الأقصى المسموح.',
      proposePendingNote: 'يُحفظ الدرس كمقترح فقط ولا يصل للوكلاء إلا بعد الاعتماد في الطرفية.',
      redactionPreviewTitle: 'معاينة النص بعد التنقيح',
      matchMethods: {
        signature: 'تطابق خطأ حرفي',
        meaning: 'تطابق بالمعنى',
        words: 'تطابق بالكلمات',
      },
      similarityLabel: 'درجة التشابه (ترتيب فقط وليست نسبة صحة):',
      languageLabel: 'لغة الدرس:',
      unknownLang: 'غير محددة',
      sourceLabel: 'المصدر:',
      versionLabel: 'النسخة:',
      datesLabel: 'التواريخ',
      created: 'أُنشئ',
      updated: 'حُدّث',
      approvedAt: 'اعتماد',
      rejectedAt: 'رفض',
      expires: 'ينتهي',
      reviewAfter: 'مراجعة بعد',
      seenCount: 'مرات التكرار',
      actions: 'الإجراءات',
      edit: 'تعديل (اقتراح نسخة جديدة)',
      saveEdit: 'إرسال التعديل كمقترح',
      cancel: 'إلغاء',
      pin: 'تثبيت',
      unpin: 'إلغاء التثبيت',
      archive: 'أرشفة',
      forget: 'نسيان (نقل للمهملات)',
      restore: 'استعادة',
      purge: 'محو نهائي',
      approveTerm: 'اعتماد (في الطرفية)',
      rejectTerm: 'رفض (في الطرفية)',
      revert: 'استرجاع كنسخة مقترحة',
      restoreVsPurge: 'الاستعادة تعيد الدرس من المهملات إلى الأرشيف أو من الأرشيف إلى معتمد. المحو النهائي يحذف الملف من القرص نهائيًا، بينما تبقى النسخ الاحتياطية وملفات التصدير وما أُرسل سابقًا للوكلاء.',
      historyTitle: 'تاريخ النسخ',
      diffTitle: 'مقارنة نسختين',
      diffBase: 'النسخة الأساسية',
      diffTarget: 'النسخة المقارنة',
      diffNone: 'لا توجد فروق نصية بين النسختين.',
      conflictKeepDraft: 'تغيّرت نسخة الدرس على القرص. تم الاحتفاظ بمسودتك حتى تراجع النسخة الأحدث.',
      storeBusy: 'المخزن مشغول بكاتب آخر. انتظر انتهاءه ثم حاول مجددًا. مسودتك محفوظة.',
      commandsBlocked: 'الأوامر محجوبة: المعرّف غير آمن أو ملتبس. راجع معرّف الدرس والنطاق في ملف Markdown ثم أعد التحميل؛ لم يتم تعديل الملف.',
      expiredProposal: 'انتهت مهلة المقترح. لا يصل للوكلاء؛ راجع النص والتاريخ مجددًا في الطرفية قبل القرار.',
      mergeOriginals: 'الأصول النشطة للدمج',
      mergeIncomplete: 'ليست كل أصول الدمج نشطة. لا يمكن اعتماد دمج ناقص؛ راجع الأصول في الطرفية.',
      reloadLatest: 'تحميل الأحدث (مع إبقاء مسودتي)',
      pendingTitle: 'بانتظار التأكيد في الطرفية',
      pendingCheck: 'تحقق من الحالة',
      copyCmd: 'نسخ الأمر',
      copied: 'تم النسخ',
      dismiss: 'إخفاء',
      outcomes: {
        confirmed: 'تم التأكيد من المحرك',
        still_pending: 'لا يزال بانتظار التأكيد — لم يتغير الدرس (ربما تم الإلغاء في الطرفية)',
        rejected: 'تم الرفض في الطرفية',
        conflict: 'تعارض في النسخة — أعد المراجعة',
        missing: 'الدرس غير موجود حاليًا',
        refreshed: 'تم تحديث الحالة من المحرك',
        blocked: 'الأمر محجوب — راجع المعرّف والنطاق',
        expired: 'انتهت مهلة المقترح — أعد المراجعة',
      },
      reviewTitle: 'صندوق المراجعة',
      reviewReadOnlyNote: 'فتح هذه الصفحة لا يبدأ أي تنظيف تلقائي ولا يغيّر الملفات.',
      runSemanticScan: 'فحص بالمعنى (اختياري)',
      semanticStatus: {
        not_requested: 'الفحص بالمعنى لم يُطلب بعد (قراءة فقط)',
        available: 'الفحص بالمعنى متاح',
        disabled: 'البحث بالمعنى معطّل في الإعدادات',
        unavailable: 'الموديل متوقف حاليًا — ظهرت فحوصات القواعد والكلمات فقط',
      },
      reviewEmpty: 'لا توجد عناصر بانتظار المراجعة في هذا النطاق.',
      activeAffected: 'الدروس النشطة المتأثرة:',
      ruleChars: 'أحرف القواعد:',
      charDelta: 'فرق الأحرف:',
      bytesFreed: 'بايت محرر على القرص:',
      deferLabel: 'تأجيل إلى تاريخ',
      deferBtn: 'تأجيل',
      ignoreBtn: 'تجاهل',
      mergeBtn: 'مراجعة الدمج',
      mergeSubmit: 'إرسال الدمج كمقترح',
      mergeDraftLabel: 'نص القاعدة المدمجة (تبقى المسودة محفوظة عند أي تعارض)',
      healthTitle: 'صحة الذاكرة',
      pingEngine: 'فحص المحرك الآن',
      pingOk: 'المحرك استجاب خلال',
      pingFail: 'المحرك لم يستجب.',
      modelState: 'حالة النموذج',
      modelFile: 'ملف النموذج',
      socketState: 'مقبس المحرك',
      indexState: 'فهرس المتجهات (قراءة فقط)',
      present: 'موجود',
      missing: 'غير موجود',
      countsScope: 'إحصاء النطاق الحالي',
      countsAll: 'إحصاء المخزن بالكامل',
      issuesTitle: 'ملاحظات الدروس في النطاق الحالي',
      noIssues: 'لا توجد مشاكل مرصودة في هذا النطاق.',
      toolsTitle: 'الأدوات المتصلة',
      toolsNote: 'يعرض الفحص حالة الربط والمهارات المثبّتة. للتحقق من الاستجابة افتح جلسة جديدة في الأداة.',
      colAgent: 'الأداة',
      colState: 'الحالة',
      colCaps: 'القدرات',
      colFile: 'ملف الإعدادات',
      colCmd: 'أمر المعاينة',
      toolStates: {
        connected: 'متصل',
        not_connected: 'غير متصل',
        by_hand: 'يحتاج تدخل يدوي / معدّل',
        not_detected: 'غير مثبت محليًا',
      },
      hooksCap: 'خطافات الجلسة',
      skillsCap: 'مهارات اختيارية',
      noSkillsCap: 'أوامر CLI فقط',
      dataTitle: 'الإعدادات والبيانات',
      configSummary: 'ملخص الإعدادات الفعالة',
      backupsTitle: 'النسخ الاحتياطية المحلية',
      createBackup: 'إنشاء نسخة احتياطية',
      backupCreated: 'تم إنشاء نسخة احتياطية جديدة:',
      noBackups: 'لا توجد نسخ احتياطية بعد.',
      restoreBackupTerm: 'استعادة في الطرفية',
      transferTitle: 'معاينة التصدير والاستيراد',
      exportNote: 'عدد تقديري للدروس غير المحذوفة وغير المرفوضة، وليس ضمانًا للتصدير:',
      transferLimits: 'النقل ليس نسخة احتياطية: ينقل القاعدة وبيانات محدودة فقط، لا الدليل والتاريخ الكامل. التنقيح غير شامل؛ راجع الملفات. الطرفية تفحص كل صف وتعرض النتيجة الفعلية. استخدم مجلد تصدير جديدًا ومجلد استيراد موجودًا بدل مسارات المثال.',
      importNote: 'الاستيراد يتم من الطرفية كمقترحات تتطلب موافقة بشرية:',
      privacyTitle: 'الخصوصية والتخزين',
      privacyBody: 'تبقى الدروس والإعدادات والنسخ الاحتياطية على جهازك فقط. عند حقن درس داخل جلسة وكيل يُرسل نصه ضمن سياق مزوّد الوكيل. رابط الجلسة سر: قد يبقى في سجل الطرفية ووسيط فتح المتصفح. لا تشاركه أو تصوّره؛ أغلق الواجهة لإبطاله.',
      footerNote: 'محلي فقط · لا أصول خارجية · لا تحليلات',
      refresh: 'تحديث',
      candidateKinds: {
        proposal: 'مقترح جديد',
        merge: 'دمج مقترح',
        due: 'حان موعد المراجعة',
        duplicate: 'تكرار',
        conflict: 'تعارض محتمل',
        similar: 'تشابه لفظي',
        semantic: 'تشابه بالمعنى',
        incomplete: 'ملف ناقص',
      },
      skillStates: {
        installed: 'مثبتة',
        edited: 'معدّلة (محفوظة)',
        personal: 'شخصية (غير ممسوسة)',
        not_installed: 'غير مثبتة',
        linked: 'رابط رمزي',
        missing: 'مفقودة',
        unreadable: 'غير مقروءة',
      },
    },
    en: {
      brandSub: 'Local agent memory',
      skip: 'Skip to content',
      scopeLabel: 'Scope',
      global: 'Global (all projects)',
      includeGlobal: 'Include global lessons',
      langSwitch: 'عربي',
      themeDark: 'Dark',
      themeLight: 'Light',
      closeUi: 'Close UI',
      closedMsg: 'The local UI server has stopped. The memory engine keeps running. You can close this tab.',
      offlineMsg: 'Lost connection to the local UI server. No request was retried automatically.',
      authError: 'Local session expired or token missing. Open the URL printed by zakera ui.',
      nav: {
        library: 'Library',
        review: 'Review Inbox',
        health: 'Memory Health',
        tools: 'Connected Tools',
        data: 'Settings & Data',
      },
      searchPlaceholder: 'Search in Arabic, Egyptian, or English...',
      searchBtn: 'Search',
      clearBtn: 'Clear',
      addLessonBtn: 'Add lesson',
      hideForm: 'Hide form',
      statusAll: 'All statuses (except trash)',
      kindAll: 'All kinds',
      pinnedOnly: 'Pinned only',
      statuses: {
        approved: 'Approved',
        proposed: 'Proposed',
        rejected: 'Rejected',
        expired: 'Expired',
        superseded: 'Superseded',
        archived: 'Archived',
        deleted: 'In trash',
        incomplete: 'Incomplete',
      },
      kinds: {
        mistake: 'Mistake',
        fix: 'Fix',
        decision: 'Decision',
        preference: 'Preference',
      },
      emptyTitle: 'Add your first lesson',
      emptyBody: 'No lessons exist in this store yet. Load the synthetic local example below and submit it as a proposal for Terminal approval.',
      emptyExampleLabel: 'Local example (Egyptian + English) — not saved automatically:',
      emptyExampleRule: 'الأسعار تتخزن بالقروش الصحيحة مش بالأرقام العشرية عشان الجمع مايطلعش فرق قرش.',
      emptyExampleWhat: 'Cart total was off by one piastre when using floating-point pounds.',
      useExample: 'Prefill example',
      noResults: 'No matching lessons in this scope.',
      modelDownBanner: 'Model stopped — word search is available.',
      modelOffBanner: 'Meaning search is switched off in config — word search is available.',
      readErrorBanner: 'Could not read lessons from the local store.',
      retry: 'Retry',
      selectHint: 'Select a lesson to inspect details, history, and version diffs.',
      backToList: 'Back to list',
      ruleLabel: 'Rule',
      whatLabel: 'What happened',
      causeLabel: 'Root cause',
      evidenceLabel: 'Evidence',
      errorSigLabel: 'Exact error line',
      topicLabel: 'Topic key (optional)',
      previewBtn: 'Preview redacted text',
      proposeBtn: 'Submit proposal',
      unsafeSecret: 'Unsafe secret assignment detected. Remove the secret before submitting.',
      ruleTooShort: 'Rule must be at least 12 characters.',
      ruleTooLong: 'Rule exceeds the configured maximum length.',
      proposePendingNote: 'Saved as a proposal only. Agents receive it after Terminal approval.',
      redactionPreviewTitle: 'Redaction preview',
      matchMethods: {
        signature: 'Exact error signature',
        meaning: 'Meaning match',
        words: 'Word match',
      },
      similarityLabel: 'Similarity rank (not a correctness probability):',
      languageLabel: 'Language:',
      unknownLang: 'Not recorded',
      sourceLabel: 'Source:',
      versionLabel: 'Version:',
      datesLabel: 'Dates',
      created: 'Created',
      updated: 'Updated',
      approvedAt: 'Approved',
      rejectedAt: 'Rejected',
      expires: 'Expires',
      reviewAfter: 'Review after',
      seenCount: 'Seen count',
      actions: 'Actions',
      edit: 'Edit (propose new version)',
      saveEdit: 'Propose edited version',
      cancel: 'Cancel',
      pin: 'Pin',
      unpin: 'Unpin',
      archive: 'Archive',
      forget: 'Forget (move to trash)',
      restore: 'Restore',
      purge: 'Purge permanently',
      approveTerm: 'Approve (in Terminal)',
      rejectTerm: 'Reject (in Terminal)',
      revert: 'Revert as proposal',
      restoreVsPurge: 'Restore moves a trashed lesson to archive or an archived lesson back to approved. Purge deletes the Markdown file permanently; backups, exports, and previously sent agent context remain.',
      historyTitle: 'Version history',
      diffTitle: 'Compare two versions',
      diffBase: 'Base version',
      diffTarget: 'Compared version',
      diffNone: 'No text differences between these two versions.',
      conflictKeepDraft: 'The lesson changed on disk. Your draft was kept so you can compare against the latest version.',
      storeBusy: 'Another writer is using the store. Wait for it to finish, then retry. Your draft was kept.',
      commandsBlocked: 'Commands blocked: unsafe or ambiguous ID. Check the lesson ID and scope in Markdown, then reload; no file was changed.',
      expiredProposal: 'This proposal expired. Agents do not receive it; review its text and expiry again in Terminal before deciding.',
      mergeOriginals: 'Active merge originals',
      mergeIncomplete: 'Not all merge originals are active. An incomplete merge cannot be approved; inspect the originals in Terminal.',
      reloadLatest: 'Reload latest (keep draft)',
      pendingTitle: 'Pending Terminal confirmation',
      pendingCheck: 'Check status',
      copyCmd: 'Copy command',
      copied: 'Copied',
      dismiss: 'Dismiss',
      outcomes: {
        confirmed: 'Confirmed from engine',
        still_pending: 'Still pending — lesson unchanged (cancelled or not run in Terminal)',
        rejected: 'Rejected in Terminal',
        conflict: 'Version conflict — review again',
        missing: 'Lesson no longer exists',
        refreshed: 'Refreshed from store',
        blocked: 'Command blocked — check ID and scope',
        expired: 'Proposal expired — review again',
      },
      reviewTitle: 'Review Inbox',
      reviewReadOnlyNote: 'Opening this page does not trigger cleanup or modify any file.',
      runSemanticScan: 'Run semantic scan (opt-in)',
      semanticStatus: {
        not_requested: 'Semantic scan not requested (read-only)',
        available: 'Semantic scan available',
        disabled: 'Meaning search disabled in config',
        unavailable: 'Model stopped — showing rule and word checks only',
      },
      reviewEmpty: 'No items waiting for review in this scope.',
      activeAffected: 'Active rules affected:',
      ruleChars: 'Rule characters:',
      charDelta: 'Character delta:',
      bytesFreed: 'Disk bytes freed:',
      deferLabel: 'Defer until date',
      deferBtn: 'Defer',
      ignoreBtn: 'Ignore',
      mergeBtn: 'Review merge',
      mergeSubmit: 'Propose merge',
      mergeDraftLabel: 'Merged rule draft (kept on version conflict)',
      healthTitle: 'Memory Health',
      pingEngine: 'Ping engine now',
      pingOk: 'Engine answered in',
      pingFail: 'Engine did not respond.',
      modelState: 'Model state',
      modelFile: 'Model file',
      socketState: 'Engine socket',
      indexState: 'Vector index (read-only)',
      present: 'Present',
      missing: 'Missing',
      countsScope: 'Current scope counts',
      countsAll: 'Whole store counts',
      issuesTitle: 'Lesson issues in current scope',
      noIssues: 'No issues detected in this scope.',
      toolsTitle: 'Connected Tools',
      toolsNote: 'This check shows registration and installed skills. Start a new session in the tool to verify delivery.',
      colAgent: 'Agent',
      colState: 'State',
      colCaps: 'Capabilities',
      colFile: 'Settings file',
      colCmd: 'Preview command',
      toolStates: {
        connected: 'Connected',
        not_connected: 'Not connected',
        by_hand: 'Manual / changed',
        not_detected: 'Not detected locally',
      },
      hooksCap: 'Session hooks',
      skillsCap: 'Optional skills',
      noSkillsCap: 'CLI only',
      dataTitle: 'Settings & Data',
      configSummary: 'Effective settings',
      backupsTitle: 'Local backups',
      createBackup: 'Create backup',
      backupCreated: 'Created backup:',
      noBackups: 'No backups yet.',
      restoreBackupTerm: 'Restore (Terminal)',
      transferTitle: 'Export & Import preview',
      exportNote: 'Estimated non-deleted, non-rejected lessons, not a guaranteed export count:',
      transferLimits: 'Transfer is not a backup: it carries the rule and limited metadata, not evidence or full history. Redaction is not exhaustive; inspect the files. Terminal validates each row and reports actual results. Replace the example paths with a new export folder and an existing import folder.',
      importNote: 'Imports run in Terminal as proposals awaiting human approval:',
      privacyTitle: 'Privacy & storage',
      privacyBody: 'Lessons, settings, and backups stay on this machine. Injecting a lesson sends its text inside the agent provider context. The session URL is a secret: it may remain in Terminal scrollback and browser-opener arguments. Do not share or screenshot it; close the UI to invalidate it.',
      footerNote: 'Local only · no external assets · no analytics',
      refresh: 'Refresh',
      candidateKinds: {
        proposal: 'Proposal',
        merge: 'Proposed merge',
        due: 'Review due',
        duplicate: 'Duplicate',
        conflict: 'Potential conflict',
        similar: 'Similar wording',
        semantic: 'Similar meaning',
        incomplete: 'Incomplete file',
      },
      skillStates: {
        installed: 'Installed',
        edited: 'Edited (kept)',
        personal: 'Personal (untouched)',
        not_installed: 'Not installed',
        linked: 'Symlinked',
        missing: 'Missing',
        unreadable: 'Unreadable',
      },
    },
  };

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    let pendingValue;
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'value' && (tag === 'textarea' || tag === 'input' || tag === 'select')) pendingValue = String(value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
    }
    if (pendingValue !== undefined) node.value = pendingValue;
    return node;
  }

  function ltr(text, asCode = false) {
    return el(asCode ? 'code' : 'bdi', { class: 'ltr-token', dir: 'ltr', text });
  }

  function defaultDeferDate() {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  }

  function lineDiff(a, b) {
    const left = String(a || '').split('\n');
    const right = String(b || '').split('\n');
    const rows = [];
    const max = Math.max(left.length, right.length);
    for (let i = 0; i < max; i++) {
      const l = left[i];
      const r = right[i];
      if (l === r) rows.push({ kind: 'same', text: l ?? '' });
      else {
        if (l !== undefined && l !== '') rows.push({ kind: 'del', text: l });
        if (r !== undefined && r !== '') rows.push({ kind: 'add', text: r });
      }
    }
    return rows;
  }

  // Extract session token from URL fragment, save in tab-local sessionStorage, strip from address bar.
  function readSessionToken() {
    const hash = window.location.hash || '';
    const match = hash.match(/token=([^&]+)/);
    if (match) {
      const tok = decodeURIComponent(match[1]);
      try { window.sessionStorage.setItem('zakera_ui_token', tok); } catch {}
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return tok;
    }
    try { return window.sessionStorage.getItem('zakera_ui_token') || ''; } catch { return ''; }
  }

  const state = {
    token: readSessionToken(),
    lang: 'ar',
    theme: (() => { try { return window.sessionStorage.getItem('zakera_ui_theme') || ''; } catch { return ''; } })(),
    tab: 'library',
    scopes: ['global'],
    scope: 'global',
    includeGlobal: true,
    statusFilter: 'all',
    kindFilter: 'all',
    pinnedOnly: false,
    searchInput: '',
    query: '',
    lessonsData: null,
    lessonsError: '',
    selectedId: '',
    selectedDetail: null,
    detailError: '',
    diffBaseId: '',
    diffTargetId: '',
    showAddForm: false,
    draftAdd: { rule: '', scopeMode: 'current', kind: 'mistake', what_happened: '', root_cause: '', evidence: '', error_signature: '', topic_key: '' },
    redactionPreview: null,
    editDraft: null, // { id, scope, expectedRevision, text, error }
    pending: [],
    reviewData: null,
    reviewError: '',
    reviewSemantic: false,
    mergeDrafts: {}, // candidateKey -> { open, text, error }
    deferDates: {}, // candidateKey -> YYYY-MM-DD
    healthData: null,
    healthError: '',
    pingResult: null,
    toolsData: null,
    toolsError: '',
    dataView: null,
    dataError: '',
    backupNotice: '',
    offline: false,
    authFailed: false,
    closed: false,
    version: '',
    copyStatus: '',
  };

  const t = () => STRINGS[state.lang];

  function applyDocumentPrefs() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    const skip = document.getElementById('skip-link');
    if (skip) skip.textContent = t().skip;
    if (state.theme === 'dark' || state.theme === 'light') document.documentElement.dataset.theme = state.theme;
    else delete document.documentElement.dataset.theme;
  }

  async function api(path, options = {}) {
    if (!state.token) {
      state.authFailed = true;
      render();
      throw Error('unauthorized');
    }
    const headers = { 'X-Zakera-Token': state.token };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(path, {
        method: options.method || 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
      });
    } catch {
      state.offline = true;
      render();
      throw Error('offline');
    }
    state.offline = false;
    let payload = {};
    try { payload = await res.json(); } catch {}
    if (res.status === 403 && payload.error === 'unauthorized') {
      state.authFailed = true;
      render();
      throw Error('unauthorized');
    }
    return { status: res.status, ok: res.ok, data: payload };
  }

  function addPending(item) {
    const blocked = !item.command;
    const exists = state.pending.find((p) => p.kind === item.kind && p.id === item.id && p.scope === item.scope);
    if (exists) Object.assign(exists, item, { outcome: blocked ? 'blocked' : 'still_pending', checked: blocked });
    else state.pending.unshift({ ...item, outcome: blocked ? 'blocked' : 'still_pending', checked: blocked, key: `${item.kind}:${item.scope}:${item.id}:${Date.now()}` });
  }

  function requestError(res) {
    if (res.status === 409) return res.data.failure === 'STORE_BUSY' ? t().storeBusy : t().conflictKeepDraft;
    return res.data.reason || res.data.next || res.data.error || res.data.status || 'refused';
  }

  async function copyText(text, key) {
    try {
      await navigator.clipboard.writeText(text);
      state.copyStatus = key;
      render();
      setTimeout(() => { if (state.copyStatus === key) { state.copyStatus = ''; render(); } }, 1800);
    } catch {}
  }

  async function loadBootstrap() {
    const res = await api('/api/bootstrap');
    if (!res.ok) return;
    state.version = res.data.version || '';
    state.lang = res.data.defaultLang === 'en' ? 'en' : 'ar';
    state.scopes = Array.isArray(res.data.scopes) ? res.data.scopes : ['global'];
    state.scope = res.data.initialScope || 'global';
    applyDocumentPrefs();
    await loadLessons();
  }

  async function loadLessons() {
    state.lessonsError = '';
    const params = new URLSearchParams({
      scope: state.scope,
      includeGlobal: state.scope !== 'global' && state.includeGlobal ? '1' : '0',
      status: state.statusFilter,
      kind: state.kindFilter,
      pinned: state.pinnedOnly ? '1' : '0',
      q: state.query,
    });
    try {
      const res = await api(`/api/lessons?${params}`);
      if (!res.ok) { state.lessonsError = res.data.error || t().readErrorBanner; render(); return; }
      state.lessonsData = res.data;
      if (state.selectedId && !res.data.lessons.some((l) => l.id === state.selectedId)) {
        state.selectedId = '';
        state.selectedDetail = null;
      }
    } catch {}
    render();
  }

  async function loadDetail(id, scope = state.scope) {
    state.selectedId = id;
    state.detailError = '';
    try {
      const params = new URLSearchParams({ scope, id });
      const res = await api(`/api/lesson?${params}`);
      if (!res.ok) { state.detailError = res.data.error || 'not_found'; state.selectedDetail = null; render(); return; }
      state.selectedDetail = res.data;
      const hist = res.data.history || [];
      if (hist.length >= 2) {
        state.diffBaseId = hist[hist.length - 2].id;
        state.diffTargetId = hist[hist.length - 1].id;
      } else if (hist.length === 1) {
        state.diffBaseId = hist[0].id;
        state.diffTargetId = hist[0].id;
      }
    } catch {}
    render();
  }

  async function loadReview(useSemantic = state.reviewSemantic) {
    state.reviewError = '';
    state.reviewSemantic = useSemantic;
    const params = new URLSearchParams({ scope: state.scope, semantic: useSemantic ? '1' : '0' });
    try {
      const res = await api(`/api/review?${params}`);
      if (!res.ok) { state.reviewError = res.data.error || t().readErrorBanner; render(); return; }
      state.reviewData = res.data;
    } catch {}
    render();
  }

  async function loadHealth() {
    state.healthError = '';
    const params = new URLSearchParams({ scope: state.scope });
    try {
      const res = await api(`/api/health?${params}`);
      if (!res.ok) { state.healthError = res.data.error || t().readErrorBanner; render(); return; }
      state.healthData = res.data;
    } catch {}
    render();
  }

  async function loadTools() {
    state.toolsError = '';
    try {
      const res = await api('/api/tools');
      if (!res.ok) { state.toolsError = res.data.error || t().readErrorBanner; render(); return; }
      state.toolsData = res.data;
    } catch {}
    render();
  }

  async function loadData() {
    state.dataError = '';
    const params = new URLSearchParams({ scope: state.scope });
    try {
      const res = await api(`/api/data?${params}`);
      if (!res.ok) { state.dataError = res.data.error || t().readErrorBanner; render(); return; }
      state.dataView = res.data;
    } catch {}
    render();
  }

  async function loadActiveTab() {
    if (state.tab === 'library') await loadLessons();
    else if (state.tab === 'review') await loadReview(false);
    else if (state.tab === 'health') await loadHealth();
    else if (state.tab === 'tools') await loadTools();
    else if (state.tab === 'data') await loadData();
  }

  async function checkPending(item) {
    const params = new URLSearchParams({
      kind: item.kind,
      scope: item.scope || '',
      id: item.id || '',
      expectedRevision: item.expectedRevision || '',
      expectedStatus: item.expectedStatus || '',
    });
    try {
      const res = await api(`/api/pending-check?${params}`);
      if (!res.ok) return;
      item.outcome = res.data.outcome || 'conflict';
      item.expires = res.data.lesson?.expires || '';
      item.checked = true;
      await loadActiveTab();
      if (state.selectedId && state.tab === 'library') {
        const detailScope = state.selectedDetail?.lesson?.scope || item.scope;
        if (item.id === state.selectedId) {
          if (res.data.lesson) await loadDetail(state.selectedId, detailScope);
          else state.selectedDetail = null;
        } else if (detailScope === item.scope) {
          await loadDetail(state.selectedId, detailScope);
        }
      }
    } catch {}
    render();
  }

  async function previewRedaction() {
    try {
      const res = await api('/api/preview-redaction', { method: 'POST', body: state.draftAdd });
      if (res.ok) state.redactionPreview = res.data;
    } catch {}
    render();
  }

  async function submitProposal(event) {
    event.preventDefault();
    const scope = state.draftAdd.scopeMode === 'global' ? 'global' : state.scope;
    try {
      const res = await api('/api/lessons/propose', {
        method: 'POST',
        body: { ...state.draftAdd, scope },
      });
      if (!res.ok) {
        state.redactionPreview = { ...(state.redactionPreview || {}), submitError: requestError(res) };
        render();
        return;
      }
      const lesson = res.data.lesson;
      if (res.data.status === 'pending' && lesson) {
        addPending({
          kind: 'approve',
          scope: lesson.scope,
          id: lesson.id,
          expectedRevision: lesson.revision,
          expectedStatus: 'proposed',
          label: `${t().approveTerm}: ${lesson.id}`,
          command: res.data.terminalCommand,
          impact: `${lesson.scope} · v${lesson.version}`,
        });
      }
      state.draftAdd = { rule: '', scopeMode: 'current', kind: 'mistake', what_happened: '', root_cause: '', evidence: '', error_signature: '', topic_key: '' };
      state.redactionPreview = null;
      state.showAddForm = false;
      await loadLessons();
      if (lesson && (lesson.scope === state.scope || (state.includeGlobal && lesson.scope === 'global'))) {
        await loadDetail(lesson.id, lesson.scope);
      }
    } catch {}
  }

  async function submitEdit() {
    const draft = state.editDraft;
    if (!draft) return;
    try {
      const res = await api('/api/lessons/edit', {
        method: 'POST',
        body: { scope: draft.scope, id: draft.id, expectedRevision: draft.expectedRevision, rule: draft.text },
      });
      if (res.status === 409) {
        // Keep the user's draft intact on version conflict!
        draft.error = requestError(res);
        render();
        return;
      }
      if (!res.ok) {
        draft.error = requestError(res);
        render();
        return;
      }
      const proposed = res.data.lesson;
      state.editDraft = null;
      if (proposed) {
        addPending({
          kind: 'approve',
          scope: proposed.scope,
          id: proposed.id,
          expectedRevision: proposed.revision,
          expectedStatus: 'proposed',
          label: `${t().approveTerm}: ${proposed.id}`,
          command: res.data.terminalCommand,
          impact: `${proposed.scope} · v${proposed.version}`,
        });
      }
      await loadLessons();
      await loadDetail(draft.id, draft.scope);
    } catch {}
  }

  function renderPendingTray() {
    if (!state.pending.length) return null;
    const s = t();
    return el('section', { class: 'pending-tray', 'aria-live': 'polite', 'aria-label': s.pendingTitle },
      state.pending.map((item) => {
        const cls = item.outcome === 'confirmed' ? 'pending-card outcome-confirmed'
          : ['conflict', 'rejected', 'blocked', 'expired'].includes(item.outcome) ? 'pending-card outcome-conflict'
          : 'pending-card';
        return el('div', { class: cls },
          el('div', { class: 'pending-head' },
            el('span', {}, item.label),
            el('span', { class: 'badge' }, item.checked ? (s.outcomes[item.outcome] || s.pendingTitle) : s.pendingTitle),
          ),
          item.impact ? el('div', { class: 'muted' }, item.impact) : null,
          item.outcome === 'blocked' ? el('p', { class: 'muted' }, s.commandsBlocked) : null,
          item.outcome === 'expired' ? el('p', { class: 'muted' }, s.expiredProposal, item.expires ? ltr(item.expires) : null) : null,
          el('div', { class: 'pending-cmd-row' },
            el('code', {}, item.command),
            el('button', { type: 'button', class: 'btn btn-sm', disabled: !item.command, onclick: () => copyText(item.command, item.key) },
              state.copyStatus === item.key ? s.copied : s.copyCmd),
            el('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: !item.command, onclick: () => checkPending(item) }, s.pendingCheck),
            el('button', { type: 'button', class: 'btn btn-sm', onclick: () => { state.pending = state.pending.filter((p) => p.key !== item.key); render(); } }, s.dismiss),
          ),
        );
      }),
    );
  }

  function effectiveTheme() {
    if (state.theme === 'dark' || state.theme === 'light') return state.theme;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function renderTopbar() {
    const s = t();
    const isDark = effectiveTheme() === 'dark';
    return el('header', { class: 'topbar' },
      el('div', { class: 'brand' },
        el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'ز'),
        el('span', {}, state.lang === 'ar' ? 'ذاكرة · Zakera' : 'Zakera · ذاكرة'),
        el('span', { class: 'brand-sub' }, s.brandSub),
      ),
      el('div', { class: 'topbar-controls' },
        el('label', { for: 'scope-select', class: 'muted' }, s.scopeLabel),
        el('select', {
          id: 'scope-select',
          value: state.scope,
          onchange: async (e) => {
            state.scope = e.target.value;
            state.selectedId = '';
            state.selectedDetail = null;
            state.editDraft = null;
            state.reviewData = null;
            state.healthData = null;
            state.dataView = null;
            await loadActiveTab();
          },
        }, state.scopes.map((sc) => el('option', { value: sc, selected: sc === state.scope }, sc === 'global' ? s.global : sc))),
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          onclick: () => {
            state.lang = state.lang === 'ar' ? 'en' : 'ar';
            applyDocumentPrefs();
            render();
          },
        }, s.langSwitch),
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          onclick: () => {
            state.theme = effectiveTheme() === 'dark' ? 'light' : 'dark';
            try { window.sessionStorage.setItem('zakera_ui_theme', state.theme); } catch {}
            applyDocumentPrefs();
            render();
          },
        }, isDark ? s.themeLight : s.themeDark),
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-danger',
          onclick: async () => {
            try { await api('/api/shutdown', { method: 'POST', body: {} }); } catch {}
            state.closed = true;
            render();
          },
        }, s.closeUi),
      ),
    );
  }

  function renderNav() {
    const s = t();
    const reviewCount = state.reviewData?.candidates?.length || 0;
    const items = ['library', 'review', 'health', 'tools', 'data'];
    return el('nav', { class: 'nav-bar', 'aria-label': state.lang === 'ar' ? 'أقسام الواجهة' : 'Primary navigation' },
      items.map((id) => el('button', {
        type: 'button',
        class: 'nav-btn',
        'aria-current': state.tab === id ? 'page' : null,
        onclick: async () => {
          state.tab = id;
          render();
          await loadActiveTab();
        },
      },
        s.nav[id],
        id === 'review' && reviewCount > 0 ? el('span', { class: 'nav-count' }, String(reviewCount)) : null,
      )),
    );
  }

  function statusBadge(status) {
    const s = t();
    const cls = status === 'approved' ? 'badge badge-approved'
      : status === 'proposed' ? 'badge badge-proposed'
      : ['deleted', 'rejected'].includes(status) ? 'badge badge-deleted'
      : 'badge';
    return el('span', { class: cls }, s.statuses[status] || status);
  }

  function renderAddForm() {
    const s = t();
    const d = state.draftAdd;
    const preview = state.redactionPreview;
    return el('form', { class: 'card', onsubmit: submitProposal },
      el('h2', { class: 'card-title' }, s.addLessonBtn),
      el('p', { class: 'muted' }, s.proposePendingNote),
      el('div', { class: 'form-grid' },
        el('div', { class: 'field field-full' },
          el('label', { for: 'add-rule' }, s.ruleLabel),
          el('textarea', {
            id: 'add-rule',
            class: 'bidi-auto',
            required: true,
            value: d.rule,
            oninput: (e) => { d.rule = e.target.value; },
          }),
        ),
        el('div', { class: 'field' },
          el('label', { for: 'add-scope' }, s.scopeLabel),
          el('select', { id: 'add-scope', value: d.scopeMode, onchange: (e) => { d.scopeMode = e.target.value; } },
            el('option', { value: 'current', selected: d.scopeMode === 'current' }, state.scope === 'global' ? s.global : state.scope),
            state.scope !== 'global' ? el('option', { value: 'global', selected: d.scopeMode === 'global' }, s.global) : null,
          ),
        ),
        el('div', { class: 'field' },
          el('label', { for: 'add-kind' }, state.lang === 'ar' ? 'النوع' : 'Kind'),
          el('select', { id: 'add-kind', value: d.kind, onchange: (e) => { d.kind = e.target.value; } },
            Object.entries(s.kinds).map(([k, label]) => el('option', { value: k, selected: d.kind === k }, label)),
          ),
        ),
        el('div', { class: 'field field-full' },
          el('label', { for: 'add-what' }, s.whatLabel),
          el('input', { id: 'add-what', type: 'text', class: 'bidi-auto', value: d.what_happened, oninput: (e) => { d.what_happened = e.target.value; } }),
        ),
        el('div', { class: 'field' },
          el('label', { for: 'add-cause' }, s.causeLabel),
          el('input', { id: 'add-cause', type: 'text', class: 'bidi-auto', value: d.root_cause, oninput: (e) => { d.root_cause = e.target.value; } }),
        ),
        el('div', { class: 'field' },
          el('label', { for: 'add-evidence' }, s.evidenceLabel),
          el('input', { id: 'add-evidence', type: 'text', class: 'bidi-auto', value: d.evidence, oninput: (e) => { d.evidence = e.target.value; } }),
        ),
        el('div', { class: 'field' },
          el('label', { for: 'add-error' }, s.errorSigLabel),
          el('input', { id: 'add-error', type: 'text', class: 'ltr-token', value: d.error_signature, oninput: (e) => { d.error_signature = e.target.value; } }),
        ),
        el('div', { class: 'field' },
          el('label', { for: 'add-topic' }, s.topicLabel),
          el('input', { id: 'add-topic', type: 'text', class: 'ltr-token', value: d.topic_key, oninput: (e) => { d.topic_key = e.target.value; } }),
        ),
      ),
      preview ? el('div', { class: 'preview-box', 'aria-live': 'polite' },
        el('strong', {}, s.redactionPreviewTitle),
        preview.blocked ? el('div', { class: 'banner banner-err' }, s.unsafeSecret) : null,
        preview.ruleTooShort ? el('div', { class: 'muted' }, s.ruleTooShort) : null,
        preview.ruleTooLong ? el('div', { class: 'muted' }, `${s.ruleTooLong} (${preview.maxRule})`) : null,
        preview.submitError ? el('div', { class: 'banner banner-err' }, preview.submitError) : null,
        preview.preview ? el('div', { class: 'bidi-auto' }, preview.preview.rule || '-') : null,
      ) : null,
      el('div', { class: 'action-row' },
        el('button', { type: 'button', class: 'btn', onclick: previewRedaction }, s.previewBtn),
        el('button', { type: 'submit', class: 'btn btn-primary' }, s.proposeBtn),
        el('button', { type: 'button', class: 'btn', onclick: () => { state.showAddForm = false; state.redactionPreview = null; render(); } }, s.cancel),
      ),
    );
  }

  function renderMatchExplanation(match) {
    if (!match) return null;
    const s = t();
    const parts = [s.matchMethods[match.method] || match.method];
    if (match.similarity !== null && match.similarity !== undefined) {
      parts.push(`${s.similarityLabel} ${match.similarity}`);
    }
    if (match.matchedTerms && match.matchedTerms.length) {
      parts.push(match.matchedTerms.join(', '));
    }
    return el('div', { class: 'match-note bidi-auto' }, parts.join(' · '));
  }

  function renderDetail() {
    const s = t();
    if (state.detailError) {
      return el('div', { class: 'card' }, el('div', { class: 'banner banner-err' }, s.readErrorBanner));
    }
    if (!state.selectedDetail) {
      return el('div', { class: 'card' }, el('p', { class: 'muted' }, s.selectHint));
    }
    const { lesson, history, terminalCommands } = state.selectedDetail;
    const listMatch = state.lessonsData?.lessons?.find((l) => l.id === lesson.id && l.scope === lesson.scope)?.match;
    const baseVer = history.find((h) => h.id === state.diffBaseId) || history[0];
    const targetVer = history.find((h) => h.id === state.diffTargetId) || history[history.length - 1];
    const diffText = (v) => [v.rule, v.what_happened, v.root_cause, v.evidence, v.error_signature].filter(Boolean).join('\n');
    const diffRows = baseVer && targetVer ? lineDiff(diffText(baseVer), diffText(targetVer)) : [];
    const hasDiff = diffRows.some((r) => r.kind !== 'same');

    const queueTerminal = (kind, label, command) => {
      addPending({
        kind,
        scope: lesson.scope,
        id: lesson.id,
        expectedRevision: lesson.revision,
        expectedStatus: lesson.status,
        label,
        command,
        impact: `${lesson.scope} · ${lesson.id} · v${lesson.version}`,
      });
      render();
    };

    return el('article', { class: 'card' },
      el('div', { class: 'action-row' },
        el('button', { type: 'button', class: 'btn btn-sm only-mobile', onclick: () => { state.selectedId = ''; state.selectedDetail = null; render(); } }, s.backToList),
      ),
      el('div', { class: 'badges' },
        ltr(lesson.id, true),
        el('span', { class: 'badge badge-scope' }, lesson.scope === 'global' ? s.global : lesson.scope),
        el('span', { class: 'badge' }, ltr(`v${lesson.version}`)),
        statusBadge(lesson.status),
        el('span', { class: 'badge' }, s.kinds[lesson.kind] || lesson.kind),
        lesson.pinned ? el('span', { class: 'badge badge-pinned' }, s.pin) : null,
      ),
      el('h2', { class: 'card-title bidi-auto' }, lesson.rule),
      renderMatchExplanation(listMatch),
      el('div', { class: 'detail-grid' },
        el('div', {}, el('div', { class: 'kv-label' }, s.languageLabel), el('div', { class: 'kv-val' }, lesson.language || s.unknownLang)),
        el('div', {}, el('div', { class: 'kv-label' }, s.sourceLabel), el('div', { class: 'kv-val' }, lesson.source ? el('bdi', {}, lesson.source) : '-')),
        el('div', {}, el('div', { class: 'kv-label' }, s.seenCount), el('div', { class: 'kv-val' }, ltr(String(lesson.seen_count)))),
        lesson.topic_key ? el('div', {}, el('div', { class: 'kv-label' }, s.topicLabel), el('div', { class: 'kv-val' }, ltr(lesson.topic_key))) : null,
      ),
      lesson.what_happened ? el('div', { class: 'detail-section' }, el('div', { class: 'kv-label' }, s.whatLabel), el('div', { class: 'bidi-auto' }, lesson.what_happened)) : null,
      lesson.root_cause ? el('div', { class: 'detail-section' }, el('div', { class: 'kv-label' }, s.causeLabel), el('div', { class: 'bidi-auto' }, lesson.root_cause)) : null,
      lesson.evidence ? el('div', { class: 'detail-section' }, el('div', { class: 'kv-label' }, s.evidenceLabel), el('div', { class: 'bidi-auto' }, lesson.evidence)) : null,
      lesson.error_signature ? el('div', { class: 'detail-section' }, el('div', { class: 'kv-label' }, s.errorSigLabel), ltr(lesson.error_signature, true)) : null,
      el('div', { class: 'detail-section' },
        el('div', { class: 'kv-label' }, s.datesLabel),
        el('div', { class: 'detail-grid' },
          lesson.created ? el('div', {}, el('span', { class: 'muted' }, `${s.created}: `), ltr(lesson.created)) : null,
          lesson.updated ? el('div', {}, el('span', { class: 'muted' }, `${s.updated}: `), ltr(lesson.updated)) : null,
          lesson.approved_at ? el('div', {}, el('span', { class: 'muted' }, `${s.approvedAt}: `), ltr(lesson.approved_at)) : null,
          lesson.rejected_at ? el('div', {}, el('span', { class: 'muted' }, `${s.rejectedAt}: `), ltr(lesson.rejected_at)) : null,
          lesson.expires ? el('div', {}, el('span', { class: 'muted' }, `${s.expires}: `), ltr(lesson.expires)) : null,
          lesson.review_after ? el('div', {}, el('span', { class: 'muted' }, `${s.reviewAfter}: `), ltr(lesson.review_after)) : null,
        ),
      ),
      state.editDraft && state.editDraft.id === lesson.id ? el('div', { class: 'detail-section' },
        el('label', { for: 'edit-rule', class: 'kv-label' }, s.edit),
        el('textarea', {
          id: 'edit-rule',
          class: 'bidi-auto',
          value: state.editDraft.text,
          oninput: (e) => { state.editDraft.text = e.target.value; },
        }),
        state.editDraft.error ? el('div', { class: 'banner banner-err' },
          el('span', {}, state.editDraft.error),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
            const keptText = state.editDraft.text;
            await loadDetail(lesson.id, lesson.scope);
            if (state.selectedDetail?.lesson) {
              state.editDraft = { id: state.selectedDetail.lesson.id, scope: state.selectedDetail.lesson.scope, expectedRevision: state.selectedDetail.lesson.revision, text: keptText, error: '' };
              render();
            }
          } }, s.reloadLatest),
        ) : null,
        el('div', { class: 'action-row' },
          el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: submitEdit }, s.saveEdit),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: () => { state.editDraft = null; render(); } }, s.cancel),
        ),
      ) : null,
      el('div', { class: 'detail-section' },
        el('div', { class: 'kv-label' }, s.actions),
        lesson.status === 'expired' && lesson.rawStatus === 'proposed' ? el('p', { class: 'muted' }, s.expiredProposal, ' ', ltr(lesson.expires)) : null,
        state.selectedDetail.commandsBlocked ? el('p', { class: 'muted' }, s.commandsBlocked) : el('div', { class: 'action-row' },
          lesson.rawStatus === 'proposed' ? el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => queueTerminal('approve', `${s.approveTerm}: ${lesson.id}`, terminalCommands.approve) }, s.approveTerm) : null,
          lesson.rawStatus === 'proposed' ? el('button', { type: 'button', class: 'btn btn-danger btn-sm', onclick: () => queueTerminal('reject', `${s.rejectTerm}: ${lesson.id}`, terminalCommands.reject) }, s.rejectTerm) : null,
          lesson.status === 'approved' ? el('button', { type: 'button', class: 'btn btn-sm', onclick: () => { state.editDraft = { id: lesson.id, scope: lesson.scope, expectedRevision: lesson.revision, text: lesson.rule, error: '' }; render(); } }, s.edit) : null,
          lesson.status === 'approved' ? el('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
            try {
              const res = await api('/api/lessons/pin', { method: 'POST', body: { scope: lesson.scope, id: lesson.id, expectedRevision: lesson.revision, pinned: !lesson.pinned } });
              if (res.ok) { await loadLessons(); await loadDetail(lesson.id, lesson.scope); }
              else { state.detailError = res.data.status || 'conflict'; render(); }
            } catch {}
          } }, lesson.pinned ? s.unpin : s.pin) : null,
          lesson.status === 'approved' ? el('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
            try {
              const res = await api('/api/lessons/archive', { method: 'POST', body: { scope: lesson.scope, id: lesson.id, expectedRevision: lesson.revision } });
              if (res.ok) { await loadLessons(); await loadDetail(lesson.id, lesson.scope); }
              else { state.detailError = res.data.status || 'conflict'; render(); }
            } catch {}
          } }, s.archive) : null,
          ['approved', 'archived'].includes(lesson.status) ? el('button', { type: 'button', class: 'btn btn-warn btn-sm', onclick: () => queueTerminal('forget', `${s.forget}: ${lesson.id}`, terminalCommands.forget) }, s.forget) : null,
          ['archived', 'deleted'].includes(lesson.status) ? el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => queueTerminal('restore', `${s.restore}: ${lesson.id}`, terminalCommands.restore) }, s.restore) : null,
          lesson.status === 'deleted' ? el('button', { type: 'button', class: 'btn btn-danger btn-sm', onclick: () => queueTerminal('purge', `${s.purge}: ${lesson.id}`, terminalCommands.purge) }, s.purge) : null,
        ),
        ['archived', 'deleted'].includes(lesson.status) ? el('p', { class: 'muted' }, s.restoreVsPurge) : null,
      ),
      el('div', { class: 'detail-section' },
        el('div', { class: 'kv-label' }, s.historyTitle),
        el('div', { class: 'history-list' },
          history.map((item) => el('div', { class: 'history-item' },
            el('div', {},
              el('div', { class: 'badges' },
                ltr(`v${item.version}`),
                ltr(item.id, true),
                statusBadge(item.status),
              ),
              el('div', { class: 'bidi-auto muted' }, item.rule),
            ),
            lesson.status === 'approved' && item.status === 'superseded' ? el('button', {
              type: 'button',
              class: 'btn btn-sm',
              onclick: async () => {
                try {
                  const res = await api('/api/lessons/revert', {
                    method: 'POST',
                    body: { scope: lesson.scope, id: lesson.id, expectedRevision: lesson.revision, version: item.version, from: item.id, fromRevision: item.revision },
                  });
                  if (!res.ok) { state.detailError = res.data.status || res.data.error; render(); return; }
                  if (res.ok && res.data.lesson) {
                    addPending({
                      kind: 'approve',
                      scope: res.data.lesson.scope,
                      id: res.data.lesson.id,
                      expectedRevision: res.data.lesson.revision,
                      expectedStatus: 'proposed',
                      label: `${s.approveTerm}: ${res.data.lesson.id}`,
                      command: res.data.terminalCommand,
                      impact: `${res.data.lesson.scope} · v${res.data.lesson.version}`,
                    });
                    await loadLessons();
                    render();
                  }
                } catch {}
              },
            }, s.revert) : null,
          )),
        ),
      ),
      history.length >= 2 ? el('div', { class: 'detail-section' },
        el('div', { class: 'kv-label' }, s.diffTitle),
        el('div', { class: 'diff-controls' },
          el('label', { for: 'diff-base', class: 'muted' }, s.diffBase),
          el('select', { id: 'diff-base', value: baseVer.id, onchange: (e) => { state.diffBaseId = e.target.value; render(); } },
            history.map((h) => el('option', { value: h.id, selected: h.id === baseVer.id }, `v${h.version} (${h.id})`)),
          ),
          el('label', { for: 'diff-target', class: 'muted' }, s.diffTarget),
          el('select', { id: 'diff-target', value: targetVer.id, onchange: (e) => { state.diffTargetId = e.target.value; render(); } },
            history.map((h) => el('option', { value: h.id, selected: h.id === targetVer.id }, `v${h.version} (${h.id})`)),
          ),
        ),
        hasDiff ? el('div', { class: 'diff-box' },
          diffRows.map((row) => el('div', {
            class: `diff-row bidi-auto ${row.kind === 'add' ? 'diff-add' : row.kind === 'del' ? 'diff-del' : 'diff-same'}`,
          }, `${row.kind === 'add' ? '+ ' : row.kind === 'del' ? '- ' : '  '}${row.text}`)),
        ) : el('p', { class: 'muted' }, s.diffNone),
      ) : null,
    );
  }

  function renderLibrary() {
    const s = t();
    const data = state.lessonsData;
    const rows = data?.lessons || [];
    const semState = data?.meaning || 'not_used';
    return el('div', { class: 'stack' },
      el('div', { class: 'card' },
        el('form', {
          class: 'toolbar',
          onsubmit: async (e) => { e.preventDefault(); state.query = state.searchInput.trim(); await loadLessons(); },
        },
          el('input', {
            type: 'search',
            class: 'search-input bidi-auto',
            placeholder: s.searchPlaceholder,
            'aria-label': s.searchPlaceholder,
            value: state.searchInput,
            oninput: (e) => { state.searchInput = e.target.value; },
          }),
          el('button', { type: 'submit', class: 'btn btn-primary' }, s.searchBtn),
          state.query ? el('button', { type: 'button', class: 'btn', onclick: async () => { state.searchInput = ''; state.query = ''; await loadLessons(); } }, s.clearBtn) : null,
          el('button', { type: 'button', class: 'btn', onclick: () => { state.showAddForm = !state.showAddForm; render(); } }, state.showAddForm ? s.hideForm : s.addLessonBtn),
        ),
        el('div', { class: 'toolbar' },
          el('select', { 'aria-label': state.lang === 'ar' ? 'تصفية حسب الحالة' : 'Status filter', value: state.statusFilter, onchange: async (e) => { state.statusFilter = e.target.value; await loadLessons(); } },
            el('option', { value: 'all', selected: state.statusFilter === 'all' }, s.statusAll),
            ['approved', 'proposed', 'archived', 'superseded', 'expired', 'rejected', 'deleted'].map((st) =>
              el('option', { value: st, selected: state.statusFilter === st }, s.statuses[st] || st)),
          ),
          el('select', { 'aria-label': state.lang === 'ar' ? 'تصفية حسب النوع' : 'Kind filter', value: state.kindFilter, onchange: async (e) => { state.kindFilter = e.target.value; await loadLessons(); } },
            el('option', { value: 'all', selected: state.kindFilter === 'all' }, s.kindAll),
            Object.entries(s.kinds).map(([k, label]) => el('option', { value: k, selected: state.kindFilter === k }, label)),
          ),
          el('label', { class: 'inline-check' },
            el('input', { type: 'checkbox', checked: state.pinnedOnly, onchange: async (e) => { state.pinnedOnly = e.target.checked; await loadLessons(); } }),
            s.pinnedOnly,
          ),
          state.scope !== 'global' ? el('label', { class: 'inline-check' },
            el('input', { type: 'checkbox', checked: state.includeGlobal, onchange: async (e) => { state.includeGlobal = e.target.checked; await loadLessons(); } }),
            s.includeGlobal,
          ) : null,
        ),
        state.lessonsError ? el('div', { class: 'banner banner-err' },
          el('span', {}, s.readErrorBanner),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: loadLessons }, s.retry),
        ) : null,
        !state.lessonsError && (semState === 'down' || data?.semantic?.mode === 'socket_missing' || data?.semantic?.mode === 'model_missing')
          ? el('div', { class: 'banner banner-warn' }, s.modelDownBanner)
          : (!state.lessonsError && (semState === 'off' || data?.semantic?.mode === 'off'))
          ? el('div', { class: 'banner banner-info' }, s.modelOffBanner)
          : null,
      ),
      state.showAddForm ? renderAddForm() : null,
      data?.emptyStore && !state.query && !state.showAddForm ? el('div', { class: 'empty-state' },
        el('h2', { class: 'card-title' }, s.emptyTitle),
        el('p', { class: 'muted' }, s.emptyBody),
        el('div', { class: 'example-card' },
          el('div', { class: 'kv-label' }, s.emptyExampleLabel),
          el('div', { class: 'lesson-rule bidi-auto' }, s.emptyExampleRule),
          el('div', { class: 'muted bidi-auto' }, s.emptyExampleWhat),
        ),
        el('button', { type: 'button', class: 'btn btn-primary', onclick: () => {
          state.draftAdd = { ...state.draftAdd, rule: s.emptyExampleRule, what_happened: s.emptyExampleWhat, kind: 'mistake' };
          state.showAddForm = true;
          render();
        } }, s.useExample),
      ) : el('div', { class: 'library-grid' },
        el('section', { class: 'lesson-list', 'aria-label': s.nav.library },
          rows.length === 0 && !data?.emptyStore && !state.lessonsError
            ? el('div', { class: 'card muted' }, s.noResults)
            : rows.map((lesson) => el('button', {
                type: 'button',
                class: 'lesson-item',
                'aria-pressed': state.selectedId === lesson.id ? 'true' : 'false',
                onclick: () => loadDetail(lesson.id, lesson.scope),
              },
                el('div', { class: 'badges' },
                  ltr(lesson.id, true),
                  el('span', { class: 'badge badge-scope' }, lesson.scope === 'global' ? s.global : lesson.scope),
                  el('span', { class: 'badge' }, ltr(`v${lesson.version}`)),
                  statusBadge(lesson.status),
                  lesson.pinned ? el('span', { class: 'badge badge-pinned' }, s.pin) : null,
                ),
                el('div', { class: 'lesson-rule bidi-auto' }, lesson.rule),
                el('div', { class: 'muted' }, `${s.languageLabel} ${lesson.language || s.unknownLang}`),
                renderMatchExplanation(lesson.match),
              )),
        ),
        renderDetail(),
      ),
    );
  }

  function renderReview() {
    const s = t();
    const data = state.reviewData;
    const candidates = data?.candidates || [];
    return el('div', { class: 'stack' },
      el('div', { class: 'card' },
        el('div', { class: 'toolbar' },
          el('h2', { class: 'card-title' }, `${s.reviewTitle} · ${state.scope === 'global' ? s.global : state.scope}`),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: () => loadReview(false) }, s.refresh),
          el('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => loadReview(true) }, s.runSemanticScan),
        ),
        el('p', { class: 'muted' }, s.reviewReadOnlyNote),
        data ? el('div', { class: `banner ${data.semantic === 'unavailable' ? 'banner-warn' : 'banner-info'}` },
          s.semanticStatus[data.semantic] || data.semantic,
        ) : null,
        state.reviewError ? el('div', { class: 'banner banner-err' },
          el('span', {}, s.readErrorBanner),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: () => loadReview(false) }, s.retry),
        ) : null,
      ),
      candidates.length === 0 && !state.reviewError
        ? el('div', { class: 'card muted' }, s.reviewEmpty)
        : candidates.map((cand) => {
          const mergeState = state.mergeDrafts[cand.key] || { open: false, text: cand.sources?.[0]?.rule || '', error: '' };
          const deferDate = state.deferDates[cand.key] || defaultDeferDate();
          return el('article', { class: 'card stack' },
            el('div', { class: 'badges' },
              el('span', { class: 'badge badge-proposed' }, s.candidateKinds[cand.kind] || cand.kind),
              el('span', { class: 'badge badge-scope' }, cand.scope),
              ltr(cand.key.slice(0, 10), true),
            ),
            el('div', { class: 'bidi-auto' }, cand.reason),
            el('div', { class: 'muted' },
              `${s.activeAffected} ${cand.active_affected} · ${s.ruleChars} ${cand.active_chars} · ${s.bytesFreed} ${cand.disk_bytes_freed || 0}`
              + (cand.character_delta !== undefined ? ` · ${s.charDelta} ${cand.character_delta}` : ''),
            ),
            cand.commandsBlocked ? el('p', { class: 'muted' }, s.commandsBlocked) : null,
            (cand.sources || []).map((src) => el('div', { class: 'preview-box' },
              src.lesson_status === 'expired' && ['proposal', 'merge'].includes(cand.kind) ? el('p', {}, s.expiredProposal, ' ', ltr(src.expires)) : null,
              el('div', { class: 'badges' },
                ltr(src.id || '-', true),
                el('span', { class: 'badge' }, ltr(`v${src.version || 1}`)),
                statusBadge(src.lesson_status || 'incomplete'),
                src.negated ? el('span', { class: 'badge badge-conflict' }, state.lang === 'ar' ? 'نفي' : 'Negation') : null,
                src.numbers && src.numbers.length ? el('span', { class: 'badge' }, ltr(src.numbers.join(', '))) : null,
              ),
              el('div', { class: 'bidi-auto' }, src.rule || '-'),
            )),
            cand.kind === 'merge' ? el('div', {}, s.mergeOriginals,
              (cand.originals || []).map(src => el('p', { class: 'bidi-auto' }, src.rule)),
              cand.incomplete_merge ? el('p', {}, s.mergeIncomplete) : null) : null,
            el('div', { class: 'action-row' },
              !cand.incomplete_merge && cand.choices.includes('approve') && cand.terminalCommands?.approve ? el('button', {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                onclick: () => {
                  addPending({
                    kind: 'approve',
                    scope: cand.scope,
                    id: cand.sources[0].id,
                    expectedRevision: cand.expectedRevision || '',
                    expectedStatus: 'proposed',
                    label: `${s.approveTerm}: ${cand.sources[0].id}`,
                    command: cand.terminalCommands.approve,
                    impact: `${cand.scope} · ${cand.active_affected} affected`,
                  });
                  render();
                },
              }, s.approveTerm) : null,
              cand.choices.includes('reject') && cand.terminalCommands?.reject ? el('button', {
                type: 'button',
                class: 'btn btn-danger btn-sm',
                onclick: () => {
                  addPending({
                    kind: 'reject',
                    scope: cand.scope,
                    id: cand.sources[0].id,
                    expectedRevision: cand.expectedRevision || '',
                    expectedStatus: 'proposed',
                    label: `${s.rejectTerm}: ${cand.sources[0].id}`,
                    command: cand.terminalCommands.reject,
                    impact: `${cand.scope}`,
                  });
                  render();
                },
              }, s.rejectTerm) : null,
              el('input', {
                type: 'date',
                value: deferDate,
                'aria-label': s.deferLabel,
                onchange: (e) => { state.deferDates[cand.key] = e.target.value; },
              }),
              el('button', {
                type: 'button',
                class: 'btn btn-sm',
                onclick: async () => {
                  try {
                    const res = await api('/api/review/defer', { method: 'POST', body: { scope: cand.scope, key: cand.key, until: state.deferDates[cand.key] || deferDate, semantic: state.reviewSemantic } });
                    if (res.ok) await loadReview(state.reviewSemantic);
                    else { state.reviewError = res.data.next || res.data.status; render(); }
                  } catch {}
                },
              }, s.deferBtn),
              el('button', {
                type: 'button',
                class: 'btn btn-sm',
                onclick: async () => {
                  try {
                    const res = await api('/api/review/ignore', { method: 'POST', body: { scope: cand.scope, key: cand.key, semantic: state.reviewSemantic } });
                    if (res.ok) await loadReview(state.reviewSemantic);
                    else { state.reviewError = res.data.next || res.data.status; render(); }
                  } catch {}
                },
              }, s.ignoreBtn),
              cand.choices.includes('merge') ? el('button', {
                type: 'button',
                class: 'btn btn-sm',
                onclick: () => { state.mergeDrafts[cand.key] = { ...mergeState, open: !mergeState.open }; render(); },
              }, s.mergeBtn) : null,
            ),
            mergeState.open ? el('div', { class: 'detail-section stack' },
              el('label', { class: 'kv-label' }, s.mergeDraftLabel),
              el('textarea', {
                class: 'bidi-auto',
                value: mergeState.text,
                oninput: (e) => { state.mergeDrafts[cand.key] = { ...mergeState, text: e.target.value }; },
              }),
              mergeState.error ? el('div', { class: 'banner banner-err' }, mergeState.error) : null,
              el('div', { class: 'action-row' },
                el('button', {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onclick: async () => {
                    try {
                      const draft = state.mergeDrafts[cand.key] || mergeState;
                      const res = await api('/api/review/merge', { method: 'POST', body: { scope: cand.scope, key: cand.key, rule: draft.text, semantic: state.reviewSemantic } });
                      if (res.status === 409) {
                        state.mergeDrafts[cand.key] = { ...draft, error: requestError(res) };
                        render();
                        return;
                      }
                      if (!res.ok) {
                        state.mergeDrafts[cand.key] = { ...draft, error: res.data.next || res.data.status || 'refused' };
                        render();
                        return;
                      }
                      delete state.mergeDrafts[cand.key];
                      if (res.data.id) {
                        addPending({
                          kind: 'approve',
                          scope: cand.scope,
                          id: res.data.id,
                          expectedStatus: 'proposed',
                          label: `${s.approveTerm}: ${res.data.id}`,
                          command: res.data.terminalCommand,
                          impact: `${cand.scope} · ${s.activeAffected} ${res.data.active_affected}`,
                        });
                      }
                      await loadReview(state.reviewSemantic);
                    } catch {}
                  },
                }, s.mergeSubmit),
              ),
            ) : null,
          );
        }),
    );
  }

  function renderHealth() {
    const s = t();
    const h = state.healthData;
    return el('div', { class: 'stack' },
      el('div', { class: 'card' },
        el('div', { class: 'toolbar' },
          el('h2', { class: 'card-title' }, s.healthTitle),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: loadHealth }, s.refresh),
          el('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: async () => {
            try {
              const res = await api('/api/health/ping', { method: 'POST', body: {} });
              if (res.ok) { state.pingResult = res.data; render(); }
            } catch {}
          } }, s.pingEngine),
        ),
        state.healthError ? el('div', { class: 'banner banner-err' }, state.healthError) : null,
        state.pingResult ? el('div', { class: `banner ${state.pingResult.ok ? 'banner-ok' : 'banner-warn'}` },
          state.pingResult.ok ? `${s.pingOk} ${state.pingResult.ms} ms` : s.pingFail,
        ) : null,
        h ? el('div', { class: 'two-col' },
          el('div', { class: 'preview-box' },
            el('div', { class: 'kv-label' }, s.modelState),
            el('div', { class: 'kv-val' }, ltr(h.semantic.mode)),
            h.semantic.model ? el('div', { class: 'muted' }, ltr(h.semantic.model)) : null,
            el('div', { class: 'muted' }, `${s.modelFile}: ${h.semantic.modelPresent ? s.present : s.missing}`),
            el('div', { class: 'muted' }, `${s.socketState}: ${h.semantic.socketPresent ? s.present : s.missing}`),
          ),
          el('div', { class: 'preview-box' },
            el('div', { class: 'kv-label' }, s.indexState),
            el('div', { class: 'kv-val' }, h.index.exists ? ltr(`${h.index.indexed} / ${h.index.approvedTotal}`) : s.missing),
            h.index.error ? el('div', { class: 'muted' }, h.index.error) : null,
          ),
        ) : null,
      ),
      h ? el('div', { class: 'two-col' },
        el('div', { class: 'card' },
          el('h3', { class: 'card-title' }, `${s.countsScope} (${state.scope})`),
          el('div', { class: 'data-table-wrap' },
            el('table', { class: 'data-table' },
              el('tbody', {}, Object.entries(h.scopeCounts).map(([k, v]) => el('tr', {}, el('th', {}, s.statuses[k] || k), el('td', {}, ltr(String(v)))))),
            ),
          ),
        ),
        el('div', { class: 'card' },
          el('h3', { class: 'card-title' }, s.countsAll),
          el('div', { class: 'data-table-wrap' },
            el('table', { class: 'data-table' },
              el('tbody', {}, Object.entries(h.totalCounts).map(([k, v]) => el('tr', {}, el('th', {}, s.statuses[k] || k), el('td', {}, ltr(String(v)))))),
            ),
          ),
        ),
      ) : null,
      h ? el('div', { class: 'card' },
        el('h3', { class: 'card-title' }, s.issuesTitle),
        h.issues.length === 0 ? el('p', { class: 'muted' }, s.noIssues) : el('ul', {},
          h.issues.map((issue) => el('li', { class: 'bidi-auto' }, `${s.candidateKinds[issue.kind] || issue.kind}: ${issue.reason}`)),
        ),
      ) : null,
    );
  }

  function renderTools() {
    const s = t();
    const d = state.toolsData;
    return el('div', { class: 'stack' },
      el('div', { class: 'card' },
        el('div', { class: 'toolbar' },
          el('h2', { class: 'card-title' }, s.toolsTitle),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: loadTools }, s.refresh),
        ),
        el('p', { class: 'muted' }, s.toolsNote),
        state.toolsError ? el('div', { class: 'banner banner-err' }, state.toolsError) : null,
        d?.skillsError ? el('div', { class: 'banner banner-warn' }, d.skillsError) : null,
        d ? el('div', { class: 'data-table-wrap' },
          el('table', { class: 'data-table' },
            el('thead', {}, el('tr', {},
              el('th', {}, s.colAgent),
              el('th', {}, s.colState),
              el('th', {}, s.colCaps),
              el('th', {}, s.colFile),
              el('th', {}, s.colCmd),
            )),
            el('tbody', {}, d.agents.map((agent) => el('tr', {},
              el('td', {}, el('strong', {}, agent.title)),
              el('td', {}, el('span', { class: `badge ${agent.state === 'connected' ? 'badge-approved' : agent.state === 'by_hand' ? 'badge-conflict' : ''}` }, s.toolStates[agent.state] || agent.state), agent.reason ? el('div', { class: 'muted' }, agent.reason) : null),
              el('td', {},
                el('div', {}, s.hooksCap),
                el('div', { class: 'muted' }, agent.skillsSupported ? s.skillsCap : s.noSkillsCap),
                agent.skills?.length ? el('div', { class: 'badges' },
                  agent.skills.map((sk) => el('span', { class: 'badge' }, `${sk.skill}: ${s.skillStates[sk.state] || sk.state}`)),
                ) : null,
              ),
              el('td', {}, ltr(agent.file, true)),
              el('td', {}, ltr(agent.state === 'connected' ? agent.commands.disconnect : agent.commands.connect, true)),
            ))),
          ),
        ) : null,
      ),
    );
  }

  function renderData() {
    const s = t();
    const d = state.dataView;
    return el('div', { class: 'stack' },
      el('div', { class: 'card' },
        el('div', { class: 'toolbar' },
          el('h2', { class: 'card-title' }, s.dataTitle),
          el('button', { type: 'button', class: 'btn btn-sm', onclick: loadData }, s.refresh),
        ),
        state.dataError ? el('div', { class: 'banner banner-err' }, state.dataError) : null,
        d?.configError ? el('div', { class: 'banner banner-err' }, d.configError) : null,
        d?.config ? el('div', { class: 'detail-grid' },
          el('div', {}, el('div', { class: 'kv-label' }, 'config.json'), ltr(d.config.configFile, true)),
          el('div', {}, el('div', { class: 'kv-label' }, 'lessons'), ltr(d.config.lessonsDir, true)),
          el('div', {}, el('div', { class: 'kv-label' }, 'model'), ltr(d.config.semanticEnabled ? d.config.model : 'off')),
          el('div', {}, el('div', { class: 'kv-label' }, 'min_score_search'), ltr(String(d.config.minScoreSearch))),
          el('div', {}, el('div', { class: 'kv-label' }, 'adaptive'), ltr(String(d.config.adaptiveLookup))),
          el('div', {}, el('div', { class: 'kv-label' }, 'expiry_days'), ltr(String(d.config.expiryDays ?? 'null'))),
        ) : null,
      ),
      d ? el('div', { class: 'two-col' },
        el('div', { class: 'card stack' },
          el('h3', { class: 'card-title' }, s.backupsTitle),
          el('div', { class: 'action-row' },
            el('button', {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              onclick: async () => {
                try {
                  const res = await api('/api/data/backup', { method: 'POST', body: {} });
                  if (res.ok) { state.backupNotice = `${s.backupCreated} ${res.data.backup}`; await loadData(); }
                  else { state.dataError = res.data.next || res.data.status; render(); }
                } catch {}
              },
            }, s.createBackup),
          ),
          state.backupNotice ? el('div', { class: 'banner banner-ok' }, ltr(state.backupNotice)) : null,
          d.backups.backups.length === 0 ? el('p', { class: 'muted' }, s.noBackups) : el('div', { class: 'history-list' },
            d.backups.backups.map((bk) => el('div', { class: 'history-item' },
              el('div', {},
                ltr(bk.id, true),
                el('div', { class: 'muted' }, `${bk.count ?? '?'} · ${bk.bytes} bytes · ${bk.createdAt}`),
              ),
              el('button', {
                type: 'button',
                class: 'btn btn-warn btn-sm',
                onclick: () => {
                  addPending({
                    kind: 'backup-restore',
                    scope: state.scope,
                    id: bk.id,
                    label: `${s.restoreBackupTerm}: ${bk.id}`,
                    command: bk.terminalCommand,
                    impact: `${bk.count ?? '?'} lessons`,
                  });
                  render();
                },
              }, s.restoreBackupTerm),
            )),
          ),
        ),
        el('div', { class: 'card stack' },
          el('h3', { class: 'card-title' }, s.transferTitle),
          el('p', { class: 'muted' }, s.transferLimits),
          el('div', {},
            el('p', { class: 'muted' }, `${s.exportNote} ${d.exportPreview.count}`),
            ltr(d.exportPreview.command, true),
          ),
          el('div', {},
            el('p', { class: 'muted' }, s.importNote),
            ltr(d.importPreview.command, true),
          ),
          el('div', { class: 'detail-section' },
            el('div', { class: 'kv-label' }, s.privacyTitle),
            el('p', { class: 'muted' }, s.privacyBody),
          ),
        ),
      ) : null,
    );
  }

  function render() {
    applyDocumentPrefs();
    const root = document.getElementById('app');
    if (!root) return;
    root.textContent = '';
    const s = t();

    if (state.closed) {
      root.appendChild(el('main', { id: 'main-content', class: 'main-wrap' },
        el('div', { class: 'card' }, el('h1', { class: 'card-title' }, 'Zakera'), el('p', {}, s.closedMsg)),
      ));
      return;
    }

    root.appendChild(renderTopbar());
    root.appendChild(renderNav());

    const main = el('main', { id: 'main-content', class: 'main-wrap' });
    if (state.authFailed) main.appendChild(el('div', { class: 'banner banner-err' }, s.authError));
    if (state.offline) main.appendChild(el('div', { class: 'banner banner-err' }, s.offlineMsg));
    const tray = renderPendingTray();
    if (tray) main.appendChild(tray);

    if (state.tab === 'library') main.appendChild(renderLibrary());
    else if (state.tab === 'review') main.appendChild(renderReview());
    else if (state.tab === 'health') main.appendChild(renderHealth());
    else if (state.tab === 'tools') main.appendChild(renderTools());
    else if (state.tab === 'data') main.appendChild(renderData());

    root.appendChild(main);
    root.appendChild(el('footer', { class: 'footer' },
      el('span', {}, s.footerNote),
      state.version ? ltr(`zakera v${state.version}`) : null,
    ));
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.showAddForm) { state.showAddForm = false; render(); }
  });
  window.addEventListener('focus', () => {
    if (!state.closed && !state.offline && state.pending.some((p) => p.outcome === 'still_pending')) {
      for (const item of state.pending) if (item.outcome === 'still_pending') checkPending(item);
    }
  });

  render();
  if (!state.authFailed) loadBootstrap();
})();
