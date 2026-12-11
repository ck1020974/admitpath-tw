// 解析大學分發委員會「各系組最低錄取標準及錄取人數一覽表」PDF，輸出與 distribution_results.json 相同欄位。
// 用法：
//   npm install --no-save pdfjs-dist@4.10.38
//   node tools/parse_uac_distribution_pdf.mjs <PDF 路徑> <學年度> <輸出 JSON>
// 例：node tools/parse_uac_distribution_pdf.mjs 113_result_school_data.pdf 113 site/data/distribution_results_113.json
// 以 114 學年度 PDF 驗證：結果與網站現有 114 資料（1,787 系組）的分數、人數、名稱、採計科目與同分參酌完全一致。
import fs from 'node:fs';

const [pdfPath, yearArg, outPath] = process.argv.slice(2);
if (!pdfPath || !yearArg || !outPath) {
  console.error('用法：node tools/parse_uac_distribution_pdf.mjs <PDF> <學年度> <輸出 JSON>');
  process.exit(1);
}
const year = Number(yearArg);
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => {
  console.error('缺少 pdfjs-dist，請先執行：npm install --no-save pdfjs-dist@4.10.38');
  process.exit(1);
});

// 欄位 x 座標範圍（PDF 單位），依官方表格版面：代碼、校名、系組名、採計及加權、錄取人數、普通生分數、同分參酌、原住民…
const COLUMNS = [
  ['school', 40, 139], ['dept', 139, 300], ['subjects', 300, 475], ['admitted', 475, 515],
  ['regular', 515, 556], ['tie', 556, 620], ['indigenous', 620, 660], ['veteran', 660, 700],
  ['overseas', 700, 740], ['mongolian', 740, 780], ['dispatched', 780, 900],
];
const SPACED = new Set(['tie', 'subjects', 'regular']);

const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), useSystemFonts: true }).promise;
const rows = [];
for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
  const page = await doc.getPage(pageNumber);
  const items = (await page.getTextContent()).items
    .filter((item) => item.str && item.str.trim())
    .map((item) => ({ s: item.str.trim(), x: item.transform[4], y: item.transform[5] }));
  const codes = items.filter((item) => item.x < 40 && /^\d{4}$/.test(item.s)).sort((a, b) => b.y - a.y);
  if (!codes.length) continue;
  const top = codes[0].y + 12;
  const groups = codes.map((code) => ({ code: code.s, y: code.y, items: [] }));
  // 跨兩行的系名或同分參酌，歸到 y 座標最近的系組代碼。
  for (const item of items) {
    if (item.x < 40 || item.y > top) continue;
    let best = null;
    let distance = Infinity;
    for (const group of groups) {
      const d = Math.abs(group.y - item.y);
      if (d < distance) { distance = d; best = group; }
    }
    if (distance <= 9) best.items.push(item);
  }
  for (const group of groups) {
    const row = { code: group.code, page: pageNumber };
    for (const [key, lo, hi] of COLUMNS) {
      row[key] = group.items.filter((item) => item.x >= lo && item.x < hi)
        .sort((a, b) => (b.y - a.y) || (a.x - b.x))
        .map((item) => item.s).join(SPACED.has(key) ? ' ' : '').replace(/\s+/g, ' ').trim();
    }
    const spill = row.regular.match(/^(.*\S)\s+(\d+\.\d+)$/);
    if (spill) {
      row.tie = `${spill[1]} ${row.tie === '-----' ? '' : row.tie}`.trim();
      row.regular = spill[2];
    }
    rows.push(row);
  }
}

const sourceUrl = `https://www.uac.edu.tw/${year}data/${year}_result_school_data.pdf`;
const results = {};
for (const row of rows) {
  results[`${year}-${row.code}`] = {
    programCode: row.code,
    schoolName: row.school,
    departmentName: row.dept,
    weightedSubjectsCompact: row.subjects,
    admittedCount: row.admitted,
    regularMinScore: row.regular,
    regularTotalScore: row.regular,
    regularTieBreak: row.tie === '-----' ? '' : row.tie,
    sourceUrl,
    sourcePage: row.page,
  };
}
const incomplete = rows.filter((row) => !row.school || !row.dept || !/^\d+$/.test(row.admitted));
if (incomplete.length) {
  console.error(`有 ${incomplete.length} 列欄位不完整，請檢查：`, incomplete.slice(0, 5));
  process.exit(1);
}
fs.writeFileSync(outPath, `${JSON.stringify(results)}\n`);
const noAdmission = rows.filter((row) => !/^\d+(\.\d+)?$/.test(row.regular)).length;
console.log(`${year} 學年度：${rows.length} 系組（其中 ${noAdmission} 系組無一般生錄取分數），已寫入 ${outPath}`);
