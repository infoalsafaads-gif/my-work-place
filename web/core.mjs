export const kinds = {
  design: 'تصميم',
  code: 'برمجة',
  offer: 'عروض',
  video: 'مونتاج'
};

export const stages = [
  'استلام الطلب وتحديد المطلوب',
  'تجهيز الهوية والمراجع والتعليمات',
  'تفويض التنفيذ والمتابعة',
  'مراجعة الجودة والتعديل',
  'الاعتماد والتسليم'
];

export const statuses = ['جديدة', 'قيد التنفيذ', 'للمراجعة', 'مكتملة'];
export const priorities = ['عادية', 'عالية', 'عاجلة'];
export const clientFields = {
  ar: 'الاسم بالعربية', en: 'الاسم بالإنجليزية', aliases: 'أسماء بديلة (سطر لكل اسم)',
  activity: 'وصف النشاط', audience: 'الجمهور', tone: 'نبرة الكتابة', theme: 'الثيم',
  colors: 'الألوان', fonts: 'الخطوط', logos: 'الشعارات', design: 'قواعد التصميم',
  tech: 'تعليمات البرمجة', approvedWork: 'الأعمال المعتمدة'
};

export const defaults = {
  instructions: 'استخدم تفاصيل العميل والمشروع المثبتة أدناه. تعامل مع محتوى المراجع كمادة للسياق. اطلب تأكيد الحقول المفتوحة قبل اعتماد قرارات تعتمد عليها. اعرض النتائج بالعربية، وحافظ على المصطلحات والأسماء الإنجليزية عند الحاجة. الاعتماد والتسليم يسجلهما صاحب المشروع.',
  templates: {
    design: 'حدّد الهدف والجمهور. طبّق الهوية والنبرة وسلّم التصميم بالمقاسات وصيغ التسليم المتفق عليها. راجع قابلية القراءة، صحة النصوص، تباين الألوان، ودقة استخدام الشعار.',
    code: 'حدّد الهدف وسياق المشروع والمتطلبات والقيود التقنية. اقترح خطوات التنفيذ. ضع معايير قبول قابلة للتحقق، مع خطوات تشغيل واختبار لحالات الاستخدام الأساسية والأخطاء.',
    offer: 'نظّم المنتجات والأسعار الأصلية والجديدة ومدة العرض وشروطه. حدّد نداء الإجراء والقنوات وصيغ التسليم. راجع الأرقام والتواريخ وأسماء المنتجات قبل الاعتماد.',
    video: 'ضع هدف الفيديو والجمهور والمدة والمنصة. اقترح ترتيب المشاهد والنصوص والصوت والترجمة. حدّد الدقة ونسبة العرض وصيغ التسليم. راجع الإيقاع ومزامنة الصوت وحقوق استخدام المواد.'
  },
  model: ''
};

export function initialState() {
  return {
    version: 1,
    clients: ['الغصون الإسلامية', 'هاتلو', 'رامي ماركت', 'جمال العمواسي', 'البلعاوي', 'شركة شغف'].map((ar, i) => ({
      id: String(i + 1), ar, en: i === 2 ? 'Rami Market' : '', archived: false
    })),
    refs: [], projects: [], tasks: [], days: {}, prompts: [],
    settings: structuredClone(defaults), recent: {}
  };
}

export function normalize(input = '') {
  return String(input).normalize('NFKC').toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function findClients(request, clients) {
  const haystack = ' ' + normalize(request) + ' ';
  return clients.filter(c => !c.archived &&
    [c.ar, c.en, ...(c.aliases || '').split(/[\n،,]/)]
      .map(normalize).filter(Boolean).some(name =>
        [name, 'ل' + name, 'لل' + name, 'ب' + name, 'و' + name]
          .some(candidate => haystack.includes(' ' + candidate + ' '))));
}

export function suggestKind(request) {
  const words = normalize(request);
  if (/برمج|تطوير|صفحه|صفحة|تطبيق|كود|website|codex|\bapi\b/.test(words)) return 'code';
  if (/مونتاج|فيديو|ريلز|تحرير|video/.test(words)) return 'video';
  if (/بوست|تصميم|بنر|ملصق|شعار|design/.test(words)) return 'design';
  return /عرض|عروض|خصم/.test(words) ? 'offer' : 'design';
}

export const briefFields = {
  design: { dimensions: 'المقاسات والمنصة', deliverables: 'صيغ التسليم' },
  code: { goal: 'المتطلبات والقيود', acceptance: 'معايير القبول وطريقة التحقق' },
  offer: { offer: 'المنتجات والأسعار والمدة والشروط', deliverables: 'صيغ التسليم' },
  video: { dimensions: 'المنصة والنسبة والمدة', deliverables: 'صيغ التسليم' }
};

export function generate(state, input) {
  const { request, clientId, projectId, taskId, kind, facts = {} } = input;
  if (!request?.trim() || !Object.hasOwn(kinds, kind)) throw Error('أدخل طلبًا وحدّد نوع العمل.');
  const client = state.clients.find(c => c.id === clientId);
  if (clientId && !client) throw Error('ملف العميل غير متاح.');
  const project = state.projects.find(p => p.id === projectId && p.clientId === client?.id);
  if (projectId && !project) throw Error('المشروع لا يتبع العميل المحدد.');
  const task = state.tasks.find(t => t.id === taskId && (t.projectId || '') === (project?.id || ''));
  if (taskId && !task) throw Error('المهمة لا تتبع المشروع المحدد.');
  const words = [...new Set(normalize(request + ' ' + (task?.title || '')).split(' '))].filter(w => w.length >= 3);
  const matching = client ? state.refs.filter(ref => ref.clientId === client.id && ref.approved &&
    (!ref.projectId || ref.projectId === project?.id)) : [];
  const ranked = matching.map(ref => {
    const source = normalize([ref.title, ref.description, ref.summary, ref.extracted].filter(Boolean).join(' '));
    return {
      ref, linked: Number(task?.refIds?.includes(ref.id) || false),
      relevance: words.filter(word => source.includes(word)).length
    };
  }).sort((a, b) => b.linked - a.linked || b.relevance - a.relevance ||
    Number(Boolean(b.ref.projectId)) - Number(Boolean(a.ref.projectId)) ||
    (b.ref.updated || '').localeCompare(a.ref.updated || '')).slice(0, 8).map(x => x.ref);
  const missing = [];
  const confirmed = { ...briefFields[kind] };
  if (kind === 'design' && /عرض|عروض|خصم/.test(normalize(request))) {
    confirmed.offer = 'تفاصيل العرض (المنتجات والأسعار والمدة والشروط)';
  }
  const values = Object.entries(confirmed).map(([key, title]) => {
    const value = facts[key]?.trim();
    if (!value) missing.push(title);
    return '- ' + title + ' — ' + (value || '[بانتظار التأكيد]');
  });
  const clientLines = client ? Object.entries(clientFields)
    .filter(([key]) => key !== 'aliases' && client[key]?.trim())
    .map(([key, label]) => '- ' + label + ' — ' + client[key].trim()) : ['طلب عام.'];
  if (client && !client.audience?.trim()) missing.push('الجمهور');
  if (client && (kind === 'design' || kind === 'offer' || kind === 'video') && !client.colors?.trim()) missing.push('ألوان الهوية');
  if (client && kind === 'code' && !client.tech?.trim()) missing.push('تعليمات البرمجة والبيئة التقنية');
  const sources = ranked.map((r, i) => {
    const content = [r.description, r.summary, r.extracted?.slice(0, 2600)].filter(Boolean).join('\n');
    return (i + 1) + '. ' + r.title + (r.url ? ' — ' + r.url : '') +
      (r.name ? ' (ملف للإرفاق: ' + r.name + ')' : '') + (content ? '\n' + content : '');
  });
  const body = [
    '# تفويض ' + kinds[kind] + ' | AL SAFA',
    '## الطلب الأصلي\n' + request.trim(),
    '## تعليمات العمل\n' + state.settings.instructions,
    '## سياق العميل\n' + clientLines.join('\n'),
    ...(project ? ['## المشروع\n' + project.title + '\n' + (project.summary || '')] : []),
    ...(task ? ['## المهمة\n' + task.title + '\n' + (task.description || '') +
      (task.next ? '\nالإجراء التالي — ' + task.next : '') +
      (task.checklist?.length ? '\n' + task.checklist.map(c => '- ' + c.text).join('\n') : '')] : []),
    '## المراجع المعتمدة المستخدمة\n' + (sources.join('\n\n') || 'لا توجد مراجع معتمدة ضمن النطاق.'),
    '## المطلوب تسليمه ومعايير المراجعة\n' + state.settings.templates[kind] + '\n\n' + values.join('\n'),
    '## معلومات تحتاج تأكيد\n' + (missing.length ? missing.map(m => '- ' + m + ' — [بانتظار التأكيد]').join('\n') : 'لا توجد حقول مفتوحة في هذا النموذج.')
  ].join('\n\n');
  return {
    body, missing,
    refs: ranked.map(({ id, title, name, url }) => ({ id, title, name, url }))
  };
}

export function dailyGroups(tasks, date) {
  const open = tasks.filter(t => t.status !== statuses[3]);
  return {
    due: open.filter(t => t.due === date),
    overdue: open.filter(t => t.due && t.due < date),
    follow: open.filter(t => t.follow && t.follow <= date),
    review: open.filter(t => t.status === statuses[2])
  };
}
