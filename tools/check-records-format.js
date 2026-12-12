'use strict';
// 匯入新資料後的格式檢查（部署前由 run_tests.js 執行，格式不對就不會上線）。
// 檢查 site/data/records/ 的分檔、特殊選才檔、特選報名門檻檔與趨勢檔，
// 確認年度、管道、必要欄位、ID 不重複，以及網站自動判斷年度時需要的條件。
// 新增年度的步驟見 docs/data-update.md。
const fs = require('node:fs');
const path = require('node:path');
const { readIndex, recordsDir } = require('./records_store');

const dataDir = path.resolve(__dirname, '../site/data');
const CHANNELS = {
  personal_application: '個人申請',
  star_recommendation: '繁星推薦',
  exam_distribution: '分發入學',
  tech_application: '四技申請',
};
const errors = [];
const warnings = [];
const fail = (message) => errors.push(message);

// 1. index.json 與資料夾裡的檔案一致，檔名是「年度_管道.json」。
const index = readIndex();
const onDisk = fs.readdirSync(recordsDir).filter(name => name.endsWith('.json') && name !== 'index.json');
for (const name of onDisk) if (!index.includes(name)) fail(`records/${name} 沒有列在 records/index.json（請用 node tools/records_store.js split 產生）`);
for (const name of index) if (!onDisk.includes(name)) fail(`records/index.json 列了 ${name}，但檔案不存在`);
if (new Set(index).size !== index.length) fail('records/index.json 有重複的檔名');

const ids = new Set();
const newest = new Map();
const pendingByChannelYear = new Map();
const all = [];
for (const name of index.filter(item => onDisk.includes(item))) {
  const match = /^(\d{3})_(personal_application|star_recommendation|exam_distribution|tech_application|military_application)\.json$/.exec(name);
  if (!match) { fail(`records/${name} 檔名應為「三位數年度_管道.json」，例如 117_personal_application.json`); continue; }
  const [, fileYear, group] = match;
  let rows;
  try { rows = JSON.parse(fs.readFileSync(path.join(recordsDir, name), 'utf8')); } catch (error) { fail(`records/${name} 不是正確的 JSON：${error.message}`); continue; }
  if (!Array.isArray(rows)) { fail(`records/${name} 應該是一個陣列`); continue; }
  rows.forEach((record, row) => {
    const where = `records/${name} 第 ${row + 1} 筆（${record?.id || '沒有 id'}）`;
    if (!record || typeof record !== 'object') return fail(`${where} 不是物件`);
    if (typeof record.id !== 'string' || !record.id) fail(`${where} 缺少 id`);
    else if (ids.has(record.id)) fail(`${where} 的 id 重複`);
    else ids.add(record.id);
    if (record.year !== Number(fileYear)) fail(`${where} 的 year 應為數字 ${fileYear}（目前是 ${JSON.stringify(record.year)}）`);
    const channelKey = group === 'military_application' ? 'personal_application' : group;
    if (record.channelKey !== channelKey) fail(`${where} 的 channelKey 應為 ${channelKey}`);
    if (group === 'military_application' && !record.militaryAdmission) fail(`${where} 放在軍校檔，但沒有 militaryAdmission`);
    if (group !== 'military_application' && record.militaryAdmission) fail(`${where} 有 militaryAdmission，應放在 ${fileYear}_military_application.json`);
    if (typeof record.channel !== 'string' || !record.channel.startsWith(CHANNELS[channelKey])) fail(`${where} 的 channel 應以「${CHANNELS[channelKey]}」開頭`);
    for (const field of ['schoolName', 'departmentName']) {
      if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${where} 缺少 ${field}`);
    }
    if (record.resultsPending !== undefined && typeof record.resultsPending !== 'boolean') fail(`${where} 的 resultsPending 應為 true／false`);
    if (record.year > (newest.get(channelKey) || 0)) newest.set(channelKey, record.year);
    if (record.resultsPending) pendingByChannelYear.set(`${channelKey}|${record.year}`, true);
    all.push(record);
  });
}

// 2. 只有各管道最新一年可以是「簡章已公告、結果未公布」（resultsPending）。
for (const key of pendingByChannelYear.keys()) {
  const [channelKey, year] = key.split('|');
  if (Number(year) !== newest.get(channelKey)) fail(`${CHANNELS[channelKey]} ${year} 年度仍標示 resultsPending，但已有更新的年度：請在匯入結果時移除舊年度的 resultsPending`);
}

// 3. 特殊選才：special_admissions_年度.json，每筆 year 與檔名相同、必要欄位齊全、id 不重複。
const specialYears = [];
for (const name of fs.readdirSync(dataDir).filter(item => /^special_admissions_/.test(item))) {
  const match = /^special_admissions_(\d{3})\.json$/.exec(name);
  if (!match) { fail(`${name} 檔名應為 special_admissions_三位數年度.json`); continue; }
  const year = Number(match[1]);
  specialYears.push(year);
  let data;
  try { data = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8')); } catch (error) { fail(`${name} 不是正確的 JSON：${error.message}`); continue; }
  if (!Array.isArray(data.records)) { fail(`${name} 應有 records 陣列`); continue; }
  if (data.year !== undefined && data.year !== year) fail(`${name} 的 year 應為 ${year}`);
  const seen = new Set();
  data.records.forEach((record, row) => {
    const where = `${name} 第 ${row + 1} 筆（${record?.id || '沒有 id'}）`;
    if (record.year !== year) fail(`${where} 的 year 應為數字 ${year}`);
    for (const field of ['id', 'school', 'department', 'plan']) if (typeof record[field] !== 'string' || !record[field].trim()) fail(`${where} 缺少 ${field}`);
    if (seen.has(record.id)) fail(`${where} 的 id 重複`);
    seen.add(record.id);
  });
}

// 4. 特選報名門檻：special_requirements_年度.json，year 與檔名相同，且該年度有特殊選才資料。
for (const name of fs.readdirSync(dataDir).filter(item => /^special_requirements_/.test(item) && item.endsWith('.json'))) {
  const match = /^special_requirements_(\d{3})\.json$/.exec(name);
  if (!match) { fail(`${name} 檔名應為 special_requirements_三位數年度.json`); continue; }
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
  if (data.year !== Number(match[1])) fail(`${name} 的 year 應為 ${match[1]}`);
  if (!specialYears.includes(Number(match[1]))) fail(`${name} 沒有對應的 special_admissions_${match[1]}.json`);
  if (!data.records || typeof data.records !== 'object') fail(`${name} 應有 records`);
}

// 5. 趨勢檔：前綴_trends_起年_迄年.json，且有 programs 陣列。
for (const name of fs.readdirSync(dataDir).filter(item => /_trends_/.test(item))) {
  const match = /^(apply|star|distribution)_trends_(\d{3})_(\d{3})\.json$/.exec(name);
  if (!match) { fail(`${name} 檔名應為 apply|star|distribution_trends_起年_迄年.json`); continue; }
  if (Number(match[3]) < Number(match[2])) fail(`${name} 的迄年小於起年`);
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
  if (!Array.isArray(data.programs)) fail(`${name} 應有 programs 陣列`);
}

// 6. 校系查詢的年度選單只列全站最近兩年；某管道最新年度太舊時，它的資料只會出現在「最新年度」。
const years = [...new Set([...all.map(record => record.year), ...specialYears])].sort((a, b) => b - a);
const recent = years.slice(0, 2);
for (const [channelKey, year] of newest) {
  if (!recent.includes(year)) warnings.push(`${CHANNELS[channelKey]} 最新只有 ${year} 年度，不在年度選單（${recent.join('、')}）裡；學生只能用「最新年度」看到它`);
}

warnings.forEach(message => console.warn(`注意：${message}`));
if (errors.length) {
  console.error(`資料格式檢查失敗（${errors.length} 項）：`);
  errors.slice(0, 40).forEach(message => console.error(`- ${message}`));
  if (errors.length > 40) console.error(`…另有 ${errors.length - 40} 項`);
  process.exit(1);
}
console.log(`Records format check passed: ${all.length} records in ${index.length} files, special years ${specialYears.sort().join('/')}, newest ${[...newest].map(([key, year]) => `${key}=${year}`).join(', ')}.`);
