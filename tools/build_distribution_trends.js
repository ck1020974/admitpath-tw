'use strict';
// 串接 113–115 學年度分發入學各系組最低錄取分數，供分析成績變化趨勢，並列出某年缺少的系組與可能原因。
// 分發會每年重編系組代碼，因此以「校名＋系組名」串接（邏輯見 trend_linking.js）。
// 用法：node tools/build_distribution_trends.js
// 輸出：site/data/distribution_trends_113_115.json
//       docs/audits/113-115-distribution-coverage.md、.csv
// 人工確認的更名對照：tools/distribution_program_links.json（由 distribution_rename_review.py import 產生）
const path = require('node:path');
const { YEARS, dataDir, readJson, buildTrends } = require('./trend_linking');

const results = {
  ...readJson(path.join(dataDir, 'distribution_results.json'), {}),
  ...readJson(path.join(dataDir, 'distribution_results_113.json'), {}),
};
const rowsByYear = Object.fromEntries(YEARS.map((year) => [year, []]));
for (const [key, row] of Object.entries(results)) {
  const year = Number(key.slice(0, 3));
  if (rowsByYear[year]) rowsByYear[year].push(row);
}

// 名額：114/115 來自網站的分發紀錄（招生簡章），113 來自分發會「登記相關資訊：系組代碼及核定名額」
// （tools/build_uac_inform_quota.py 產生的 distribution_quota_113.json）。代碼為該年度代碼。
const quotaByYear = Object.fromEntries(YEARS.map((year) => {
  const map = new Map();
  for (const record of readJson(path.join(dataDir, 'records', `${year}_exam_distribution.json`), [])) {
    if (record.programCode && record.quota) map.set(record.programCode, record.quota);
  }
  for (const [code, item] of Object.entries(readJson(path.join(dataDir, `distribution_quota_${year}.json`), { programs: {} }).programs)) {
    if (!map.has(code)) map.set(code, item.quota);
  }
  return [year, map];
}));
for (const year of YEARS) for (const row of rowsByYear[year]) row.quota = quotaByYear[year].get(row.programCode) || '';

const scoreValue = (text) => (/^\d+(\.\d+)?$/.test(text || '') ? Number(text) : null);
const weightKey = (text) => String(text || '').split(/\s+/).filter(Boolean).sort().join(' ');

const summary = buildTrends({
  channelLabel: '分發入學',
  slug: 'distribution',
  rowsByYear,
  entry: (row) => ({
    quota: Number(row.quota) || null,
    regularMinScore: scoreValue(row.regularMinScore),
    admittedCount: Number(row.admittedCount) || 0,
    weightedSubjectsCompact: row.weightedSubjectsCompact,
    regularTieBreak: row.regularTieBreak || '',
  }),
  // 採計科目或加權不同時，總分不能直接比較。
  comparableKey: (entry) => weightKey(entry.weightedSubjectsCompact),
  description: '113–115 學年度分發入學各系組一般生最低錄取分數，以校名＋系組名串接；comparableAcrossYears 為 false 時三年採計或加權不同，分數不宜直接比較。',
  sources: YEARS.map((y) => `https://www.uac.edu.tw/${y}data/${y}_result_school_data.pdf`),
});
console.log(JSON.stringify(summary, null, 2));
