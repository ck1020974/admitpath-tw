// 匯入教育部「大學辦理特殊選才招生」查詢頁（srecruit.moe.edu.tw）的校系表。
// 用法：node tools/import-special-admissions.js <page.html> [學年度=115] [預期筆數] [來源網址] [擷取日期]
// 114 學年度取自網頁時光機 2024/10/25 的存檔（官網現在只留當年度）：
//   node tools/import-special-admissions.js <存檔.html> 114 0 https://web.archive.org/web/20241025160142/https://srecruit.moe.edu.tw/ 2024-10-25
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const year = Number(process.argv[3] || 115);
const expected = Number(process.argv[4] || (year === 115 ? 747 : 0));
const source = process.argv[5] || 'https://srecruit.moe.edu.tw/';
const retrieved = process.argv[6] || (year === 115 ? '2026-09-18' : new Date().toISOString().slice(0, 10));
const match = html.match(/<table[^>]*id="school-table"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i);
if (!match) throw Error('Official table not found');
function clean(value = '') { return value.replace(/<!--[\s\S]*?-->/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\r/g, '').split('\n').map(part => part.trim()).filter(Boolean).join('\n'); }
function cells(row) { return [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(item => clean(item[1])); }
function href(row = '') { return row.match(/<a\s+[^>]*href="([^"]+)"/i)?.[1] || ''; }
const rows = [...match[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(item => item[1]);
// 教育部頁面漏列、依學校簡章補上的校系（tools/special_manual_rows.json）。
const manual = JSON.parse(fs.readFileSync(`${__dirname}/special_manual_rows.json`, 'utf8')).rows.filter((row) => row.year === year);
const rowKey = (row) => `${row.school}|${row.department}|${row.plan}`;
const manualKeys = new Set(manual.map(rowKey));
const records = [];
// 同一系有第二個招生計畫（資安外加、願景計畫）時，校名與系名格是 rowspan 合併的，那一列只有 5 格：
// 計畫、對象、名額、甄選方式、日程，校系沿用上一個完整列。
// 編號：完整列照舊 special-<年>-<序>（只數完整列，已有的編號不變），合併列接在後面 special-<年>-<序>-<第幾個計畫>。
let parent = null;
let mainCount = 0;
let extraCount = 0;
for (let index = 0; index < rows.length; index += 3) {
  const main = cells(rows[index]); const contact = cells(rows[index + 1]); const note = cells(rows[index + 2]);
  // 時光機存檔裡的外部連結會被改寫成 web.archive.org/web/<時間>/<原網址>，還原成原網址。
  const url = href(rows[index + 1]).replace(/^https?:\/\/web\.archive\.org\/web\/\d+[a-z_]*\//, '');
  let record;
  if (main.length >= 7) {
    const [, area, type, school] = main[0].match(/【([^、]+)、([^】]+)】\s*([\s\S]+)/) || [];
    const quota = Number(String(main[4]).replace(/[^0-9]/g, ''));
    if (!school || !Number.isFinite(quota)) { parent = null; continue; }
    mainCount += 1;
    parent = { number: mainCount, plans: 1, area, type, school: school.trim(), department: main[1] };
    record = { id: `special-${year}-${mainCount}`, year, area, type, school: parent.school, department: parent.department, plan: main[2], target: main[3], quota, exam: main[5], schedule: main[6] };
  } else if (main.length === 5 && parent) {
    const quota = Number(String(main[2]).replace(/[^0-9]/g, ''));
    if (!Number.isFinite(quota)) continue;
    parent.plans += 1;
    extraCount += 1;
    record = { id: `special-${year}-${parent.number}-${parent.plans}`, year, area: parent.area, type: parent.type, school: parent.school, department: parent.department, plan: main[0], target: main[1], quota, exam: main[3], schedule: main[4] };
  } else continue;
  Object.assign(record, { contact: contact[0] || '', url, note: note[0] || '' });
  // 手動補過的同一筆保留手動那筆（編號不變），不重複。
  if (!manualKeys.has(rowKey(record))) records.push(record);
}
const listed = Number(html.match(/共\s*([\d,]+)\s*筆/)?.[1]?.replace(/,/g, '') || 0);
if (expected && mainCount !== expected) throw Error(`Expected ${expected} records but found ${mainCount}`);
if (listed && mainCount !== listed) throw Error(`Page lists ${listed} rows but parsed ${mainCount}`);
console.error(`complete rows ${mainCount}, merged-cell plans ${extraCount}`);
records.push(...manual);
fs.writeFileSync(`site/data/special_admissions_${year}.json`, JSON.stringify({ source, retrieved, records }, null, 2));
console.log(JSON.stringify({ rows: records.length, schools: new Set(records.map(r => r.school)).size, quota: records.reduce((sum, r) => sum + r.quota, 0) }));
