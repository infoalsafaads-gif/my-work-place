import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateLegacy } from '../src/migrate.mjs';
import { initialState, findClients, generate, dailyGroups, suggestKind } from '../src/core.mjs';

const request = 'اعمل لي بوست عرض نهاية الأسبوع لرامي ماركت';

function fixture() {
  const s = initialState();
  s.projects = [{ id: 'weekend', clientId: '3', title: 'مشروع تجريبي', summary: 'ملخص المشروع المستهدف' },
    { id: 'other', clientId: '3', title: 'مشروع آخر', summary: 'ملخص المشروع المعزول' },
    { id: 'hatlo', clientId: '2', title: 'مشروع هاتلو', summary: 'ملخص عميل مختلف' }];
  s.refs = [
    { id: 'a', clientId: '3', projectId: 'weekend', title: 'مرجع عرض نهاية الأسبوع', approved: true, summary: 'TEST_RAMIMARKET', name: 'rami.txt' },
    { id: 'b', clientId: '2', title: 'مرجع عرض نهاية الأسبوع', approved: true, summary: 'TEST_OTHER' },
    { id: 'c', clientId: '3', title: 'مسودة', approved: false, summary: 'TEST_DRAFT' },
    { id: 'd', clientId: '3', projectId: 'other', title: 'مرجع مشروع آخر', approved: true, summary: 'TEST_WRONG_PROJECT' }
  ];
  return s;
}

test('detects Arabic, Latin and aliases, including ambiguity and an unknown request', () => {
  const s = fixture();
  s.clients[1].aliases = 'هاتلو للتجربة\nHATLO';
  assert.deepEqual(findClients(request, s.clients).map(c => c.id), ['3']);
  assert.deepEqual(findClients('design for RAMI Market', s.clients).map(c => c.id), ['3']);
  assert.deepEqual(findClients('بوست HATLO ورامي ماركت', s.clients).map(c => c.id), ['2','3']);
  assert.equal(findClients('بوست عام', s.clients).length, 0);
  s.clients[2].archived = true;
  assert.equal(findClients(request, s.clients).length, 0);
  assert.equal(suggestKind('جهّز برومبت لتطوير صفحة عروض لرامي ماركت'), 'code');
});

test('scopes approved references and keeps attachment metadata', () => {
  const s = fixture();
  const result = generate(s, { request, clientId: '3', projectId: 'weekend', kind: 'design' });
  assert.match(result.body, /TEST_RAMIMARKET/);
  assert.match(result.body, /ملخص المشروع المستهدف/);
  assert.doesNotMatch(result.body, /TEST_OTHER|TEST_DRAFT|TEST_WRONG_PROJECT|ملخص المشروع المعزول/);
  assert.deepEqual(result.refs.map(ref => ref.name), ['rami.txt']);
  assert.throws(() => generate(s, { request, clientId: '3', projectId: 'hatlo', kind: 'design' }));
  assert.doesNotMatch(generate(s, { request, clientId: '', kind: 'design' }).body, /TEST_/);
});

test('shows missing facts and reads changed identity at generation time', () => {
  const s = fixture();
  const input = { request, clientId: '3', kind: 'design' };
  const original = generate(s, input);
  assert.ok(original.missing.includes('ألوان الهوية'));
  assert.ok(original.missing.some(m => m.startsWith('تفاصيل العرض')));
  s.clients[2].colors = '#7360C8 TEST_COLOR';
  const updated = generate(s, { ...input, facts: { offer: 'عرض تجريبي مؤكد' } });
  assert.match(updated.body, /TEST_COLOR|عرض تجريبي مؤكد/);
  assert.ok(!updated.missing.includes('ألوان الهوية') && !updated.missing.some(m => m.startsWith('تفاصيل العرض')));
});

test('groups daily tasks, overdue tasks, follow-ups and review work', () => {
  const groups = dailyGroups([
    { id: 'today', due: '2026-12-09', status: 'جديدة' },
    { id: 'late', due: '2026-12-08', follow: '2026-12-09', status: 'قيد التنفيذ' },
    { id: 'review', follow: '2026-12-08', status: 'للمراجعة' },
    { id: 'done', due: '2026-12-09', follow: '2026-12-09', status: 'مكتملة' }
  ], '2026-12-09');
  assert.deepEqual(Object.values(groups).map(list => list.map(t => t.id)),
    [['today'], ['late'], ['late', 'review'], ['review']]);
});

test('migrates the original desktop JSON without treating a workflow stage as delivery', () => {
  let serial = 0;
  const old = {
    clients: [{ id: 3, name: 'رامي ماركت', alias: 'Rami Market', identity: 'هوية تجريبية', refs: 'مرجع تجريبي' }],
    tasks: [{ title: 'تجريبي', client: '3', project: 'مشروع', status: 'اعتماد وتسليم', follow: '2026-12-09' }],
    goals: [{ text: 'هدف تجريبي', done: true, date: '2026-12-09T10:00:00Z' }],
    history: [{ text: 'برومبت تجريبي' }]
  };
  const s = migrateLegacy(old, '2026-12-09', () => 'id-' + ++serial);
  assert.equal(s.projects.length, 1);
  assert.equal(s.projects[0].delivery, undefined);
  assert.equal(s.tasks[0].projectId, s.projects[0].id);
  assert.equal(s.refs[0].clientId, '3');
  assert.ok(s.days['2026-12-09'].goals[0].done);
  assert.equal(s.prompts[0].body, 'برومبت تجريبي');
});
