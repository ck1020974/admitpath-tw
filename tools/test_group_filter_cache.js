const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../site/app.js'), 'utf8');
const records = require('../site/data/admissions_records.json');
const groups = require('../site/data/group_departments.json');
const ctx = { state: { groups } };
vm.createContext(ctx);
for (const name of ['normalize', 'visibleGroupRows', 'selectedCategoryRows', 'categorySelectionNames', 'groupRowsToNeedles', 'cachedGroupNeedles', 'stripSchoolCampus', 'groupKey', 'withoutCampus', 'isSameDepartmentTrack', 'recordDepartmentKeys', 'matchesGroup', 'getGroupNeedles', 'getCategoryNeedles', 'placementSelectedNeedles']) {
  vm.runInContext(source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))[0], ctx);
}
let builds = 0;
const build = ctx.groupRowsToNeedles;
ctx.groupRowsToNeedles = rows => { builds++; return build(rows); };
// 獨立的參考實作（不經快取）：校名＋系名可包含；只比系名時須同系或同系的分組／主修。
function originalMatch(record, needles) {
  const n = (v) => String(v || '').toLowerCase().replace(/[\s()（）\[\]【】．.、,，:：\-－‐‑–—_＿]/g, '').replace(/臺/g, '台');
  const school = n(String(record.schoolName).replace(/\s*[（(][^（）()]*[）)]\s*$/, ''));
  const inner = String(record.departmentName).match(/招生[（(]([^（）()]+)[）)]/);
  const depts = [n(record.departmentName), ...(inner ? [n(inner[1])] : [])].flatMap(d => [d, d.replace(/[^\s]{2}校區$/, '')]);
  if ([...needles].some(x => x && depts.some(d => (school + d).includes(x) || x.includes(school + d)))) return true;
  return [...needles.departments].some(base => depts.some(d => d === base
    || (base.length >= 3 && d.startsWith(base) && !/系|學程|學院|學士班/.test(d.slice(base.length)))));
}
// Exact result equivalence across every record, including OR and within-group categories.
for (const [selected, categories, within] of [
  [['工程學群'], [], false], [['資訊學群', '工程學群'], [], false],
  [['不分系學群'], [], false], [[], [], false],
  [['工程學群'], ['資訊工程學類'], true],
  [[], ['資訊工程學類'], true],
  [['文史哲學群'], ['資訊工程學類'], false],
]) {
  const rows = groups.filter(row => within ? categories.includes(row.categoryName) && (!selected.length || selected.includes(row.groupName)) : selected.includes(row.groupName) || categories.includes(row.categoryName));
  const oldNeedles = build(rows), before = builds;
  const actual = records.map(r => ctx.matchesGroup(r, ctx.cachedGroupNeedles(selected, categories, within)));
  assert.equal(builds - before, 1, 'Build once per selection, not once per record');
  assert.deepEqual(actual, records.map(r => originalMatch(r, oldNeedles)));
  assert.equal(ctx.cachedGroupNeedles([...selected].reverse(), categories, within), ctx.cachedGroupNeedles(selected, categories, within));
}
assert.equal(ctx.getGroupNeedles('工程學群'), ctx.placementSelectedNeedles({ groups: ['工程學群'], categories: [] }));
assert.equal(ctx.getCategoryNeedles('工程學群', '資訊工程學類'), ctx.cachedGroupNeedles(['工程學群'], ['資訊工程學類'], true));
const psychologyRows = ctx.selectedCategoryRows('社會心理學群', '心理學類');
// 116 簡章起佛光心理學系分成兩組，56 → 58。
assert.equal(psychologyRows.length, 58, 'Psychology includes counseling (incl. 北護生死與健康心理諮商系 from 四技申請), with three cross-listed programs deduplicated');
assert.equal(new Set(psychologyRows.map(r => ctx.normalize(r.schoolDepartmentName))).size, psychologyRows.length);
const psychology = ctx.getCategoryNeedles('社會心理學群', '心理學類');
const expectedPsychology = build(groups.filter(r => ['心理學類', '輔導諮商學類'].includes(r.categoryName)));
assert.deepEqual(records.map(r => ctx.matchesGroup(r, psychology)), records.map(r => originalMatch(r, expectedPsychology)));
for (const [school, department] of [['國立臺灣師範大學', '教育心理與輔導學系'], ['國立嘉義大學', '輔導與諮商學系'], ['國立臺北教育大學', '心理與諮商學系']]) {
  const fixtures = records.filter(r => r.schoolName === school && r.departmentName === department);
  assert.ok(fixtures.length, `Missing fixture ${school} ${department}`);
  assert.ok(fixtures.every(r => ctx.matchesGroup(r, psychology)), `${school} must appear in psychology`);
  assert.ok(psychologyRows.some(r => r.schoolDepartmentName === school + department));
}
assert.equal(ctx.matchesGroup({ schoolName: '國立臺灣大學', departmentName: '中國文學系' }, psychology), false);
// 只比系名時不能因字串包含而誤收：特殊教育學系含「教育學系」、牙醫學系含「醫學系」、日本語文學系含「語文學系」。
const category = (group, name) => ctx.getCategoryNeedles(group, name);
assert.equal(ctx.matchesGroup({ schoolName: '國立臺灣師範大學', departmentName: '特殊教育學系' }, category('外語學群', '英語教育學類')), false);
assert.equal(ctx.matchesGroup({ schoolName: '國立臺灣師範大學', departmentName: '特殊教育學系' }, category('教育學群', '特殊教育學類')), true);
assert.equal(ctx.matchesGroup({ schoolName: '國立臺灣大學', departmentName: '牙醫學系' }, category('醫藥衛生學群', '醫學學類')), false);
assert.equal(ctx.matchesGroup({ schoolName: '國立臺灣大學', departmentName: '日本語文學系' }, category('文史哲學群', '中國語文學類')), false);
// 同系的分組、校區、主修仍算同系；跨系招生組以括號內的系名比對。
assert.equal(ctx.matchesGroup({ schoolName: '測試大學', departmentName: '資訊工程學系(資安組)' }, ctx.getGroupNeedles('資訊學群')), true);
assert.equal(ctx.matchesGroup({ schoolName: '國立臺灣師範大學', departmentName: '晨光招生(生命科學系)' }, ctx.getGroupNeedles('生命科學學群')), true);
assert.equal(ctx.isSameDepartmentTrack('傳統音樂學系', '傳統音樂學系南管樂'), true);
// 學群資料寫「(台北校區)」、招生資料寫「（臺北校區）」，分組夾在系名與校區之間也要對得上。
assert.equal(ctx.matchesGroup({ schoolName: '銘傳大學', departmentName: '廣告暨策略行銷學系（臺北校區）' }, ctx.getGroupNeedles('大眾傳播學群')), true);
assert.equal(ctx.matchesGroup({ schoolName: '實踐大學', departmentName: '應用日文學系商務組(高雄校區)' }, ctx.getGroupNeedles('外語學群')), true);
assert.equal(ctx.isSameDepartmentTrack('教育學系', '特殊教育學系'), false);
assert.equal(ctx.isSameDepartmentTrack('資訊工程學系', '資訊工程學系電機工程學系'), false);
assert.equal(ctx.selectedCategoryRows('社會心理學群', '輔導諮商學類').length, 26, 'Counseling remains a separate official category (incl. 北護生死與健康心理諮商系 from 四技申請)');
const mutable = { schoolName: '測試大學', departmentName: '資訊工程學系' }, it = ctx.getGroupNeedles('資訊學群');
assert.equal(ctx.matchesGroup(mutable, it), true);
mutable.departmentName = '中國文學系';
assert.equal(ctx.matchesGroup(mutable, it), false, 'Record name changes must invalidate a match');
const previous = ctx.getGroupNeedles('工程學群');
ctx.state.groups = [...groups];
assert.notEqual(ctx.getGroupNeedles('工程學群'), previous, 'Reloaded dataset must not reuse stale cache');
const engineering = groups.filter(r => r.groupName === '工程學群');
let start = performance.now();
for (const r of records.slice(0, 100)) originalMatch(r, build(engineering));
const original100 = performance.now() - start;
ctx.state.groups = [...groups];
start = performance.now();
const first = records.filter(r => ctx.matchesGroup(r, ctx.getGroupNeedles('工程學群')));
const cold = performance.now() - start;
start = performance.now();
const again = records.filter(r => ctx.matchesGroup(r, ctx.getGroupNeedles('工程學群')));
const warm = performance.now() - start;
assert.deepEqual(first, again);
console.log(JSON.stringify({ passed: true, records: records.length, cases: 7, engineeringMatches: first.length, original100Ms: Math.round(original100), cachedFullColdMs: Math.round(cold), cachedFullWarmMs: Math.round(warm) }));
