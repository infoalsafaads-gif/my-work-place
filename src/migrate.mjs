import { initialState, statuses } from './core.mjs';

export function migrateLegacy(source, date, createId) {
  if (!source || !['clients', 'tasks', 'goals', 'history'].every(key => Array.isArray(source[key]))) {
    throw Error('صيغة النسخة الأولية غير صالحة.');
  }
  const state = initialState();
  const trim = value => typeof value === 'string' ? value.trim() : '';
  const at = date + 'T12:00:00';
  const validDate = value => /^\d{4}-\d{2}-\d{2}/.test(trim(value)) ? trim(value).slice(0, 10) : date;
  const phase = { استلام: 0, تجهيز: 1, تنفيذ: 2, مراجعة: 3, 'اعتماد وتسليم': 4 };
  const status = { استلام: statuses[0], تجهيز: statuses[0], تنفيذ: statuses[1],
    مراجعة: statuses[2], 'اعتماد وتسليم': statuses[2] };
  state.clients = source.clients.map(c => {
    if (!c || (typeof c.id !== 'number' && typeof c.id !== 'string') || !trim(c.name)) throw Error('ملف عميل قديم غير صالح.');
    return { id: String(c.id), ar: trim(c.name), aliases: trim(c.alias), design: trim(c.identity), archived: false };
  });
  for (const c of source.clients) {
    if (trim(c.refs)) state.refs.push({
      id: createId(), clientId: String(c.id), projectId: '', approved: true, updated: at,
      title: 'المراجع المعتمدة من النسخة الأولية', summary: trim(c.refs)
    });
  }
  for (const t of source.tasks) {
    if (!t || !trim(t.title)) throw Error('عنوان مهمة قديمة غير صالح.');
    const client = state.clients.find(c => c.id === String(t.client));
    const projectName = trim(t.project);
    let p = client && projectName ? state.projects.find(row => row.clientId === client.id && row.title === projectName) : undefined;
    if (!p && client && projectName) {
      p = { id: createId(), clientId: client.id, title: projectName, stage: phase[t.status] ?? 0,
        notes: [], updates: [{ at, text: 'استيراد المشروع من النسخة الأولية' }] };
      state.projects.push(p);
    }
    const context = !p && (client || projectName) ? '\n' +
      [projectName ? 'المشروع السابق: ' + projectName : '', client ? 'العميل السابق: ' + client.ar : ''].filter(Boolean).join('\n') : '';
    state.tasks.push({ id: createId(), title: trim(t.title), projectId: p?.id || '', description: trim(t.desc) + context,
      follow: trim(t.follow), status: status[t.status] || statuses[0], priority: 'عادية', checklist: [], refIds: [],
      updates: [{ at, text: 'المرحلة في النسخة الأولية: ' + (trim(t.status) || 'غير محددة') }] });
  }
  for (const goal of source.goals) {
    if (!goal || !trim(goal.text)) continue;
    const day = state.days[validDate(goal.date)] ||= { goals: [], notes: '' };
    day.goals.push({ text: trim(goal.text), done: Boolean(goal.done) });
  }
  for (const p of source.history) {
    if (!p || !trim(p.text)) continue;
    state.prompts.push({ id: createId(), at: trim(p.date) || at, request: 'نسخة من السجل السابق',
      kind: 'design', body: trim(p.text), clientId: '', projectId: '', taskId: '', refs: [], missing: [] });
  }
  return state;
}
