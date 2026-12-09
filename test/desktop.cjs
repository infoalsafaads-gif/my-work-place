const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const packaged = process.argv[2];
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'alsafa-test-'));
const backup = path.join(workspace, 'test.alsafa');
const rami = path.join(workspace, 'rami-test.pdf');
const other = path.join(workspace, 'other-test.txt');
const profile = path.join(workspace, 'profile');
const inspect = path.join(process.cwd(), 'test-results');
let app;
let page;

function makePdf(message) {
  const stream = 'BT /F1 16 Tf 20 70 Td (' + message + ') Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Count 1/Kids[3 0 R]>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 280 120]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    '<</Length ' + stream.length + '>>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  return pdf + 'xref\n0 6\n0000000000 65535 f \n' +
    offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n' + xref + '\n%%EOF\n';
}

const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' });
const heading = name => page.getByRole('heading', { name, exact: true });
const fill = (name, value, root = page) => root.getByLabel(name, { exact: true }).fill(value);

async function launch() {
  app = await electron.launch({
    ...(packaged ? { executablePath: packaged, args: [] } : { args: [process.cwd()] }),
    env: { ...process.env, AL_SAFA_TEST_DATA: profile },
    timeout: 35000
  });
  app.on('console', message => {
    if (message.type() === 'error') console.error(message.text());
  });
  page = await app.firstWindow();
  page.on('pageerror', error => console.error(error));
  await heading('اليوم').waitFor();
}

async function native(dialogs) {
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.open] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.save });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, dialogs);
}

async function addReference(client, filepath, name) {
  await native({ open: filepath });
  await button('العملاء').click();
  await button(client).click();
  await button('إضافة مرجع').click();
  await button('استيراد ملف').click();
  const dialog = page.getByRole('dialog');
  await fill('عنوان المرجع', name, dialog);
  await dialog.getByLabel('الحالة', { exact: true }).selectOption('approved');
  await button('اختر الملف واحفظ', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText(name, { exact: true }).waitFor();
}

async function setColor(value) {
  await button('العملاء').click();
  await button(/رامي ماركت.*Rami Market/).click();
  await button('تعديل الهوية').click();
  const dialog = page.getByRole('dialog');
  await fill('الألوان', value, dialog);
  await button('حفظ', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
}

async function generate() {
  await button('مولّد البرومبت').click();
  await fill('اكتب طلبك', 'اعمل لي بوست عرض نهاية الأسبوع لرامي ماركت');
  assert.equal(await page.getByLabel('العميل المختار', { exact: true }).inputValue(), '3');
  await button('ولّد البرومبت').click();
  await heading('البرومبت الجاهز').waitFor();
  await page.waitForFunction(() => document.querySelector('#promptBody')?.value.includes('DEMO_RAMI_PDF'));
  const output = await page.getByLabel('نص قابل للتحرير', { exact: true }).inputValue();
  assert.match(output, /DEMO_RAMI_PDF/);
  assert.doesNotMatch(output, /DEMO_OTHER_CLIENT/);
  return output;
}

async function testDesktop() {
  fs.writeFileSync(rami, makePdf('DEMO_RAMI_PDF'));
  fs.writeFileSync(other, 'DEMO_OTHER_CLIENT');
  await launch();
  if (packaged) {
    await button('الإعدادات').click();
    await heading('بيانات التطبيق').waitFor();
    assert.match(await page.locator('p[dir=ltr]').innerText(), /AL SAFA.*workspace/);
    console.log('Installed Windows executable opened with a production data directory.');
    return;
  }

  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  await addReference(/رامي ماركت.*Rami Market/, rami, 'تجريبي — مرجع رامي المعتمد');
  await addReference('هاتلو', other, 'تجريبي — مرجع عميل آخر');
  fs.unlinkSync(rami);
  fs.unlinkSync(other);
  const first = await generate();
  assert.match(first, /ألوان الهوية.*بانتظار التأكيد/);
  await setColor('#7360C8 DEMO_BRAND');
  await button('مولّد البرومبت').click();
  await button('ولّد البرومبت').click();
  await page.waitForFunction(() => document.querySelector('#promptBody')?.value.includes('DEMO_BRAND'));
  await button('حفظ نسخة في السجل').click();
  await page.getByText('تم حفظ نسخة في السجل.', { exact: true }).waitFor();
  if (process.env.CI) {
    fs.mkdirSync(inspect, { recursive: true });
    await page.screenshot({ path: path.join(inspect, 'generator.png') });
  }
  console.log('PDF text, copied file, client isolation, identity update and prompt history verified.');

  await button('اليوم').click();
  await fill('هدف جديد', 'تجريبي — هدف اليوم');
  await button('إضافة').click();
  await page.getByText('تجريبي — هدف اليوم', { exact: true }).waitFor();
  const goal = page.getByRole('checkbox', { name: 'تجريبي — هدف اليوم' });
  await goal.check();
  await button('مهمة عامة').click();
  const dialog = page.getByRole('dialog');
  await fill('عنوان المهمة', 'تجريبي — مهمة ومتابعة', dialog);
  const date = await page.getByLabel('التاريخ', { exact: true }).inputValue();
  await fill('الموعد', date, dialog);
  await fill('موعد المتابعة', date, dialog);
  await fill('الإجراء التالي', 'تجريبي — راجع القائمة', dialog);
  await button('حفظ', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('تجريبي — مهمة ومتابعة', { exact: true }).first().waitFor();
  await app.close();
  await launch();
  assert.ok(await page.getByRole('checkbox', { name: 'تجريبي — هدف اليوم' }).isChecked());
  await page.getByRole('heading', { name: 'المتابعات المستحقة' }).locator('../..')
    .getByRole('button', { name: /تجريبي — مهمة ومتابعة/ }).waitFor();
  assert.match(await generate(), /DEMO_BRAND/);
  console.log('Daily goal, task, follow-up and brand data persisted after relaunch.');

  await native({ save: backup });
  await button('الإعدادات').click();
  await button('تصدير نسخة احتياطية').click();
  await page.getByText('تم تصدير النسخة الاحتياطية.', { exact: true }).waitFor();
  assert.ok(fs.statSync(backup).size > 200);
  await setColor('#BB0000 DEMO_REPLACEMENT');
  const invalid = path.join(workspace, 'broken.alsafa');
  fs.writeFileSync(invalid, 'DEMO_INVALID_BACKUP');
  await native({ open: invalid });
  await button('الإعدادات').click();
  await button('استعادة نسخة').click();
  await page.getByText(/تعذّر التحقق من النسخة الاحتياطية/).waitFor();
  await button('العملاء').click();
  await button(/رامي ماركت.*Rami Market/).click();
  await page.getByText('#BB0000 DEMO_REPLACEMENT', { exact: true }).waitFor();
  await button('الإعدادات').click();
  const attachments = path.join(profile, 'workspace', 'attachments');
  for (const file of fs.readdirSync(attachments)) fs.unlinkSync(path.join(attachments, file));
  await native({ open: backup });
  await button('استعادة نسخة').click();
  await page.getByText('تمت استعادة البيانات والمرفقات.', { exact: true }).waitFor();
  assert.equal(fs.readdirSync(attachments).length, 2);
  const restored = await generate();
  assert.match(restored, /DEMO_BRAND/);
  assert.doesNotMatch(restored, /DEMO_REPLACEMENT/);
  console.log('Backup restored database and missing file copies; corrupt backup was rejected.');
}

testDesktop().catch(async error => {
  console.error(error);
  if (page && !page.isClosed()) {
    fs.mkdirSync(inspect, { recursive: true });
    await page.screenshot({ path: path.join(inspect, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(inspect, 'failure.html'), await page.content().catch(() => ''));
  }
  process.exitCode = 1;
}).finally(async () => {
  if (app) await app.close().catch(() => {});
  fs.rmSync(workspace, { recursive: true, force: true });
});
