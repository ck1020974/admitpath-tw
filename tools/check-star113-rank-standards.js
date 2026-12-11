'use strict';
// 驗證 tools/star113_rank_standards.json：
// 1. 各級距校數與整理表相同（前20% 11 校、前30% 12 校、前40% 5 校、前50% 35 校；整理表的「明道」不在 113 繁星名單）。
// 2. 每個校碼都在官方 113 繁星錄取標準內。
// 3. 官方 113 錄取標準中，各校系第一、二輪錄取者的在校學業百分比都不超過該校標準。
// 用法：node tools/check-star113-rank-standards.js
const path = require('node:path');
const { dataDir, readJson } = require('./trend_linking');

const data = readJson(path.join(__dirname, 'star113_rank_standards.json'), null);
const rows = readJson(path.join(dataDir, 'star_admission_results_113.json'), { rows: [] }).rows;
const fail = (message) => { console.error(message); process.exitCode = 1; };
const percent = (text) => Number(String(text).replace(/[^\d.]/g, ''));

const tiers = {};
for (const value of Object.values(data.standards)) tiers[value] = (tiers[value] || 0) + 1;
// 整理表 64 校（不含不在 113 名單的明道）＋另行查證的 022 高師大（前40%）、026 中山醫（前50%）。
const expected = { '前 20%': 11, '前 30%': 12, '前 40%': 6, '前 50%': 36 };
for (const [tier, count] of Object.entries(expected)) if (tiers[tier] !== count) fail(`${tier} 應有 ${count} 校，實際 ${tiers[tier] || 0}`);

const schools = new Map(rows.map((row) => [row.schoolCode, row.schoolName]));
for (const code of Object.keys(data.standards)) if (!schools.has(code)) fail(`校碼 ${code} 不在 113 繁星錄取標準`);

let checked = 0;
for (const row of rows) {
  const standard = data.standards[row.schoolCode];
  if (!standard) continue;
  const academic = (row.starAdmissionResult?.distributionStandards || []).find((item) => item.item === '在校學業');
  for (const value of [academic?.firstRoundStandard, academic?.secondRoundStandard]) {
    if (!/%/.test(value || '')) continue;
    checked += 1;
    if (percent(value) > percent(standard)) fail(`${row.programCode} ${row.schoolName}${row.departmentName}：錄取者 ${value} 超過校標準 ${standard}`);
  }
}
const missing = [...schools].filter(([code]) => !data.standards[code]).map(([code, name]) => `${code}${name}`);
console.log(`檢查 ${checked} 個錄取百分比；各校標準 ${Object.keys(data.standards).length} 校；未填：${missing.join('、') || '無'}`);
if (!process.exitCode) console.log('113 繁星在校排名標準驗證通過。');
