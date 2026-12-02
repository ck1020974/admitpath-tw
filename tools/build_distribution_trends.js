'use strict';
// 串接 113–115 學年度分發入學各系組最低錄取分數，供分析成績變化趨勢，並列出某年缺少的系組與可能原因。
// 分發會每年重編系組代碼，因此以「校名＋系組名」串接，而不是代碼。
// 用法：node tools/build_distribution_trends.js
// 輸出：site/data/distribution_trends_113_115.json
//       docs/audits/113-115-distribution-coverage.md、.csv（缺少系組清單，需人工確認的已標示）
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'site', 'data');
const auditDir = path.join(root, 'docs', 'audits');
const YEARS = [113, 114, 115];

const results = {
  ...JSON.parse(fs.readFileSync(path.join(dataDir, 'distribution_results.json'), 'utf8')),
  ...JSON.parse(fs.readFileSync(path.join(dataDir, 'distribution_results_113.json'), 'utf8')),
};
const byYear = Object.fromEntries(YEARS.map((year) => [year, []]));
for (const [key, row] of Object.entries(results)) {
  const year = Number(key.slice(0, 3));
  if (byYear[year]) byYear[year].push(row);
}

const norm = (value) => String(value || '').replace(/[()（）\s\-－、．.]/g, '').replace(/臺/g, '台');
// 校名更改：舊名 → 新名（比對時視為同一校）。
const SCHOOL_ALIASES = { 馬偕醫學院: '馬偕醫學大學' };
const schoolNorm = (name) => norm(SCHOOL_ALIASES[name] || name);
const programKey = (row) => `${schoolNorm(row.schoolName)}|${norm(row.departmentName)}`;
const baseName = (name) => {
  const match = norm(name).match(/^(.*?(學士學位學程|學士班|學系|系|學程))/);
  return match ? match[1] : norm(name);
};
const bigrams = (text) => new Set([...text].map((_, i) => text.slice(i, i + 2)).filter((gram) => gram.length === 2));
const weightKey = (text) => String(text || '').split(/\s+/).filter(Boolean).sort().join(' ');
const scoreValue = (text) => (/^\d+(\.\d+)?$/.test(text || '') ? Number(text) : null);

const index = Object.fromEntries(YEARS.map((year) => [year, new Map(byYear[year].map((row) => [programKey(row), row]))]));

function relatedPrograms(row, year) {
  const grams = bigrams(norm(row.departmentName));
  return byYear[year]
    .filter((other) => schoolNorm(other.schoolName) === schoolNorm(row.schoolName))
    .map((other) => {
      const otherGrams = bigrams(norm(other.departmentName));
      const shared = [...grams].filter((gram) => otherGrams.has(gram)).length;
      return { other, sameBase: baseName(other.departmentName) === baseName(row.departmentName), similarity: shared / Math.max(1, Math.min(grams.size, otherGrams.size)) };
    })
    .filter((item) => item.sameBase || item.similarity >= 0.6)
    .sort((a, b) => (b.sameBase - a.sameBase) || (b.similarity - a.similarity))
    .slice(0, 4);
}

// 推測某系組在另一年缺少的原因（以名稱比對，屬推測，非官方說明）。
function explainAbsence(row, year) {
  if (!byYear[year].some((other) => schoolNorm(other.schoolName) === schoolNorm(row.schoolName))) {
    return { reason: 'school_absent', label: '該校該年未參加分發入學', related: [] };
  }
  const related = relatedPrograms(row, year);
  const names = related.map(({ other }) => `${other.programCode} ${other.departmentName}`);
  if (related.some((item) => item.sameBase)) return { reason: 'regrouped', label: '系組調整（同系分組、合併或組名更動）', related: names };
  if (related.length) return { reason: 'renamed', label: '疑似更名（名稱相近，需人工確認）', related: names };
  return { reason: 'unmatched', label: '查無相近系組（多為新設或停招，需人工確認）', related: [] };
}

const programs = [];
const used = Object.fromEntries(YEARS.map((year) => [year, new Set()]));
for (const year of [...YEARS].reverse()) {
  for (const row of byYear[year]) {
    const key = programKey(row);
    if (used[year].has(key)) continue;
    const years = {};
    for (const y of YEARS) {
      const match = index[y].get(key);
      if (!match) continue;
      used[y].add(key);
      years[y] = {
        programCode: match.programCode,
        regularMinScore: scoreValue(match.regularMinScore),
        admittedCount: Number(match.admittedCount) || 0,
        weightedSubjectsCompact: match.weightedSubjectsCompact,
        regularTieBreak: match.regularTieBreak || '',
      };
    }
    const present = YEARS.filter((y) => years[y]);
    const weights = new Set(present.map((y) => weightKey(years[y].weightedSubjectsCompact)));
    programs.push({
      schoolName: row.schoolName,
      departmentName: row.departmentName,
      years,
      // 採計科目或加權不同時，總分不能直接比較。
      sameWeightsAcrossYears: weights.size === 1,
      missingYears: YEARS.filter((y) => !years[y]).map((y) => ({ year: y, ...explainAbsence(row, y) })),
    });
  }
}
programs.sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'zh-Hant') || a.departmentName.localeCompare(b.departmentName, 'zh-Hant'));

const allYears = programs.filter((program) => YEARS.every((y) => program.years[y]));
const tally = (rows) => rows.reduce((acc, row) => ((acc[row.label] = (acc[row.label] || 0) + 1), acc), {});
const missing113 = programs.filter((p) => !p.years[113] && (p.years[114] || p.years[115]))
  .map((p) => ({ program: p, ...p.missingYears.find((m) => m.year === 113) }));
const closedAfter113 = programs.filter((p) => p.years[113] && !p.years[115])
  .map((p) => ({ program: p, ...p.missingYears.find((m) => m.year === 115) }));

const summary = {
  counts: Object.fromEntries(YEARS.map((y) => [y, byYear[y].length])),
  linkedAllThreeYears: allYears.length,
  linkedAllThreeYearsSameWeights: allYears.filter((p) => p.sameWeightsAcrossYears).length,
  missingIn113: missing113.length,
  missingIn113ByReason: tally(missing113),
  in113ButNotIn115: closedAfter113.length,
  in113ButNotIn115ByReason: tally(closedAfter113),
};

fs.writeFileSync(path.join(dataDir, 'distribution_trends_113_115.json'), `${JSON.stringify({
  description: '113–115 學年度分發入學各系組一般生最低錄取分數，以校名＋系組名串接；sameWeightsAcrossYears 為 false 時三年採計或加權不同，分數不宜直接比較。',
  sources: YEARS.map((y) => `https://www.uac.edu.tw/${y}data/${y}_result_school_data.pdf`),
  summary,
  programs,
})}\n`);

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const csvRows = [['類型', '校名', '系組名', '114代碼', '115代碼', '113代碼', '推測原因', '相關系組']];
for (const item of missing113) {
  csvRows.push(['113 缺少', item.program.schoolName, item.program.departmentName, item.program.years[114]?.programCode, item.program.years[115]?.programCode, '', item.label, item.related.join(' / ')]);
}
for (const item of closedAfter113) {
  csvRows.push(['113 有、115 沒有', item.program.schoolName, item.program.departmentName, item.program.years[114]?.programCode, '', item.program.years[113].programCode, item.label, item.related.join(' / ')]);
}
fs.mkdirSync(auditDir, { recursive: true });
fs.writeFileSync(path.join(auditDir, '113-115-distribution-coverage.csv'), `﻿${csvRows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`);

const lines = [
  '# 113–115 學年度分發入學系組比對',
  '',
  `來源：大學分發委員會各系組最低錄取標準一覽表（${YEARS.join('、')} 學年度）。分發每年重編系組代碼，因此以校名＋系組名串接。`,
  '',
  '| 學年度 | 系組數 |', '| --- | --- |',
  ...YEARS.map((y) => `| ${y} | ${summary.counts[y]} |`),
  '',
  `- 三年都有的系組：${summary.linkedAllThreeYears}，其中三年採計與加權相同、分數可直接比較：${summary.linkedAllThreeYearsSameWeights}`,
  `- 114 或 115 有、113 沒有：${summary.missingIn113}`,
  ...Object.entries(summary.missingIn113ByReason).map(([label, n]) => `  - ${label}：${n}`),
  `- 113 有、115 沒有：${summary.in113ButNotIn115}`,
  ...Object.entries(summary.in113ButNotIn115ByReason).map(([label, n]) => `  - ${label}：${n}`),
  '',
  '原因由名稱比對推測，不是官方說明；「疑似更名」與「查無相近系組」請人工確認。完整清單見同目錄的 CSV。',
  '',
  '## 113 缺少、且不是同系分組調整的系組',
  '',
  '| 首次出現 | 校名 | 系組名 | 推測原因 | 113 相關系組 |', '| --- | --- | --- | --- | --- |',
  ...missing113.filter((item) => item.reason !== 'regrouped').map((item) => `| ${item.program.years[114] ? 114 : 115} | ${item.program.schoolName} | ${item.program.departmentName} | ${item.label} | ${item.related.join('、') || '—'} |`),
  '',
];
fs.writeFileSync(path.join(auditDir, '113-115-distribution-coverage.md'), lines.join('\n'));
console.log(JSON.stringify(summary, null, 2));
