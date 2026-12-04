'use strict';
// 把解析好的 113 學年度甄選會資料寫成網站資料檔（欄位與 114/115 紀錄內的 starAdmissionResult、applySieveResult 相同）。
// 先執行：
//   node tools/fetch_cac_history_113.js
//   python tools/parse_star_admission_standard_pdfs.py --year 113   （PDF 需放在 work/star113_standard）
//   python tools/ocr_apply_sieve_rapid.py --year 113
// 再執行：node tools/export_cac_113_results.js
// 輸出：site/data/star_admission_results_113.json、site/data/apply_sieve_results_113.json
const fs = require('node:fs');
const path = require('node:path');
const { dataDir, readJson } = require('./trend_linking');

const root = path.resolve(__dirname, '..');
const outputs = path.join(root, 'outputs', 'admissions_data');
const manifest = readJson(path.join(root, 'work', 'cac113', 'manifest.json'), null);
if (!manifest) throw new Error('找不到 work/cac113/manifest.json，請先執行 node tools/fetch_cac_history_113.js');
const schoolNames = new Map();
for (const kind of Object.values(manifest)) for (const school of kind.schools) schoolNames.set(school.code, school.name);
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

// ---- 繁星推薦 ----
const starRows = readJson(path.join(outputs, 'star113_admission_standards.json'), []);
// PDF 儲存格內換行會在系名中留下空白（例如「【外加 】」），系名一律去除空白。
const deptName = (value) => String(value ?? '').replace(/\s+/g, '');
const star = starRows.map((row) => ({
  programCode: clean(row.program_code),
  schoolCode: clean(row.school_code),
  schoolName: schoolNames.get(clean(row.school_code)) || '',
  departmentName: deptName(row.department_name),
  // 【外加】是同一系組另列的外加名額，趨勢分析時以一般名額為主。
  isExtraQuota: deptName(row.department_name).includes('【外加】'),
  starAdmissionResult: {
    standardType: clean(row.standard_type),
    standardTypeLabel: clean(row.standard_type_label),
    quota: clean(row.quota),
    totalCount: clean(row.total_admitted),
    firstRoundCount: clean(row.first_round_admitted),
    secondRoundCount: clean(row.second_round_admitted),
    testRequirements: row.test_requirements || [],
    artExamRequirements: row.art_exam_requirements || [],
    distributionStandards: row.distribution_standards || [],
    sourceUrl: clean(row.source_url),
    pdfPage: row.pdf_page ?? null,
  },
}));

// ---- 個人申請（第一階段篩選最低級分，tools/ocr_apply_sieve_rapid.py --year 113 的結果）----
// 欄位與 114/115 的 applySieveResult 相同：篩選順序一、二…依序列出，合計科目寫成「國文+英文25」。
// 音樂、美術系每種主修各列一行，代碼相同：合併成一筆，學測門檻去重，各主修門檻列在 artThresholds。
// 同一代碼但 OCR 系名明顯不同（多半是代碼讀錯），保留分開並標記 duplicateCode。
const rawApply = readJson(path.join(outputs, 'apply113_sieve_rapid.json'), []);
// 人工判讀的格子（OCR 只讀到「文13」等無法判斷的情況）：tools/apply113_manual_cells.json
// 格式：[{ "programCode": "002222", "cell": "文13", "subjects": ["國文"], "score": "13", "note": "..." }]
// 人工看圖補的整列（OCR 沒讀到的系組）：tools/apply113_manual_rows.json（由 cac_113_review.py import 產生）。
// 另有手動維護的覆寫：tools/apply113_manual_overrides.json（看圖核對整列，含名額；不會被 review import 覆蓋）。
const manualRows = [
  ...readJson(path.join(__dirname, 'apply113_manual_rows.json'), []),
  ...readJson(path.join(__dirname, 'apply113_manual_overrides.json'), []),
];
for (const fix of manualRows) {
  // 篩選級分以人工核對為準；名額與倍率沒有人工值時，沿用 OCR 逐格讀到的值。
  const ocrRows = rawApply.filter((row) => row.program_code === fix.programCode);
  const ocrQuota = fix.quota || (ocrRows.length === 1 ? ocrRows[0].quota : null);
  const ocrMultipliers = ocrRows.map((row) => row.multipliers).find((m) => m && Object.keys(m).length) || {};
  for (let i = rawApply.length - 1; i >= 0; i -= 1) if (rawApply[i].program_code === fix.programCode) rawApply.splice(i, 1);
  rawApply.push({
    quota: ocrQuota,
    multipliers: fix.multipliers || ocrMultipliers,
    program_code: fix.programCode,
    code_source: 'manual',
    school_code: fix.programCode.slice(0, 3),
    school_name: fix.schoolName,
    department_name_ocr: fix.departmentName,
    gender: '',
    sieve_items: fix.sieveItems.map((item, index) => ({ subjects: item.subjects, score: String(item.score), kind: 'gsat', confidence: 1, raw: 'manual', x: index, manual: true })),
    unparsed_cells: [],
    unparsed_boxes: [],
    official_blank: Boolean(fix.officialBlank),
    min_confidence: fix.sieveItems.length ? 1 : null,
    source_image_url: `https://www.cac.edu.tw/cacportal/apply_his_report/113/113_sieve_standard/report/pict/${fix.programCode.slice(0, 3)}.png`,
  });
}
// 名額人工更正：tools/apply113_quota_fixes.json（和 114 差異大的系組逐列對照官方圖檔後，只修 OCR 讀錯的名額）。
for (const fix of readJson(path.join(__dirname, 'apply113_quota_fixes.json'), [])) {
  const rows = rawApply.filter((row) => row.program_code === fix.programCode);
  if (rows.length !== 1) {
    console.warn(`名額更正找不到唯一的列：${fix.programCode}`);
    continue;
  }
  rows[0].quota = String(fix.quota);
}
const manualCells = readJson(path.join(__dirname, 'apply113_manual_cells.json'), []);
for (const fix of manualCells) {
  const row = rawApply.find((r) => r.program_code === fix.programCode && r.unparsed_cells.includes(fix.cell));
  if (!row) {
    console.warn(`找不到人工判讀的格子：${fix.programCode} ${fix.cell}`);
    continue;
  }
  const index = row.unparsed_cells.indexOf(fix.cell);
  const x = row.unparsed_boxes?.[index]?.[0] ?? 0;
  row.unparsed_cells.splice(index, 1);
  row.unparsed_boxes?.splice(index, 1);
  row.sieve_items.push({ subjects: fix.subjects, score: String(fix.score), kind: 'gsat', confidence: 1, raw: fix.cell, x, manual: true });
  row.sieve_items.sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
}
// 看圖逐列核對的學測篩選順序：tools/apply113_manual_sieve.json（OCR 讀不出的格子）。
// 只換掉學測項目並清掉無法解析的格子；名額、倍率、術科門檻與男女/主修分列都保留。
// sieveItems 為空代表該系只有術科篩選（音樂、美術、體育），學測沒有篩選。
for (const fix of readJson(path.join(__dirname, 'apply113_manual_sieve.json'), [])) {
  const rows = rawApply.filter((row) => row.program_code === fix.programCode);
  if (!rows.length) {
    console.warn(`人工篩選順序找不到系組：${fix.programCode}`);
    continue;
  }
  rows.forEach((row, index) => {
    row.sieve_items = [
      ...(index === 0 ? fix.sieveItems.map((item, x) => ({ subjects: item.subjects, score: String(item.score), kind: 'gsat', confidence: 1, raw: 'manual', x, manual: true })) : []),
      ...row.sieve_items.filter((item) => item.kind === 'art'),
    ];
    row.unparsed_cells = [];
    row.unparsed_boxes = [];
    row.min_confidence = 1;
  });
}
const groups = new Map();
for (const row of rawApply) {
  const list = groups.get(row.program_code) || [];
  list.push(row);
  groups.set(row.program_code, list);
}
const simpleName = (name) => String(name || '').replace(/[()（）\s]/g, '');
const applyRows = [];
for (const rows of groups.values()) {
  const names = [...new Set(rows.map((r) => simpleName(r.department_name_ocr)).filter(Boolean))];
  const sameProgram = names.length <= 1 || names.every((n) => n.slice(-4) === names[0].slice(-4) || n.includes('音樂') || n.includes('美術'));
  if (rows.length === 1 || !sameProgram) {
    applyRows.push(...rows.map((r) => ({ ...r, duplicateCode: rows.length > 1 })));
    continue;
  }
  const gsat = [];
  const art = [];
  for (const r of rows) {
    for (const item of r.sieve_items) {
      const target = item.kind === 'art' ? art : gsat;
      const key = `${[...item.subjects].sort().join('+')}=${item.score}`;
      if (!target.some((t) => `${[...t.subjects].sort().join('+')}=${t.score}` === key)) target.push(item);
    }
  }
  applyRows.push({
    ...rows[0],
    department_name_ocr: rows.map((r) => r.department_name_ocr).find(Boolean) || '',
    gender: rows.map((r) => r.gender).find(Boolean) || '',
    sieve_items: gsat,
    art_thresholds: art.map((item) => ({ label: item.subjects[0], score: item.score })),
    unparsed_cells: rows.flatMap((r) => r.unparsed_cells),
    min_confidence: Math.min(...rows.map((r) => r.min_confidence ?? 1)),
    merged_rows: rows.length,
    // 男女分列或各主修分列：名額相加；倍率取第一個有讀到的列（同系組相同）。
    quota: rows.every((r) => /^\d+$/.test(r.quota || '')) ? String(rows.reduce((sum, r) => sum + Number(r.quota), 0)) : null,
    multipliers: rows.map((r) => r.multipliers).find((m) => m && Object.keys(m).length) || {},
  });
}

// 預計甄試人數＝招生名額×最低篩選倍率（無條件進位）。114/115 官方資料約 97% 符合此規則；
// 男女分列、有術科或 APCS 的系組不適用，不推算。
function estimatedInterviewCount(row) {
  const values = Object.values(row.multipliers || {}).map(Number).filter((v) => v > 0);
  if (!/^\d+$/.test(row.quota || '') || !values.length || row.merged_rows || row.art_thresholds?.length) return null;
  return String(Math.ceil(Number(row.quota) * Math.min(...values) - 1e-9));
}
const apply = applyRows.map((row) => {
  if (!row.art_thresholds) {
    row.art_thresholds = row.sieve_items.filter((item) => item.kind === 'art').map((item) => ({ label: item.subjects[0], score: item.score }));
  }
  const ranked = row.sieve_items.filter((item) => item.kind !== 'art').map((item, index) => {
    const subjects = [...item.subjects].sort();
    return { rank: index + 1, subjects, score: item.score, label: `${subjects.join('+')}${item.score}` };
  });
  return {
    programCode: clean(row.program_code),
    schoolCode: clean(row.school_code),
    schoolName: schoolNames.get(clean(row.school_code)) || clean(row.school_name),
    // 系組名來自圖片 OCR，可能有錯字；串接 114/115 時另以代碼與名稱相似度比對。
    departmentNameOcr: clean(row.department_name_ocr),
    genderRequirement: row.gender || '',
    // 招生名額與篩選倍率：官方圖檔逐格辨識（ocr_apply_sieve_rapid.py 的 CellReader）。
    ...(row.quota ? { quota: row.quota } : {}),
    ...(Object.keys(row.multipliers || {}).length ? { screeningMultipliers: row.multipliers } : {}),
    ...(estimatedInterviewCount(row) ? { expectedSecondStageCount: estimatedInterviewCount(row), expectedSecondStageCountEstimated: true } : {}),
    applySieveResult: ranked.length ? {
      sieveResultStandard: ranked.map((item) => item.label).join('、'),
      sieveResultItems: ranked.map(({ subjects, score, label }) => ({ type: subjects.length > 1 ? 'combined' : 'single', subjects, score, label })),
      rankedItems: ranked,
      sourceImageUrl: clean(row.source_image_url),
      verification: { method: 'official_rapidocr', sourceUrl: clean(row.source_image_url), confidence: row.min_confidence },
    } : null,
    ...(row.art_thresholds?.length ? { artThresholds: row.art_thresholds } : {}),
    ...(row.merged_rows ? { mergedRows: row.merged_rows } : {}),
    ...(row.duplicateCode ? { duplicateCode: true } : {}),
    // 官方圖上篩選結果為「--」（未進行倍率篩選）。
    ...(row.official_blank && !ranked.length ? { officialBlank: true } : {}),
    // OCR 讀到但無法解析的儲存格（多為「?文」這類無法判斷科目的字），需人工確認。
    unparsedCells: row.unparsed_cells || [],
  };
});

const write = (name, rows, source) => {
  fs.writeFileSync(path.join(dataDir, name), `${JSON.stringify({ year: 113, source, rows })}\n`);
  console.log(`${name}：${rows.length} 筆`);
};
write('star_admission_results_113.json', star, manifest.star17.listUrl);
write('apply_sieve_results_113.json', apply, manifest.apply.listUrl);
