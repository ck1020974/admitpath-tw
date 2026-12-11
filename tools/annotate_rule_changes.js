'use strict';
// 簡章剛公告、還沒有篩選與錄取結果的年度：標記 resultsPending，並逐校系比對與前一年的規則差異（ruleChanges）。
// 網站據此在詳情頁列出「今年有什麼不同」，落點分析與近三年趨勢則略過這些尚無結果的年度。
// 用法：node tools/annotate_rule_changes.js 116
//   結果公布、匯入當年篩選結果後，改用：node tools/annotate_rule_changes.js --clear 116
// 只改寫 site/data/records/{年度}_{個人申請、繁星推薦、四技申請}.json。
const fs = require('node:fs');
const path = require('node:path');

const recordsDir = path.resolve(__dirname, '../site/data/records');
const CHANNELS = ['personal_application', 'star_recommendation', 'tech_application'];
const EMPTY = new Set(['', '-', '--', '---', '無', 'null', 'undefined']);

const clean = (value) => String(value ?? '').replace(/\s+/g, '').trim();
const show = (value) => (EMPTY.has(clean(value)) ? '無' : clean(value));
// 前一年依性別拆成（男）（女）兩列的校系（split_gender_programs.py），名稱比對時去掉性別後綴。
const nameKey = (record) => `${clean(record.schoolName)}|${clean(record.departmentName).replace(/[（(][男女][)）]$/, '')}`;
const read = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []);
const write = (file, records) => fs.writeFileSync(file, `[${records.map((record) => JSON.stringify(record)).join(',\n')}]\n`);

function change(list, item, from, to) {
  if (show(from) !== show(to)) list.push({ item, from: show(from), to: show(to) });
}

// 分則的加權寫成「*1.50」，畫面上寫成「×1.5」。
function weight(value) {
  const number = Number(clean(value).replace(/^[*×xX]/, ''));
  return Number.isFinite(number) && clean(value) && !EMPTY.has(clean(value)) ? `×${number}` : value;
}

// 個人申請：檢定、篩選倍率、採計（加權）逐科比較。
function applySubjects(record) {
  const map = new Map();
  for (const row of record.cacDetail?.screeningSubjects || []) map.set(clean(row.subject), row);
  return map;
}

function compareApply(prev, next, changes) {
  const a = applySubjects(prev);
  const b = applySubjects(next);
  for (const subject of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(subject) || {};
    const y = b.get(subject) || {};
    change(changes, `${subject}檢定`, x.standard, y.standard);
    change(changes, `${subject}篩選倍率`, x.screening_multiplier, y.screening_multiplier);
    change(changes, `${subject}採計`, weight(x.score_weight), weight(y.score_weight));
  }
  change(changes, '學測成績占比', prev.cacDetail?.academicPercentage, next.cacDetail?.academicPercentage);
  const stage = (record) => (record.cacDetail?.secondStageItems || []).map((item) => `${clean(item.item)}${clean(item.percentage)}`).join('、');
  change(changes, '指定項目甄試', stage(prev), stage(next));
  change(changes, '術科考試', prev.examRequired, next.examRequired);
}

function compareStar(prev, next, changes) {
  const tests = (record) => new Map((record.cacDetail?.testRequirements || []).map((item) => [clean(item.subject), item.standard]));
  const a = tests(prev);
  const b = tests(next);
  for (const subject of new Set([...a.keys(), ...b.keys()])) change(changes, `${subject}檢定`, a.get(subject), b.get(subject));
  change(changes, '學群', prev.starGroup, next.starGroup);
  const order = (record) => (record.cacDetail?.distributionOrder || []).map((item) => clean(item).replace(/^\d+[、.]/, '')).join('→');
  change(changes, '分發比序', order(prev), order(next));
}

function compareTech(prev, next, changes) {
  change(changes, '學測採計', prev.weightedSubjectsText, next.weightedSubjectsText);
  const stage = (record) => (record.techApplication?.secondStageItems || []).filter((item) => item.percentage)
    .map((item) => `${clean(item.item)}${item.percentage}%`).join('、');
  change(changes, '複試成績比例', stage(prev), stage(next));
}

function annotate(year) {
  for (const channel of CHANNELS) {
    const file = path.join(recordsDir, `${year}_${channel}.json`);
    const records = read(file);
    if (!records.length) continue;
    const previous = read(path.join(recordsDir, `${year - 1}_${channel}.json`));
    const byCode = new Map(previous.map((record) => [record.programCode, record]));
    const byName = new Map(previous.map((record) => [nameKey(record), record]));
    let linked = 0;
    let changed = 0;
    for (const record of records) {
      record.resultsPending = true;
      // 代碼每年可能重新分配，同代碼還要同校同系名才算同一個校系；代碼改了但名稱相同也接得上。
      const sameCode = byCode.get(record.programCode);
      const prev = sameCode && nameKey(sameCode) === nameKey(record) ? sameCode : byName.get(nameKey(record));
      if (!prev) {
        record.ruleChanges = { previousYear: year - 1, isNew: true, changes: [] };
        continue;
      }
      const changes = [];
      // 依性別拆列的名額是各性別的名額，和整系名額不能直接比。
      if (!prev.genderGroup) {
        change(changes, '招生名額', prev.quota, record.quota);
        if (channel !== 'star_recommendation') change(changes, '預計甄試人數', prev.expectedSecondStageCount, record.expectedSecondStageCount);
      }
      if (channel === 'personal_application') compareApply(prev, record, changes);
      if (channel === 'star_recommendation') compareStar(prev, record, changes);
      if (channel === 'tech_application') compareTech(prev, record, changes);
      record.ruleChanges = { previousYear: year - 1, previousId: prev.id, previousProgramCode: prev.programCode, changes };
      linked += 1;
      if (changes.length) changed += 1;
    }
    write(file, records);
    console.log(`${year} ${channel}：${records.length} 校系，對應到 ${year - 1} 的 ${linked} 個，其中 ${changed} 個規則有變動，新增 ${records.length - linked} 個`);
  }
}

function clear(year) {
  for (const channel of CHANNELS) {
    const file = path.join(recordsDir, `${year}_${channel}.json`);
    const records = read(file);
    if (!records.length) continue;
    for (const record of records) delete record.resultsPending;
    write(file, records);
    console.log(`${year} ${channel}：已移除 resultsPending（ruleChanges 保留）`);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const years = args.filter((arg) => /^\d{3}$/.test(arg)).map(Number);
  if (!years.length) {
    console.error('用法：node tools/annotate_rule_changes.js [--clear] 年度');
    process.exit(1);
  }
  years.forEach(args.includes('--clear') ? clear : annotate);
}

module.exports = { annotate, clear };
