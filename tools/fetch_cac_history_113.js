'use strict';
// 從甄選會官方「歷年資料」下載 113 學年度個人申請篩選結果圖檔與繁星錄取標準 PDF。
// 用法：node tools/fetch_cac_history_113.js [下載目錄，預設 work/cac113]
const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://www.cac.edu.tw/cacportal/';
const SOURCES = {
  apply: { list: `${BASE}apply_his_report/113/113_sieve_standard/collegeList.htm`, file: (code) => `report/pict/${code}.png` },
  star17: { list: `${BASE}star_his_report/113/113_result_standard/one2seven/collegeList_1.php`, file: (code) => `${code}/113Standard_${code}.pdf` },
  star8: { list: `${BASE}star_his_report/113/113_result_standard/eight/collegeList_1.php`, file: (code) => `${code}/113Standard_${code}.pdf` },
};
const outDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'work', 'cac113'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchBuffer(url) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(2000 * attempt);
    }
  }
}

(async () => {
  const manifest = {};
  for (const [kind, source] of Object.entries(SOURCES)) {
    const dir = path.join(outDir, kind);
    fs.mkdirSync(dir, { recursive: true });
    const html = (await fetchBuffer(source.list)).toString('utf8');
    const schools = [...html.matchAll(/href=['"][^'"]+['"][^>]*>\s*\((\d{3})\)([^<]+)</gi)]
      .map((m) => ({ code: m[1], name: m[2].trim() }));
    manifest[kind] = { listUrl: source.list, schools: [] };
    for (const school of schools) {
      const url = new URL(source.file(school.code), source.list).href;
      const file = path.join(dir, path.basename(url));
      if (!fs.existsSync(file)) {
        fs.writeFileSync(file, await fetchBuffer(url));
        await sleep(300);
      }
      manifest[kind].schools.push({ ...school, url, file: path.relative(outDir, file) });
    }
    console.log(`${kind}: ${schools.length} 校`);
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
})();
