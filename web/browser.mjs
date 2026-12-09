import { initialState, generate } from './core.mjs';
import { migrateLegacy } from './migrate.mjs';

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('al-safa-web-v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('workspace');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transaction(mode, action) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', mode);
    const request = action(tx.objectStore('workspace'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
let current = await transaction('readonly', store => store.get('data')) ||
  { state: initialState(), files: {}, revision: 0 };

async function commit(state, files = current.files) {
  const next = { state, files, revision: current.revision + 1 };
  await transaction('readwrite', store => store.put(next, 'data'));
  current = next;
  return snapshot();
}
function snapshot() {
  return { state: current.state, revision: current.revision, path: 'IndexedDB · هذا المتصفح' };
}
function selectFile(accept, multiple = false) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.addEventListener('change', () => resolve(multiple ? Array.from(input.files) : input.files[0] || null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}
function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function hash(blob) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
    byte => byte.toString(16).padStart(2, '0')).join('');
}
async function extract(file) {
  if (/\.(txt|md|csv|json)$/i.test(file.name)) return (await file.slice(0, 96000).text()).slice(0, 24000);
  if (!/\.pdf$/i.test(file.name)) return '';
  const { getDocument, GlobalWorkerOptions } = await import('./vendor/pdf.mjs');
  GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.mjs', import.meta.url).href;
  const job = getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const pdf = await job.promise;
    let result = '';
    for (let i = 1; i <= Math.min(100, pdf.numPages) && result.length < 24000; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      result += content.items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
    }
    return result.trim().slice(0, 24000);
  } finally { await job.destroy(); }
}

const actions = {
  load: snapshot,
  save: ({ state, revision }) => {
    if (revision !== current.revision) throw Error('حدّث الصفحة قبل إعادة الحفظ.');
    return commit(state);
  },
  generate: input => generate(current.state, input),
  copy: value => navigator.clipboard.writeText(value),
  markdown: value => download(new Blob([value], { type: 'text/markdown' }), 'AL-SAFA-prompt.md'),
  import: async fields => {
    const file = await selectFile('.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg,.pdf,.txt,.md,.csv,.json');
    if (!file) return null;
    if (file.size > 64 * 1024 * 1024) throw Error('الحد الأقصى 64 ميغابايت للملف.');
    const id = crypto.randomUUID();
    let extracted = '';
    let notice = '';
    try { extracted = await extract(file); }
    catch { notice = 'تعذّر استخراج النص. يمكنك إضافة ملخص يدوي.'; }
    const ref = { ...fields, id, blob: id, name: file.name, extracted, title: fields.title || file.name,
      updated: new Date().toISOString() };
    const state = { ...current.state, refs: [...current.state.refs, ref] };
    return { ...await commit(state, { ...current.files, [id]: file }), notice };
  },
  clientPhotos: async clientId => {
    const selected = await selectFile('image/png,image/jpeg,image/webp,image/gif,image/avif', true);
    if (!selected?.length) return null;
    if (!current.state.clients.some(client => client.id === clientId)) throw Error('العميل غير متاح.');
    if (selected.some(file => !/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) || file.size > 12 * 1024 * 1024)) {
      throw Error('اختر صور PNG أو JPEG أو WebP أو GIF أو AVIF بحجم 12 ميغابايت أو أقل لكل صورة.');
    }
    const files = { ...current.files };
    const refs = selected.map(file => {
      const id = crypto.randomUUID();
      files[id] = file;
      return { id, clientId, blob: id, name: file.name, title: file.name, clientPhoto: true,
        approved: false, updated: new Date().toISOString() };
    });
    return commit({ ...current.state, refs: [...current.state.refs, ...refs] }, files);
  },
  reference: async ({ id, mode }) => {
    const ref = current.state.refs.find(item => item.id === id);
    const file = current.files[ref?.blob];
    if (mode === 'export' && file) return download(file, ref.name);
    if (mode === 'image' && file?.type?.startsWith('image/')) return URL.createObjectURL(file);
    if (mode === 'open' && /^https?:\/\//i.test(ref?.url || '')) {
      window.open(ref.url, '_blank', 'noopener,noreferrer');
      return true;
    }
  },
  backup: async () => {
    const files = await Promise.all(Object.entries(current.files).map(async ([key, blob]) =>
      [key, { data: await dataUrl(blob), sha256: await hash(blob) }]));
    return download(new Blob([JSON.stringify({ format: 'ALSAFA-WEB/1', state: current.state, files })],
      { type: 'application/json' }), 'AL-SAFA-web-backup.json');
  },
  restore: async () => {
    const file = await selectFile('.json');
    if (!file) return null;
    const backup = JSON.parse(await file.text());
    const s = backup.state;
    if (backup.format !== 'ALSAFA-WEB/1' || s?.version !== 1 || !s.days || !s.settings?.templates ||
      !s.recent || !['clients','projects','tasks','refs','prompts'].every(k => Array.isArray(s[k])) ||
      !Array.isArray(backup.files)) throw Error('نسخة احتياطية غير صالحة للويب.');
    const files = Object.fromEntries(await Promise.all(backup.files.map(async ([key, entry]) => {
      if (!entry.data.startsWith('data:')) throw Error('ملف مرجع غير صالح.');
      const blob = await (await fetch(entry.data)).blob();
      if (await hash(blob) !== entry.sha256) throw Error('تغير محتوى أحد المرفقات.');
      return [key, blob];
    })));
    if (s.refs.some(ref => ref.blob && !(files[ref.blob] instanceof Blob))) throw Error('النسخة تفتقد مرفقًا.');
    return confirm('استبدال بيانات هذا المتصفح بالنسخة المتحقق منها؟') ? commit(s, files) : null;
  },
  importLegacy: async () => {
    const file = await selectFile('.json');
    if (!file) return null;
    const state = migrateLegacy(JSON.parse(await file.text()), new Date().toISOString().slice(0, 10), () => crypto.randomUUID());
    return confirm('استبدال بيانات هذا المتصفح بالنسخة الأولية؟') ? commit(state, {}) : null;
  }
};
window.safa = {
  async run(op, value) {
    try { return { data: await actions[op](value) }; }
    catch (error) { return { error: error.message }; }
  }
};
await import('./ui.mjs');
