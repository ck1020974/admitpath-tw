'use strict';
// 下載甄選會 113 學年度個人申請「各校系分發標準一覽表」（文字版），取得官方的校系代碼與系組名稱。
// 113 篩選結果只有圖檔，系名經 OCR 常有錯字；串接 114/115 時改用這份官方名稱（依代碼對應）。
// 用法：node tools/fetch_apply113_program_names.js
// 輸出：tools/apply113_program_names.json
const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://www.cac.edu.tw/cacportal/apply_his_report/113/';
const SCHOOL_LIST = `${BASE}113_sieve_standard/collegeList.htm`;
const schoolPage = (code) => `${BASE}113_entrance_standard/standard_${code}.html`;
const OUT = path.join(__dirname, 'apply113_program_names.json');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchText(url) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const head = buffer.subarray(0, 2000).toString('latin1');
      const charset = (head.match(/charset=["']?([\w-]+)/i)?.[1] || 'utf-8').toLowerCase();
      return new TextDecoder(charset === 'big5' ? 'big5' : charset).decode(buffer);
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(2000 * attempt);
    }
  }
}

const cellText = (html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

(async () => {
  const listHtml = await fetchText(SCHOOL_LIST);
  const schools = [...listHtml.matchAll(/>\s*\((\d{3})\)([^<]+)</g)].map((m) => ({ code: m[1], name: m[2].trim() }));
  const programs = [];
  for (const school of schools) {
    const html = await fetchText(schoolPage(school.code));
    for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => cellText(m[1]));
      // 校系代碼只寫在該系第一列；同系的外加名額列代碼欄空白。
      if (cells.length >= 2 && /^\d{6}$/.test(cells[0]) && cells[1]) {
        programs.push({ programCode: cells[0], schoolCode: school.code, schoolName: school.name, departmentName: cells[1] });
      }
    }
    console.log(`${school.code} ${school.name}：${programs.filter((p) => p.schoolCode === school.code).length} 系組`);
    await sleep(300);
  }
  fs.writeFileSync(OUT, `${JSON.stringify({ year: 113, source: `${BASE}113_entrance_standard/`, programs }, null, 1)}\n`);
  console.log(`共 ${programs.length} 系組（${schools.length} 校）→ ${path.relative(process.cwd(), OUT)}`);
})();
