// 匯入教育部「大學辦理特殊選才招生」查詢頁（srecruit.moe.edu.tw）的校系表。
// 用法：node tools/import-special-admissions.js <page.html> [學年度=115] [預期筆數] [來源網址] [擷取日期]
// 114 學年度取自網頁時光機 2024/10/25 的存檔（官網現在只留當年度）。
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
const records = [];
for (let index = 0; index < rows.length; index += 3) {
  const main = cells(rows[index]); const contact = cells(rows[index + 1]); const note = cells(rows[index + 2]);
  if (main.length < 7) continue;
  const [, area, type, school] = main[0].match(/【([^、]+)、([^】]+)】\s*([\s\S]+)/) || [];
  const quota = Number(String(main[4]).replace(/[^0-9]/g, ''));
  if (!school || !Number.isFinite(quota)) continue;
  // 時光機存檔裡的外部連結會被改寫成 web.archive.org/web/<時間>/<原網址>，還原成原網址。
  const url = href(rows[index + 1]).replace(/^https?:\/\/web\.archive\.org\/web\/\d+[a-z_]*\//, '');
  records.push({ id: `special-${year}-${records.length + 1}`, year, area, type, school: school.trim(), department: main[1], plan: main[2], target: main[3], quota, exam: main[5], schedule: main[6], contact: contact[0] || '', url, note: note[0] || '' });
}
if (expected && records.length !== expected) throw Error(`Expected ${expected} records but found ${records.length}`);
// 教育部頁面漏列、依學校簡章補上的校系（tools/special_manual_rows.json）。
const manual = JSON.parse(fs.readFileSync(`${__dirname}/special_manual_rows.json`, 'utf8')).rows.filter((row) => row.year === year);
records.push(...manual);
fs.writeFileSync(`site/data/special_admissions_${year}.json`, JSON.stringify({ source, retrieved, records }, null, 2));
console.log(JSON.stringify({ rows: records.length, schools: new Set(records.map(r => r.school)).size, quota: records.reduce((sum, r) => sum + r.quota, 0) }));
