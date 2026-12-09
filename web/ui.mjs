import { clientFields, kinds, stages, statuses, priorities, dailyGroups, normalize,
  findClients, suggestKind, briefFields } from './core.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const clean = (value = '') => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const text = value => '<bdi dir="auto">' + clean(value) + '</bdi>';
const dateNow = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const stamp = () => new Date().toISOString();
const formatStamp = value => value ? new Date(value).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const id = () => crypto.randomUUID();
const sections = { today: ['◷', 'اليوم'], clients: ['♙', 'العملاء'], projects: ['▤', 'المشاريع'],
  generator: ['✧', 'مولّد البرومبت'], settings: ['⚙', 'الإعدادات'] };
const tabs = { tasks: 'المهام', workflow: 'مسار العمل', refs: 'المراجع', notes: 'الملاحظات', history: 'البرومبتات' };
let state, revision, dataPath, modalSubmit;
let view = 'today', clientId = '', projectId = '', taskId = '', tab = 'tasks', board = false;
let selectedDay = dateNow(), archived = false;
let draft = newDraft();
let toastTimer;
const modal = $('#modal');

function newDraft() {
  return { request: '', clientId: null, projectId: '', taskId: '', kind: '', facts: {}, result: null };
}
function button(label, action, key = '', cls = 'secondary') {
  return '<button type="button" class="' + cls + '" data-action="' + action + '" data-id="' + clean(key) + '">' + clean(label) + '</button>';
}
function heading(title, sub, actions = '') {
  return '<div class="heading"><div><h1>' + text(title) + '</h1>' + (sub ? '<p class="muted">' + text(sub) + '</p>' : '') +
    '</div><div class="actions">' + actions + '</div></div>';
}
const card = markup => '<section class="card">' + markup + '</section>';
const empty = label => '<p class="empty">' + clean(label) + '</p>';
const detail = value => '<p class="pre" dir="auto">' + clean(value) + '</p>';
const pill = (label, color = '') => '<span class="pill ' + color + '">' + clean(label) + '</span>';
function field(name, label, value = '', type = 'text', options = {}) {
  const attrs = ' id="' + clean(name) + '" name="' + clean(name) + '" aria-label="' + clean(label) + '"' +
    (options.required ? ' required' : '') + (options.change ? ' data-change="' + options.change + '"' : '');
  let control;
  if (type === 'area') control = '<textarea dir="' + (options.dir || 'auto') + '" class="' +
    (options.cls || '') + '" rows="' + (options.rows || 3) + '"' + attrs + '>' + clean(value) + '</textarea>';
  else if (type === 'select') control = '<select dir="auto"' + attrs + '>' + options.items.map(([key, label]) =>
    '<option value="' + clean(key) + '"' + (value === key ? ' selected' : '') + '>' + clean(label) + '</option>').join('') + '</select>';
  else control = '<input dir="auto" type="' + type + '"' + attrs + ' value="' + clean(value) + '">';
  return '<label class="field' + (options.wide ? ' wide' : '') + '"><span>' + clean(label) + '</span>' + control + '</label>';
}
function checklist(items, type) {
  return items.map((item, i) => '<label class="check"><input type="checkbox" data-change="' + type +
    '" data-id="' + i + '"' + (item.done ? ' checked' : '') + '><span dir="auto">' + clean(item.text) + '</span></label>').join('');
}
const values = form => Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
const lookup = (type, id) => state[type].find(row => row.id === id);
const currentClient = () => lookup('clients', clientId);
const currentProject = () => lookup('projects', projectId);
const currentTask = () => lookup('tasks', taskId);
const nameOf = key => lookup('clients', key)?.ar || '';
const approvedOptions = allow => [['', 'اختياري'], ...state.refs.filter(allow).map(r => [r.id, r.title])];
const scopeRefs = (client, project) => state.refs.filter(r => r.clientId === client && (!r.projectId || r.projectId === project));
const clientOptions = (emptyLabel, include = '') => [['', emptyLabel], ...state.clients
  .filter(c => !c.archived || c.id === include).map(c => [c.id, c.ar + (c.en ? ' / ' + c.en : '')])];
const projectOptions = (client, emptyLabel) => [['', emptyLabel], ...state.projects
  .filter(p => !client || p.clientId === client).map(p => [p.id, p.title])];

function notify(message, error = false) {
  const box = $('#toast');
  box.textContent = message;
  box.classList.toggle('error', error);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, error ? 7500 : 3800);
}
async function run(op, data) {
  const result = await window.safa.run(op, data);
  if (result.error) throw Error(result.error);
  return result.data;
}
function accept(result) {
  ({ state, revision, path: dataPath } = result);
}
let saveQueue = Promise.resolve();
function change(mutator, redraw = true) {
  const result = saveQueue.then(async () => {
    const next = structuredClone(state);
    mutator(next);
    accept(await run('save', { state: next, revision }));
    if (redraw) render();
  });
  saveQueue = result.catch(() => {});
  return result;
}

const renderedImages = new Set();
function render() {
  $('#nav').innerHTML = Object.entries(sections).map(([key, [symbol, label]]) =>
    '<button type="button" data-action="navigate" data-id="' + key + '"' +
      (view === key ? ' class="active" aria-current="page"' : '') +
      '><span class="nav-icon" aria-hidden="true">' + symbol + '</span>' + label + '</button>').join('');
  $('#recent').innerHTML = (lookup('projects', state.recent.projectId) ? button('آخر مشروع', 'project', state.recent.projectId) : '') +
    (lookup('tasks', state.recent.taskId) ? button('آخر مهمة', 'task', state.recent.taskId) : '');
  $('#content').innerHTML = ({ today, clients, projects, generator, settings })[view]();
  if (view === 'generator') { refreshDraft(); renderDraftResult(); }
  for (const img of renderedImages) URL.revokeObjectURL(img);
  renderedImages.clear();
  for (const img of document.querySelectorAll('img[data-photo]')) {
    run('reference', { id: img.dataset.photo, mode: 'image' }).then(src => {
      if (!src) return;
      if (!img.isConnected) {
        URL.revokeObjectURL(src);
        return;
      }
      renderedImages.add(src);
      img.src = src;
      img.hidden = false;
      img.parentElement.classList.add('has-photo');
    }).catch(() => {});
  }
}
function openForm(title, fields, save, submit = 'حفظ') {
  modalSubmit = save;
  modal.innerHTML = '<form id="editor"><header><h2>' + clean(title) + '</h2>' + button('إغلاق', 'close') +
    '</header><section class="stack">' + fields + '</section><footer>' + button('إلغاء', 'close') +
    '<button type="submit" class="primary">' + clean(submit) + '</button></footer></form>';
  if (!modal.open) modal.showModal();
}
const formGrid = fields => '<div class="form-grid">' + fields.join('') + '</div>';
function saveRow(rows, row) {
  const index = rows.findIndex(x => x.id === row.id);
  if (index === -1) rows.push(row);
  else rows[index] = row;
}

function taskItem(t, compact = false) {
  return '<button type="button" class="item' + (t.id === taskId && view === 'projects' ? ' active' : '') +
    '" data-action="task" data-id="' + clean(t.id) + '"><span class="desc"><b>' + text(t.title) +
    '</b>' + (!compact && (t.due || t.follow) ? '<br><small>' + text(t.due || t.follow) + '</small>' : '') +
    '</span>' + (compact ? '' : pill(t.status, t.status === statuses[2] ? 'gold' : '')) + '</button>';
}
const tasksList = (list, message) => list.length ? '<div class="card-list">' + list.map(t => taskItem(t)).join('') + '</div>' : empty(message);
function inlineInput(form, name, label, action) {
  return '<form class="inline" id="' + form + '">' + field(name, label, '', 'text', { required: true }) +
    '<button class="secondary" type="submit">' + action + '</button></form>';
}
function today() {
  const day = state.days[selectedDay] || { goals: [], notes: '' };
  const groups = dailyGroups(state.tasks, selectedDay);
  const savedDates = Object.keys(state.days).sort().reverse();
  return heading('اليوم', selectedDay === dateNow() ? 'مهامك ومتابعاتك في مكان واحد' : 'سجل يوم محفوظ',
    button('مهمة عامة', 'editTask', '', 'primary')) +
    '<div class="grid sidebar"><div class="stack"><div class="grid two">' +
    card('<div class="between"><h2>مهام اليوم</h2>' + pill(groups.due.length, 'gold') + '</div>' +
      tasksList(groups.due, 'لا توجد مهام لهذا الموعد.')) +
    card('<div class="between"><h2>المتأخرات</h2>' + pill(groups.overdue.length, 'red') + '</div>' +
      tasksList(groups.overdue, 'لا توجد مهام متأخرة.')) +
    card('<div class="between"><h2>المتابعات المستحقة</h2>' + pill(groups.follow.length, 'gold') + '</div>' +
      tasksList(groups.follow, 'لا توجد متابعات مستحقة.')) +
    card('<div class="between"><h2>أعمال تنتظر المراجعة</h2>' + pill(groups.review.length) + '</div>' +
      tasksList(groups.review, 'لا توجد مهام للمراجعة.')) + '</div>' +
    card('<h2>ملاحظات اليوم</h2><form class="stack" id="dailyNotes">' +
      field('notes', 'الملاحظات', day.notes, 'area', { rows: 5 }) + '<div><button class="secondary">حفظ الملاحظات</button></div></form>') +
    '</div><div class="stack">' +
    card('<h2>أهداف اليوم</h2><div class="stack">' + (checklist(day.goals, 'goal') || empty('أضف هدفًا لهذا اليوم.')) +
      '</div>' + inlineInput('goalForm', 'goalTitle', 'هدف جديد', 'إضافة')) +
    card('<h2>سجل الأيام</h2>' + field('date', 'التاريخ', selectedDay, 'date', { change: 'date' }) +
      (savedDates.length ? '<hr><div class="actions">' + savedDates.map(date => button(date, 'pickDay', date)).join('') + '</div>' : '')) +
    '</div></div>';
}
function refsList(list) {
  if (!list.length) return empty('لم تُضف مراجع بعد.');
  return '<div class="card-list">' + list.map(r => '<div class="item"><div class="desc"><b>' +
    text(r.title) + '</b> ' + pill(r.approved ? 'معتمد' : 'مسودة', r.approved ? 'green' : '') +
    (r.name || r.description ? '<br><small>' + text(r.name || r.description) + '</small>' : '') +
    '</div><div class="actions">' + button('عرض وتعديل', 'editRef', r.id) +
    (r.blob ? button('حفظ نسخة', 'exportRef', r.id) : '') + (r.url ? button('فتح الرابط', 'openRef', r.id) : '') + '</div></div>').join('') + '</div>';
}
function clientPhotos(key) {
  return state.refs.filter(ref => ref.clientId === key && ref.clientPhoto);
}

function photo(ref, label) {
  return ref ? '<img hidden loading="lazy" data-photo="' + clean(ref.id) + '" alt="' + clean(label) + '">' : '';
}

function clientGallery(c) {
  const photos = clientPhotos(c.id);
  return card('<div class="between"><h2>صور العميل</h2>' + button('رفع صور', 'uploadPhotos', c.id, 'primary') + '</div>' +
    (photos.length ? '<div class="photo-grid">' + photos.map(ref =>
      '<figure class="client-photo"><div class="photo-frame">' + photo(ref, ref.title) + '</div><figcaption><bdi>' +
      clean(ref.title) + '</bdi><div class="actions">' + button('تحميل', 'exportRef', ref.id) +
      button('إخفاء من المعرض', 'hidePhoto', ref.id) + '</div></figcaption></figure>').join('') +
    '</div>' : empty('أضف شعار العميل أو صور هويته إلى المعرض.')));
}

function clients() {
  const c = currentClient();
  const list = state.clients.filter(c => Boolean(c.archived) === archived);
  const clientButtons = list.map(c => '<button type="button" class="item' + (c.id === clientId ? ' active' : '') +
    '" data-action="client" data-id="' + clean(c.id) + '"><span class="client-chip"><span class="client-avatar" aria-hidden="true"><b>' +
    clean(c.ar.trim().slice(0, 1)) + '</b>' + photo(clientPhotos(c.id)[0], '') +
    '</span><span><b>' + text(c.ar) + '</b>' +
    (c.en ? '<br><small>' + text(c.en) + '</small>' : '') + '</span></span></button>').join('');
  const fields = c ? Object.entries(clientFields).filter(([k]) => c[k]?.trim() && k !== 'ar' && k !== 'en')
    .map(([k, label]) => '<dt>' + clean(label) + '</dt><dd class="pre" dir="auto">' + clean(c[k]) + '</dd>').join('') : '';
  return heading('العملاء', '', button('إضافة عميل', 'editClient', '', 'primary')) +
    '<div class="grid sidebar"><div class="stack">' +
    (c ? card('<div class="between"><div><h2>' + text(c.ar) + '</h2>' + (c.en ? '<p>' + text(c.en) + '</p>' : '') +
      '</div><div class="actions">' + button('تعديل الهوية', 'editClient', c.id) +
      button(c.archived ? 'إلغاء الأرشفة' : 'أرشفة العميل', 'archiveClient', c.id) + '</div></div>' +
      (fields ? '<dl>' + fields + '</dl>' : empty('تفاصيل الهوية متاحة للإضافة.'))) +
      clientGallery(c) +
      card('<div class="between"><h2>مكتبة المراجع</h2>' + button('إضافة مرجع', 'editRef', '', 'primary') +
      '</div>' + refsList(state.refs.filter(r => r.clientId === c.id))) : card(empty('اختر عميلًا لفتح ملفه.'))) +
    '</div><div class="stack">' + card('<div class="between"><h2>ملفات العملاء</h2>' +
      button(archived ? 'العملاء النشطون' : 'الأرشيف', 'archiveView') + '</div>' +
      (clientButtons ? '<div class="card-list">' + clientButtons + '</div>' : empty('لا توجد ملفات في هذه القائمة.'))) + '</div></div>';
}
function history(list) {
  const entries = [...list].reverse();
  return entries.length ? '<div class="card-list">' + entries.map(p =>
    '<div class="item"><div class="desc"><b>' + text(p.request || 'تفويض') + '</b><br><small>' +
    text(formatStamp(p.at)) + '</small></div>' + button('فتح النسخة', 'openPrompt', p.id) + '</div>').join('') + '</div>' :
    empty('لا توجد نسخ محفوظة.');
}
function updates(entries) {
  return entries.length ? '<div class="stack">' + [...entries].reverse().map(u =>
    '<div class="timeline-entry"><small>' + text(formatStamp(u.at)) + '</small>' + detail(u.text) + '</div>').join('') + '</div>' :
    empty('لا توجد تحديثات.');
}
function taskDetails(t) {
  if (!t) return card(empty('اختر مهمة لفتح تفاصيلها.'));
  const refs = state.refs.filter(r => t.refIds.includes(r.id));
  return '<div class="stack">' + card('<div class="between"><h2>' + text(t.title) + '</h2>' + button('تعديل المهمة', 'editTask', t.id) +
    '</div><div class="actions">' + pill(t.status, 'gold') + pill(t.priority, t.priority === 'عاجلة' ? 'red' : '') +
    '</div><hr>' + (t.description ? detail(t.description) : '') + '<dl><dt>الموعد</dt><dd>' + text(t.due || '—') +
    '</dd><dt>موعد المتابعة</dt><dd>' + text(t.follow || '—') + '</dd><dt>الإجراء التالي</dt><dd dir="auto">' +
    clean(t.next || '—') + '</dd></dl><hr>' + button('إنشاء برومبت تفويض', 'delegate', t.id, 'primary')) +
    card('<h2>قائمة التحقق</h2><div class="stack">' + (checklist(t.checklist, 'checkTask') || empty('لا توجد بنود.')) +
      '</div>' + inlineInput('checkForm', 'checkText', 'بند جديد', 'إضافة')) +
    (refs.length ? card('<h2>مراجع المهمة</h2>' + refsList(refs)) : '') +
    card('<h2>سجل التحديثات</h2><div class="timeline">' + updates(t.updates) +
      '</div><form id="updateForm" class="stack update-form">' + field('updateText', 'إضافة تحديث للمهمة', '', 'area',
        { rows: 3, required: true }) + '<div><button type="submit" class="primary">حفظ التحديث</button></div></form>') +
    card('<h2>نسخ التفويض السابقة</h2>' + history(state.prompts.filter(p => p.taskId === t.id))) + '</div>';
}
function projectSummary(p) {
  const cover = lookup('refs', p.imageId) || clientPhotos(p.clientId)[0];
  const tasks = state.tasks.filter(task => task.projectId === p.id);
  const complete = tasks.filter(task => task.status === statuses[3]).length;
  return card('<div class="project-photo photo-frame">' + photo(cover, p.title) +
    '<span aria-hidden="true">◈</span></div><h2>' + text(p.title) + '</h2><small>' + text(nameOf(p.clientId)) + '</small>' +
    (p.summary ? detail(p.summary) : '') + '<p>' + pill(stages[p.stage], 'gold') + '</p>' +
    '<div class="project-count"><div><b>' + tasks.length + '</b><span>المهام</span></div><div><b>' +
    complete + '</b><span>مكتملة</span></div></div>');
}
function workflow(p) {
  const steps = stages.map((label, i) => '<div class="item"><span class="desc">' + clean(label) + '</span>' +
    (i === p.stage ? pill('المرحلة الحالية', 'gold') : button('اختيار المرحلة', 'stage', i)) + '</div>').join('');
  return '<div class="stack">' + card('<h2>مسار AL SAFA</h2><div class="card-list">' + steps + '</div>') +
    card('<h2>الاعتماد والتسليم</h2><dl><dt>الاعتماد النهائي</dt><dd>' + text(formatStamp(p.approval) || 'لم يُسجّل') +
    '</dd><dt>التسليم</dt><dd>' + text(formatStamp(p.delivery) || 'لم يُسجّل') +
    '</dd></dl><hr><div class="actions">' + (p.approval ? '' : button('تسجيل الاعتماد النهائي', 'approval', '', 'primary')) +
    (p.delivery ? '' : button('تسجيل التسليم', 'delivery', '', 'primary')) + '</div>') +
    card('<h2>سجل المشروع</h2>' + updates(p.updates)) + '</div>';
}
function projects() {
  const p = currentProject();
  const t = currentTask();
  if (!p && !t) {
    const list = state.projects.map(p => card('<h2>' + text(p.title) + '</h2><p class="muted">' +
      text(nameOf(p.clientId)) + '</p><p>' + pill(stages[p.stage], 'gold') + '</p>' + button('فتح المشروع', 'project', p.id)));
    return heading('المشاريع', '', button('مهمة عامة', 'editTask') + button('مشروع جديد', 'editProject', '', 'primary')) +
      (list.length ? '<div class="grid three">' + list.join('') + '</div>' : card(empty('أنشئ مشروعك الأول واربطه بعميل.'))) +
      '<br>' + card('<h2>المهام العامة</h2>' + tasksList(state.tasks.filter(t => !t.projectId), 'لا توجد مهام عامة.'));
  }
  if (!p) return heading(t.title, 'مهمة عامة', button('كل المشاريع', 'allProjects')) + taskDetails(t);
  const tasks = state.tasks.filter(t => t.projectId === p.id);
  const tabBar = '<nav class="tabs" aria-label="أقسام المشروع">' + Object.entries(tabs).map(([key, label]) =>
    button(label, 'tab', key, tab === key ? 'active' : '')).join('') + '</nav>';
  const columns = '<div class="board">' + statuses.map(status => '<div class="column"><h3>' + clean(status) + '</h3><div class="stack">' +
    tasks.filter(t => t.status === status).map(t => taskItem(t, true)).join('') + '</div></div>').join('') + '</div>';
  const taskPanel = '<aside class="task-column">' + card('<div class="between"><h2>المهام ' +
    pill(tasks.length, 'gold') + '</h2>' + button(board ? 'قائمة' : 'لوحة', 'board') + '</div>' +
    '<form id="quickTask" class="stack">' + field('quickTitle', 'عنوان المهمة الجديدة', '', 'text', { required: true }) +
    '<div class="actions"><button class="primary" type="submit">إضافة مهمة</button>' +
    button('تفاصيل أكثر', 'editTask') + '</div></form><hr><div class="task-scroll">' +
    tasksList(tasks, 'لا توجد مهام في المشروع.') + '</div>') + '</aside>';
  const notes = '<div class="stack">' + p.notes.map(n => card('<div class="between"><h2>' + text(n.title) + '</h2>' +
    button('تعديل الصفحة', 'note', n.id) + '</div>' + detail(n.body))).join('') + '</div>';
  let body;
  if (tab === 'tasks') {
    body = (board ? card('<div class="between"><h2>لوحة الحالة</h2>' + button('قائمة', 'board') +
      button('إضافة مهمة', 'editTask', '', 'primary') + '</div>' + columns) + '<br>' : '') +
      '<div class="project-grid">' + taskPanel + taskDetails(t) + projectSummary(p) + '</div>';
  } else {
    const panels = {
      workflow: () => workflow(p),
      refs: () => card('<div class="between"><h2>مراجع المشروع والعميل</h2>' +
        button('إضافة مرجع للمشروع', 'editRef', '', 'primary') + '</div>' + refsList(scopeRefs(p.clientId, p.id))),
      notes: () => card('<div class="between"><h2>صفحات الملاحظات</h2>' + button('صفحة جديدة', 'note', '', 'primary') +
        '</div>' + (p.notes.length ? notes : empty('لا توجد صفحات بعد.'))),
      history: () => card('<h2>نسخ التفويض</h2>' + history(state.prompts.filter(x => x.projectId === p.id)))
    };
    body = '<div class="grid sidebar">' + panels[tab]() + projectSummary(p) + '</div>';
  }
  return '<div class="project-workspace">' + heading(p.title, nameOf(p.clientId),
    button('كل المشاريع', 'allProjects') + button('تعديل المشروع', 'editProject', p.id)) + tabBar + body + '</div>';
}

function generator() {
  return heading('مولّد البرومبت', 'تجميع محلي من طلبك وبيانات العميل') +
    '<div class="grid sidebar"><div class="stack">' +
    card('<form class="stack" id="generateForm">' +
      field('request', 'اكتب طلبك', draft.request, 'area', { required: true, rows: 4 }) +
      '<div id="draft-match"></div><div id="draft-facts"></div><div><button type="submit" class="primary">ولّد البرومبت</button></div></form>') +
    '<div id="draft-result" class="stack"></div></div><div class="stack"><div id="draft-sources"></div>' +
    card('<h2>سجل البرومبت</h2>' + history(state.prompts.slice(-12))) + '</div></div>';
}
function pickedClient() {
  const match = findClients(draft.request, state.clients);
  return draft.clientId !== null ? draft.clientId : match.length === 1 ? match[0].id : '';
}
function refreshDraft() {
  const area = $('#draft-match');
  if (!area) return;
  const matches = findClients(draft.request, state.clients);
  const chosen = pickedClient();
  const project = lookup('projects', draft.projectId);
  const projectKey = project?.clientId === chosen ? project.id : '';
  const matchNote = matches.length > 1 && draft.clientId === null
    ? '<p>وجدنا أكثر من عميل. اختر العميل أو تابع بطلب عام.</p>'
    : !matches.length && draft.clientId === null && draft.request.trim() ? '<p>اختر عميلًا أو تابع بطلب عام.</p>' : '';
  const choices = clientOptions('طلب عام', chosen);
  area.innerHTML = matchNote + (matches.length > 1 ? '<div class="actions">' +
    matches.map(c => button(c.ar, 'pickMatch', c.id)).join('') +
      button('متابعة بطلب عام', 'pickMatch', '') + '</div>' : '') +
    formGrid([
      field('pickedClient', 'العميل المختار', chosen, 'select', { items: choices, change: 'draftClient' }),
      field('pickedKind', 'نوع العمل', draft.kind || suggestKind(draft.request), 'select', {
        items: Object.entries(kinds), change: 'draftKind'
      }),
      ...(chosen ? [field('pickedProject', 'المشروع', projectKey, 'select', {
        items: projectOptions(chosen, 'بدون مشروع'), change: 'draftProject'
      })] : []),
      ...(draft.taskId && projectKey === (project?.id || '') ? ['<p class="muted">المهمة: ' + text(lookup('tasks', draft.taskId)?.title) + '</p>'] : [])
    ]);
  const kind = draft.kind || suggestKind(draft.request);
  const facts = { ...briefFields[kind] };
  if (kind === 'design' && /عرض|عروض|خصم/.test(normalize(draft.request))) {
    facts.offer = 'تفاصيل العرض (المنتجات والأسعار والمدة والشروط)';
  }
  const details = $('#draft-facts');
  const open = $('details', details)?.open;
  details.innerHTML = '<details' + (open ? ' open' : '') + '><summary>تفاصيل مؤكدة (اختياري)</summary>' +
    formGrid(Object.entries(facts).map(([key, label]) =>
      field(key, label, draft.facts[key] || '', 'area', { change: 'draftFact' }))) + '</details>';
}
function renderDraftResult() {
  const result = draft.result;
  const area = $('#draft-result');
  if (!area) return;
  if (!result) {
    area.innerHTML = '';
    $('#draft-sources').innerHTML = '';
    return;
  }
  area.innerHTML = card('<div class="between"><h2>البرومبت الجاهز</h2>' +
    pill(nameOf(result.input.clientId) || 'طلب عام', 'gold') + '</div>' +
    field('promptBody', 'نص قابل للتحرير', result.body, 'area', { cls: 'prompt' }) +
    '<hr><div class="actions">' + button('نسخ', 'copyPrompt', '', 'primary') + button('تصدير Markdown', 'markdown') +
    button('حفظ نسخة في السجل', 'savePrompt') + '</div>') +
    (result.improved ? card('<h2>صياغة Ollama للمراجعة</h2>' +
      field('improved', 'النص المقترح', result.improved, 'area', { cls: 'prompt' }) +
      '<hr>' + button('استخدم الصياغة المحسّنة', 'useImproved')) : '');
  const files = result.refs.filter(ref => ref.name);
  $('#draft-sources').innerHTML = '<div class="stack">' + card('<h2>معلومات تحتاج تأكيد</h2>' +
    (result.missing.length ? '<ul>' + result.missing.map(m => '<li>' + text(m) + '</li>').join('') + '</ul>' :
      '<p class="muted">لا توجد حقول مفتوحة.</p>')) +
    card('<h2>المراجع المستخدمة</h2>' + (result.refs.length ? '<ul>' +
      result.refs.map(ref => '<li>' + text(ref.title) + '</li>').join('') + '</ul>' : empty('لا توجد مراجع مستخدمة.')) +
      '<hr><h3>ملفات للإرفاق في الأداة الخارجية</h3>' + (files.length ? '<div class="card-list">' +
        files.map(ref => '<div class="item"><span class="desc">' + text(ref.name) + '</span>' +
          button('حفظ نسخة', 'exportRef', ref.id) + '</div>').join('') + '</div>' : empty('لا توجد ملفات للإرفاق.'))) + '</div>';
}
function settings() {
  const s = state.settings;
  return heading('الإعدادات', 'البيانات المحلية وقوالب التفويض') +
    '<div class="grid sidebar">' +
    card('<h2>تعليمات التوليد والقوالب</h2><form id="settingsForm" class="stack">' +
      field('instructions', 'تعليمات التوليد العامة', s.instructions, 'area', { required: true }) +
      formGrid(Object.entries(kinds).map(([key, label]) => field(key, 'قالب ' + label, s.templates[key], 'area', { required: true, rows: 5 }))) +
      '<div><button class="primary">حفظ الإعدادات</button></div></form>') +
    '<div class="stack">' + card('<h2>بيانات التطبيق</h2><p class="pre" dir="ltr">' + clean(dataPath) +
      '</p>') +
    card('<h2>النسخ الاحتياطي والاستعادة</h2><p class="muted">تشمل النسخة بيانات المتصفح والمرفقات. احتفظ بها للانتقال إلى متصفح آخر.</p><div class="actions">' +
      
      button('تصدير نسخة احتياطية', 'backup') + button('استعادة نسخة', 'restore') +
      button('استيراد نسخة JSON قديمة', 'importLegacy') + '</div>') + '</div></div>';
}

function editClient(key) {
  const c = lookup('clients', key);
  openForm(c ? 'تعديل هوية العميل' : 'إضافة عميل', formGrid(Object.entries(clientFields).map(([fieldKey, label]) =>
    field(fieldKey, label, c?.[fieldKey], ['ar', 'en', 'colors', 'fonts', 'theme'].includes(fieldKey) ? 'text' : 'area',
      { required: fieldKey === 'ar' }))), async form => {
    const row = { ...c, ...values(form), id: c?.id || id(), archived: c?.archived || false };
    clientId = row.id;
    view = 'clients';
    archived = row.archived;
    await change(next => saveRow(next.clients, row));
  });
}
function editRef(key) {
  const r = lookup('refs', key);
  const p = currentProject();
  const owner = r?.clientId || (view === 'projects' ? p?.clientId : clientId);
  if (!owner) throw Error('اختر عميلًا أولًا.');
  const base = (mode) => formGrid([
    field('title', 'عنوان المرجع', r?.title, 'text', { required: mode === 'record' }),
    field('projectId', 'ارتباط المشروع', r?.projectId || (view === 'projects' ? p?.id : '') || '', 'select', {
      items: projectOptions(owner, 'مرجع عام للعميل')
    }),
    field('approval', 'الحالة', r?.approved ? 'approved' : 'draft', 'select', { items: [['draft', 'مسودة'], ['approved', 'معتمد']] }),
    field('url', 'رابط (اختياري)', r?.url, 'url'),
    field('description', 'وصف يفيد عند التوليد', r?.description, 'area'),
    field('summary', 'ملخص يدوي أو ملاحظة', r?.summary, 'area')
  ]);
  if (!r) {
    openForm('إضافة مرجع', '<div class="actions">' + button('استيراد ملف', 'newFile', owner, 'primary') +
      button('رابط أو ملاحظة', 'newRef', owner) + '</div>', null);
    $('footer', modal).hidden = true;
    modal.dataset.project = view === 'projects' ? p?.id || '' : '';
    return;
  }
  openForm('تعديل المرجع', base('record') +
    (r.name ? '<p>الملف: ' + text(r.name) + '</p>' : '') +
    (r.extracted ? '<details><summary>النص المستخرج</summary>' + detail(r.extracted) + '</details>' : ''),
  async form => {
    const { approval, ...fields } = values(form);
    const updated = { ...r, ...fields, approved: approval === 'approved', updated: stamp() };
    await change(next => {
      saveRow(next.refs, updated);
      for (const task of next.tasks) {
        if (updated.projectId && task.projectId !== updated.projectId) task.refIds = task.refIds.filter(ref => ref !== key);
      }
      for (const project of next.projects) {
        if (project.imageId === key && updated.projectId && project.id !== updated.projectId) project.imageId = '';
      }
    });
  });
}
function newReference(owner, mode) {
  const linked = modal.dataset.project || '';
  openForm(mode === 'file' ? 'استيراد ملف مرجع' : 'إضافة رابط أو ملاحظة',
    formGrid([
      field('title', 'عنوان المرجع', '', 'text', { required: mode !== 'file' }),
      field('projectId', 'ارتباط المشروع', linked, 'select', { items: projectOptions(owner, 'مرجع عام للعميل') }),
      field('approval', 'الحالة', 'draft', 'select', { items: [['draft', 'مسودة'], ['approved', 'معتمد']] }),
      ...(mode !== 'file' ? [field('url', 'الرابط', '', 'url')] : []),
      field('description', 'وصف يفيد عند التوليد', '', 'area'),
      field('summary', 'ملخص يدوي أو ملاحظة', '', 'area', { wide: true })
    ]) + (mode === 'file' ? '<p class="muted">الصور وملفات PDF والنصوص حتى 64 ميغابايت.</p>' : ''),
  async form => {
    const { approval, ...fields } = values(form);
    const ref = { ...fields, clientId: owner, approved: approval === 'approved' };
    if (mode === 'file') {
      await saveQueue;
      const result = await run('import', ref);
      if (!result) return false;
      accept(result);
      render();
      notify(result.notice || 'تم استيراد المرجع.');
    } else {
      await change(next => next.refs.push({ ...ref, id: id(), updated: stamp() }));
    }
  }, mode === 'file' ? 'اختر الملف واحفظ' : 'حفظ');
}
function editProject(key) {
  const p = lookup('projects', key);
  const images = p ? approvedOptions(r => r.clientId === p.clientId && (!r.projectId || r.projectId === p.id) &&
    /\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(r.name || '')) : [];
  openForm(p ? 'تعديل المشروع' : 'مشروع جديد', formGrid([
    field('title', 'اسم المشروع', p?.title, 'text', { required: true }),
    ...(p ? ['<p class="muted">' + text(nameOf(p.clientId)) + '</p>'] : [
      field('clientId', 'العميل', '', 'select', { items: clientOptions('اختر العميل'), required: true })
    ]),
    field('summary', 'ملخص المشروع', p?.summary, 'area', { wide: true }),
    ...(p ? [field('imageId', 'صورة المشروع من مكتبته', p.imageId, 'select', { items: images })] : [])
  ]), async form => {
    const row = {
      stage: 0, notes: [], updates: [{ at: stamp(), text: 'إنشاء المشروع' }], imageId: '',
      ...p, ...values(form), id: p?.id || id()
    };
    projectId = row.id;
    if (!p) { taskId = ''; tab = 'tasks'; }
    view = 'projects';
    await change(next => {
      saveRow(next.projects, row);
      next.recent.projectId = row.id;
    });
  });
}
function taskRefFields(projectKey, chosen = []) {
  const p = lookup('projects', projectKey);
  const list = p ? scopeRefs(p.clientId, p.id) : [];
  return list.length ? '<h3>ربط المراجع</h3><div class="stack">' + list.map(r =>
    '<label class="check"><input type="checkbox" name="refIds" value="' + clean(r.id) + '"' +
    (chosen.includes(r.id) ? ' checked' : '') + '><span dir="auto">' + clean(r.title) + '</span></label>').join('') + '</div>' : '';
}
function editTask(key) {
  const t = lookup('tasks', key);
  const linked = t?.projectId ?? (view === 'projects' ? currentProject()?.id : '') ?? '';
  openForm(t ? 'تعديل المهمة' : 'مهمة جديدة', formGrid([
    field('title', 'عنوان المهمة', t?.title, 'text', { required: true }),
    field('projectId', 'المشروع', linked, 'select', { items: projectOptions('', 'مهمة عامة'), change: 'taskProject' }),
    field('description', 'وصف المهمة', t?.description, 'area', { wide: true }),
    field('status', 'الحالة', t?.status || statuses[0], 'select', { items: statuses.map(s => [s, s]) }),
    field('priority', 'الأولوية', t?.priority || priorities[0], 'select', { items: priorities.map(s => [s, s]) }),
    field('due', 'الموعد', t?.due || '', 'date'),
    field('follow', 'موعد المتابعة', t?.follow || '', 'date'),
    field('next', 'الإجراء التالي', t?.next, 'area', { wide: true })
  ]) + '<div id="taskRefFields">' + taskRefFields(linked, t?.refIds) + '</div>', async form => {
    const { refIds, ...fields } = values(form);
    const why = t ? t.status !== fields.status ? 'تغيّرت الحالة إلى ' + fields.status : 'تعديل تفاصيل المهمة' : 'إنشاء المهمة';
    const row = {
      checklist: [], ...t, ...fields, id: t?.id || id(), refIds: new FormData(form).getAll('refIds'),
      updates: [...(t?.updates || []), { at: stamp(), text: why }]
    };
    if (view !== 'today') {
      taskId = row.id;
      projectId = row.projectId;
      view = 'projects';
      tab = 'tasks';
    }
    await change(next => {
      saveRow(next.tasks, row);
      next.recent.taskId = row.id;
      if (row.projectId) next.recent.projectId = row.projectId;
    });
  });
}
function editNote(key) {
  const p = currentProject();
  const n = p.notes.find(n => n.id === key);
  openForm(n ? 'تعديل صفحة الملاحظات' : 'صفحة ملاحظات جديدة', formGrid([
    field('title', 'عنوان الصفحة', n?.title, 'text', { required: true, wide: true }),
    field('body', 'الملاحظات', n?.body, 'area', { wide: true, rows: 9 })
  ]), async form => {
    await change(next => {
      const project = next.projects.find(row => row.id === p.id);
      saveRow(project.notes, { id: n?.id || id(), ...values(form), at: stamp() });
    });
  });
}

function withDay(next) {
  return next.days[selectedDay] ||= { goals: [], notes: '' };
}
function persistTask(mutator) {
  const key = taskId;
  return change(next => { mutator(next.tasks.find(t => t.id === key)); });
}
const actions = {
  uploadPhotos: async key => {
    await saveQueue;
    const result = await run('clientPhotos', key);
    if (!result) return;
    accept(result);
    render();
    notify('تم حفظ صور العميل.');
  },
  hidePhoto: key => change(next => {
    const ref = next.refs.find(item => item.id === key);
    if (ref) ref.clientPhoto = false;
  }),
  navigate: key => {
    view = key;
    render();
    if (view === 'generator') renderDraftResult();
  },
  client: key => {
    view = 'clients';
    clientId = key;
    archived = Boolean(currentClient()?.archived);
    render();
  },
  project: async key => {
    view = 'projects';
    projectId = key;
    taskId = state.tasks.find(t => t.id === state.recent.taskId && t.projectId === key)?.id ||
      state.tasks.find(t => t.projectId === key)?.id || '';
    tab = 'tasks';
    render();
    await change(next => { next.recent.projectId = key; }, false);
  },
  task: async key => {
    taskId = key;
    const t = currentTask();
    if (!t) return;
    projectId = t.projectId || '';
    view = 'projects';
    tab = 'tasks';
    render();
    await change(next => {
      next.recent.taskId = key;
      if (t.projectId) next.recent.projectId = t.projectId;
    }, false);
  },
  allProjects: () => { projectId = ''; taskId = ''; render(); },
  tab: key => { tab = key; render(); },
  board: () => { board = !board; render(); },
  pickDay: key => { selectedDay = key; render(); },
  editClient, editRef, editProject, editTask,
  note: editNote,
  newFile: key => newReference(key, 'file'),
  newRef: key => newReference(key, 'note'),
  close: () => modal.close(),
  archiveView: () => { archived = !archived; clientId = ''; render(); },
  archiveClient: key => change(next => {
    const c = next.clients.find(c => c.id === key);
    c.archived = !c.archived;
    archived = c.archived;
  }),
  openRef: key => run('reference', { id: key, mode: 'open' }),
  exportRef: async key => {
    if (await run('reference', { id: key, mode: 'export' })) notify('تم حفظ نسخة من المرجع.');
  },
  stage: key => change(next => {
    const p = next.projects.find(p => p.id === projectId);
    p.stage = Number(key);
    p.updates.push({ at: stamp(), text: stages[p.stage] });
  }),
  approval: () => registerDecision('approval', 'تسجيل الاعتماد النهائي'),
  delivery: () => registerDecision('delivery', 'تسجيل التسليم'),
  delegate: key => {
    const task = lookup('tasks', key);
    const project = lookup('projects', task.projectId);
    draft = {
      ...newDraft(), request: [task.title, task.description].filter(Boolean).join('\n'),
      clientId: project?.clientId || '', projectId: project?.id || '', taskId: task.id
    };
    view = 'generator';
    render();
  },
  pickMatch: key => { draft.clientId = key; draft.projectId = ''; draft.taskId = ''; refreshDraft(); },
  copyPrompt: async () => { await run('copy', $('#promptBody').value); notify('تم نسخ البرومبت.'); },
  markdown: async () => {
    if (await run('markdown', $('#promptBody').value)) notify('تم تصدير Markdown.');
  },
  savePrompt: async () => {
    const { result } = draft;
    const body = $('#promptBody').value.trim();
    if (!body) throw Error('أضف نص البرومبت قبل الحفظ.');
    await change(next => next.prompts.push({
      id: id(), at: stamp(), ...result.input, body, refs: result.refs, missing: result.missing
    }), false);
    render();
    notify('تم حفظ نسخة في السجل.');
  },
  openPrompt: key => {
    const p = lookup('prompts', key);
    const { request, kind, clientId, projectId, taskId, facts } = p;
    const input = { request, kind, clientId, projectId, taskId, facts };
    draft = { ...newDraft(), ...input, result: { body: p.body, refs: p.refs, missing: p.missing, input } };
    view = 'generator';
    render();
  },
  improve: async () => {
    const result = draft.result;
    const improved = await run('improve', $('#promptBody').value);
    if (draft.result !== result) return;
    result.improved = improved;
    renderDraftResult();
  },
  useImproved: () => {
    draft.result.body = $('#improved').value;
    delete draft.result.improved;
    renderDraftResult();
  },
  folder: () => run('folder'),
  backup: async () => {
    await saveQueue;
    if (await run('backup')) notify('تم تصدير النسخة الاحتياطية.');
  },
  importLegacy: () => replaceData('importLegacy', 'تم استيراد بيانات النسخة الأولية.'),
  restore: () => replaceData('restore', 'تمت استعادة البيانات والمرفقات.')
};

async function replaceData(operation, message) {
    await saveQueue;
    const restored = await run(operation);
    if (!restored) return;
    accept(restored);
    draft = newDraft();
    projectId = '';
    taskId = '';
    clientId = '';
    selectedDay = dateNow();
    render();
    notify(message);
}
function registerDecision(key, label) {
  const p = currentProject();
  openForm(label, '<p>' + text(p.title) + '</p>' + field('decision', 'ملاحظة القرار (اختياري)', '', 'area'), async form => {
    const { decision } = values(form);
    await change(next => {
      const row = next.projects.find(item => item.id === p.id);
      row[key] = stamp();
      row.updates.push({ at: row[key], text: label + (decision ? ' — ' + decision : '') });
    });
  }, 'تسجيل');
}

const forms = {
  quickTask: async form => {
    const title = values(form).quickTitle;
    if (!title) return;
    const t = { id: id(), title, projectId, status: statuses[0], priority: priorities[0],
      checklist: [], refIds: [], updates: [{ at: stamp(), text: 'إنشاء المهمة' }] };
    await change(next => {
      next.tasks.push(t);
      next.recent.taskId = t.id;
      next.recent.projectId = t.projectId;
      taskId = t.id;
    });
  },
  editor: async form => {
    if (modalSubmit && (await modalSubmit(form)) !== false) modal.close();
  },
  goalForm: form => change(next => { withDay(next).goals.push({ text: values(form).goalTitle, done: false }); }),
  dailyNotes: form => change(next => { withDay(next).notes = values(form).notes; }),
  checkForm: form => persistTask(t => t.checklist.push({ text: values(form).checkText, done: false })),
  updateForm: form => persistTask(t => t.updates.push({ at: stamp(), text: values(form).updateText })),
  settingsForm: async form => {
    const { instructions, ...templates } = values(form);
    await change(next => { next.settings = { instructions, templates, model: '' }; });
    notify('تم حفظ الإعدادات.');
  },
  generateForm: async () => {
    const selected = pickedClient();
    const p = lookup('projects', draft.projectId);
    const project = p?.clientId === selected ? p.id : '';
    const t = lookup('tasks', draft.taskId);
    const task = t && (t.projectId || '') === project ? t.id : '';
    const input = { request: draft.request.trim(), clientId: selected, projectId: project, taskId: task,
      kind: draft.kind || suggestKind(draft.request), facts: { ...draft.facts } };
    if (findClients(input.request, state.clients).length > 1 && draft.clientId === null) {
      throw Error('اختر أحد العملاء الظاهرين، أو اختر متابعة بطلب عام.');
    }
    await saveQueue;
    draft.result = { ...await run('generate', input), input };
    renderDraftResult();
  }
};
const changes = {
  date: el => { if (el.value) actions.pickDay(el.value); },
  goal: el => change(next => { withDay(next).goals[Number(el.dataset.id)].done = el.checked; }),
  checkTask: el => persistTask(t => { t.checklist[Number(el.dataset.id)].done = el.checked; }),
  taskProject: el => { $('#taskRefFields').innerHTML = taskRefFields(el.value); },
  draftClient: el => { draft.clientId = el.value; draft.projectId = ''; draft.taskId = ''; refreshDraft(); },
  draftProject: el => { draft.projectId = el.value; draft.taskId = ''; refreshDraft(); },
  draftKind: el => { draft.kind = el.value; refreshDraft(); }
};

document.addEventListener('click', async event => {
  const hit = event.target.closest('button[data-action]');
  if (!hit) {
    if (!event.target.closest('.searchbox')) $('#results').hidden = true;
    return;
  }
  if (hit.closest('#results')) {
    $('#search').value = '';
    $('#results').hidden = true;
  }
  hit.disabled = true;
  try { await actions[hit.dataset.action]?.(hit.dataset.id); }
  catch (error) { notify(error.message, true); }
  finally { hit.disabled = false; }
});
document.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const submit = event.submitter || $('button[type=submit]', form);
  if (submit?.disabled) return;
  if (submit) submit.disabled = true;
  try { await forms[form.id]?.(form); }
  catch (error) { notify(error.message, true); }
  finally { if (submit) submit.disabled = false; }
});
document.addEventListener('change', async event => {
  const el = event.target;
  try { await changes[el.dataset.change]?.(el); }
  catch (error) { notify(error.message, true); render(); }
});
document.addEventListener('input', event => {
  const el = event.target;
  if (el.id === 'request') {
    draft.request = el.value;
    refreshDraft();
  }
  if (el.dataset.change === 'draftFact') draft.facts[el.name] = el.value;
  if (el.id === 'promptBody' && draft.result) draft.result.body = el.value;
});
$('#search').addEventListener('input', event => {
  const q = normalize(event.target.value);
  const results = $('#results');
  results.hidden = !q;
  if (!q) return;
  const found = [
    ...state.clients.filter(c => normalize([c.ar, c.en, c.aliases].join(' ')).includes(q)).map(c => ['عميل · ' + c.ar, 'client', c.id]),
    ...state.projects.filter(p => normalize(p.title).includes(q)).map(p => ['مشروع · ' + p.title, 'project', p.id]),
    ...state.tasks.filter(t => normalize(t.title).includes(q)).map(t => ['مهمة · ' + t.title, 'task', t.id])
  ];
  results.innerHTML = found.length ? found.slice(0, 9).map(row => button(...row)).join('') : empty('لا توجد نتائج.');
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    $('#search').focus();
  }
  if (event.key === 'Escape') $('#results').hidden = true;
});

try {
  accept(await run('load'));
  render();
} catch (error) {
  $('#content').innerHTML = empty(error.message);
}
