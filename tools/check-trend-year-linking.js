'use strict';
// 近三年表的跨年對應：往年欄位必須是趨勢檔串接的那個系組，不能用「同代碼」找到別系。
// 志願代碼每年會重新分配（例如 114 的 134232 是資訊工程學系(APCS組)，115 的 134232 是人工智慧學系），
// 曾因先用同代碼查找，約 39% 的個人申請／繁星詳情頁往年欄位顯示別系資料（2026-12 修正）。
// 用法：node tools/check-trend-year-linking.js [app.js 路徑，預設 site/app.js]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const appPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'site', 'app.js');
const source = fs.readFileSync(appPath, 'utf8');
const records = require('../site/data/admissions_records.json');

const pick = (pattern, label) => {
  const match = source.match(pattern);
  if (!match) throw new Error(`app.js 找不到 ${label}`);
  return match[0];
};
const fn = (name) => pick(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`), name);

const ctx = {
  state: { records, trendIndexes: {} },
  schoolMatchKey: (name) => String(name || ''),
  // 趨勢檔從 site/data 直接讀（去掉 ?t= 版本參數）。
  fetchJson: async (file) => JSON.parse(fs.readFileSync(path.join(root, 'site', file.replace(/^\.\//, '').replace(/\?.*$/, '')), 'utf8')),
  console,
};
vm.createContext(ctx);
for (const code of [
  fn('normalize'),
  (source.match(/const techNameKey = [^\n]+/) || ['const techNameKey = () => "";'])[0],
  pick(/const TREND_YEARS = [^\n]+/, 'TREND_YEARS'),
  pick(/const TREND_VERSION = [^\n]+/, 'TREND_VERSION'),
  pick(/const TREND_FILES = \{[\s\S]*?\n\};/, 'TREND_FILES'),
  'const trendFileRequests = new Map();',
  fn('ensureTrendIndex'),
  fn('trendProgram'),
  fn('channelProgramPeers'),
  fn('trendYears'),
  fn('trendPeersByYear'),
  fn('buildRecordIndexes'),
]) vm.runInContext(code, ctx);

(async () => {
  vm.runInContext('buildRecordIndexes()', ctx);
  const channels = ['personal_application', 'star_recommendation'];
  for (const channel of channels) await vm.runInContext(`ensureTrendIndex(${JSON.stringify(channel)})`, ctx);

  const latest = (channel) => ctx.state.latestYearByChannel.get(channel);
  const failures = [];
  let checked = 0;
  for (const channel of channels) {
    for (const record of records.filter((r) => r.channelKey === channel && Number(r.year) === latest(channel) && !r.militaryAdmission)) {
      const years = ctx.trendYears(record);
      const { byYear, program } = ctx.trendPeersByYear(record, years, () => ({}));
      for (const year of years) {
        if (year === Number(record.year)) continue;
        const found = byYear.get(year);
        if (!found || found.fromTrendFile) continue;
        checked += 1;
        const linked = program?.years?.[year]?.programCode;
        if (program && found.programCode !== linked) {
          failures.push(`${record.id} ${record.schoolName}${record.departmentName}：${year} 顯示 ${found.programCode} ${found.departmentName}，應為 ${linked || '（無對應）'}`);
        // 比校碼而不是校名（馬偕醫學院 → 馬偕醫學大學這類改名，校碼不變）。
        } else if ((found.schoolCode || found.schoolName) !== (record.schoolCode || record.schoolName)) {
          failures.push(`${record.id}：${year} 對到別校 ${found.schoolName}${found.departmentName}`);
        }
      }
    }
  }

  // 已知案例：代碼在 114、115 指向不同系組。
  const at = (id, year) => {
    const record = records.find((r) => r.id === id);
    return ctx.trendPeersByYear(record, ctx.trendYears(record), () => ({})).byYear.get(year);
  };
  const cases = [
    ['115-personal_application-134232-115_apply', 114, '134252', '亞洲大學 人工智慧學系'],
    ['115-personal_application-001562-115_apply', 114, '001572', '國立臺灣大學 公共衛生學系'],
  ];
  for (const [id, year, code, label] of cases) {
    const found = at(id, year);
    if (found?.programCode !== code) failures.push(`${label}：${year} 應對到 ${code}，實際 ${found?.programCode || '（無）'} ${found?.departmentName || ''}`);
  }

  if (failures.length) {
    console.error(`近三年表跨年對應錯誤 ${failures.length} 筆（檢查 ${checked} 個往年欄位）：`);
    console.error(failures.slice(0, 15).join('\n'));
    process.exit(1);
  }
  assert(checked > 3000, `檢查的往年欄位太少（${checked}），資料可能沒有載入`);
  console.log(`近三年表跨年對應正確：檢查 ${checked} 個往年欄位、${cases.length} 個已知案例。`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
