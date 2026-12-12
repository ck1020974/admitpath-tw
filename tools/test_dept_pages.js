'use strict';
// 校系靜態頁（tools/build_dept_pages.js）：最新年度的個申、繁星每個校系都有一頁，表格與網站詳情頁同一組函式產生，
// 往年代碼轉址到現在的校系頁，網站詳情的「校系頁」連結指向實際存在的頁面。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('./build_dept_pages');

const root = path.resolve(__dirname, '..');
const dept = path.join(root, 'site/dept');
const result = build();
const records = require('../site/data/admissions_records.json');
const read = (relative) => fs.readFileSync(path.join(dept, relative), 'utf8');

for (const [key, slug] of [['personal_application', 'apply'], ['star_recommendation', 'star']]) {
  const own = records.filter((r) => r.channelKey === key && !r.militaryAdmission && r.programCode);
  const year = Math.max(...own.map((r) => r.year));
  const current = own.filter((r) => r.year === year);
  for (const record of current) {
    const html = read(`${slug}/${record.programCode}/index.html`);
    assert(html.includes(`<link rel="canonical" href="https://ck1020974.github.io/admitpath-tw/dept/${slug}/${record.programCode}/">`), record.id);
    assert(html.includes('<h1>') && html.includes('class="detail-body dept-detail"'), record.id);
    assert(html.includes(`#workbench?record=${encodeURIComponent(record.id)}`), record.id);
    assert(!/undefined|NaN|\[object Object\]/.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), `${record.id} 有未處理的值`);
  }
  // 每個學校頁列出該校全部校系。
  for (const code of new Set(current.map((r) => r.schoolCode))) {
    const html = read(`${slug}/school-${code}/index.html`);
    current.filter((r) => r.schoolCode === code).forEach((r) => assert(html.includes(`href="../${r.programCode}/"`), r.id));
  }
  // 轉址頁指向存在的校系頁，且不會蓋掉今年的校系頁。
  const codes = new Set(current.map((r) => r.programCode));
  for (const entry of fs.readdirSync(path.join(dept, slug))) {
    if (entry.startsWith('school-') || entry === 'index.html' || codes.has(entry)) continue;
    const html = read(`${slug}/${entry}/index.html`);
    const target = /url=\.\.\/([^/]+)\//.exec(html)?.[1];
    assert(target && codes.has(target), `${slug}/${entry} 轉址到不存在的頁面`);
    assert(html.includes('noindex'));
  }
}

// 網站詳情的「校系頁」連結：只給最新年度的個申、繁星，且頁面存在。
const source = fs.readFileSync(path.join(root, 'site/app.js'), 'utf8');
const ctx = { state: { records } };
vm.createContext(ctx);
for (const name of ['newestYearByChannel', 'detailPagePath']) vm.runInContext(source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))[0], ctx);
let linked = 0;
for (const record of records) {
  const page = ctx.detailPagePath(record);
  if (!page) continue;
  linked += 1;
  assert(fs.existsSync(path.join(root, 'site', page, 'index.html')), page);
}
assert.equal(linked, result.pages);
console.log(`Department pages: ${result.pages} pages, ${result.redirects} redirects, canonical/breadcrumb/school lists/redirects and drawer links passed.`);
