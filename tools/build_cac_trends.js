'use strict';
// 串接 113–115 學年度繁星推薦錄取標準與個人申請第一階段篩選結果，供分析趨勢，並列出缺少的系組與可能原因。
// 用法：node tools/build_cac_trends.js
// 輸入：site/data/records/114_*.json、115_*.json，site/data/star_admission_results_113.json、apply_sieve_results_113.json
// 輸出：site/data/star_trends_113_115.json、apply_trends_113_115.json
//       docs/audits/113-115-star-coverage.*、113-115-apply-coverage.*
const path = require('node:path');
const { YEARS, dataDir, norm, schoolNorm, similarity, readJson, buildTrends } = require('./trend_linking');

const records = (year, channel) => readJson(path.join(dataDir, 'records', `${year}_${channel}.json`), []);
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

// ---- 繁星推薦 ----
const starEntry = (result) => {
  const academic = (result.distributionStandards || []).find((item) => item.item === '在校學業') || {};
  return {
    standardType: result.standardType,
    quota: result.quota,
    totalCount: result.totalCount,
    firstRoundCount: result.firstRoundCount,
    secondRoundCount: result.secondRoundCount,
    // 第一輪、第二輪錄取的在校學業成績百分比（越小越難）。
    academicFirstRound: academic.firstRoundStandard || '',
    academicSecondRound: academic.secondRoundStandard || '',
    testRequirements: (result.testRequirements || []).filter((item) => item.standard || item.score),
    distributionStandards: result.distributionStandards || [],
  };
};
const starRows = { 113: [], 114: [], 115: [] };
for (const year of [114, 115]) {
  for (const record of records(year, 'star_recommendation')) {
    if (!record.starAdmissionResult) continue;
    starRows[year].push({ programCode: record.programCode, schoolName: record.schoolName, departmentName: record.departmentName, result: record.starAdmissionResult });
  }
}
// 113 各校「在校學業成績」全校排名百分比標準（官方附錄已下架，來源與驗證見 tools/star113_rank_standards.json）。
const rank113 = readJson(path.join(__dirname, 'star113_rank_standards.json'), { standards: {} }).standards;
for (const row of readJson(path.join(dataDir, 'star_admission_results_113.json'), { rows: [] }).rows) {
  if (row.isExtraQuota) continue;
  starRows[113].push({ programCode: row.programCode, schoolName: row.schoolName, departmentName: row.departmentName, result: row.starAdmissionResult, rankStandard: rank113[row.schoolCode] || '', rankSource: rank113[row.schoolCode] ? 'reposted_summary' : '' });
}
const starSummary = buildTrends({
  channelLabel: '繁星推薦',
  slug: 'star',
  rowsByYear: starRows,
  entry: (row) => ({ ...starEntry(row.result), ...(row.rankStandard ? { academicRankStandard: row.rankStandard, academicRankSource: row.rankSource } : {}) }),
  // 學測檢定標準（科目＋標準）不同時，在校學業百分比不宜直接比較。
  comparableKey: (entry) => entry.testRequirements.map((item) => `${item.subject}${item.standard}`).sort().join(' '),
  description: '113–115 學年度繁星推薦各校系錄取標準，以校名＋系組名串接；academicFirstRound 為第一輪錄取的在校學業成績百分比。comparableAcrossYears 為 false 時三年學測檢定標準不同。',
  sources: ['https://www.cac.edu.tw/cacportal/star_his_report/113/113_result_standard/one2seven/collegeList_1.php', '甄選會 114、115 學年度繁星推薦錄取標準一覽表'],
});

// ---- 個人申請 ----
// 113 系組名來自 OCR，可能有錯字：先以校名＋名稱完全相符串接；
// 不相符時，若 114 同代碼、同校且名稱相似度 ≥ 0.75，採用 114 的系組名；
// 否則找同校名稱相似度 ≥ 0.85 且唯一的 114/115 系組；再否則用 113 分發、繁星的系名（PDF 文字）校正，
// 相似度 ≥ 0.75 且最高分唯一。仍找不到時保留 OCR 名稱。
// 網站載入時會套用 site/app.js 的 APPLY_SIEVE_SCORE_OVERRIDES（人工對照官方原表的修正），
// 趨勢檔也要套同一份，否則會和系組詳情頁不一致（例如 114 長庚中醫漏列、化工組 31→30）。
const vm = require('node:vm');
const fsSync = require('node:fs');
const APPLY_OVERRIDES = (() => {
  const source = fsSync.readFileSync(path.join(__dirname, '..', 'site', 'app.js'), 'utf8');
  const start = source.indexOf('const APPLY_SIEVE_SCORE_OVERRIDES = {');
  const end = source.indexOf('\n};', start);
  if (start < 0 || end < 0) throw new Error('找不到 app.js 的 APPLY_SIEVE_SCORE_OVERRIDES');
  return vm.runInNewContext(`(${source.slice(source.indexOf('{', start), end + 2)})`);
})();
// 與 app.js applySieveRankedItems 的修正分支相同。
function correctedApplyResult(record) {
  const override = APPLY_OVERRIDES[record.id];
  if (!override || record.admissionAudit?.resultStatus === 'verified') return record.applySieveResult;
  if (override.clear) return { ...record.applySieveResult, sieveResultStandard: '', sieveResultItems: [] };
  const { scores = {}, additions = [] } = override.scores || override.additions ? override : { scores: override };
  const items = (record.applySieveResult?.rankedItems || []).map((item) => (scores[item.rank] ? { ...item, score: scores[item.rank] } : { ...item }));
  additions.forEach((item) => {
    const next = { rank: item.rank, multiplier: item.multiplier || '', subjects: [...(item.subjects || [])], score: item.score || '' };
    const index = items.findIndex((existing) => existing.rank === item.rank);
    if (index >= 0) items[index] = { ...items[index], ...next };
    else items.push(next);
  });
  const ranked = items
    .filter((item) => !((item.subjects || []).length === 1 && Number(item.score) > 15))
    .filter((item) => (item.subjects || []).length && item.score)
    .sort((a, b) => Number(a.rank || 0) - Number(b.rank || 0));
  return {
    ...record.applySieveResult,
    sieveResultStandard: ranked.map((item) => `${item.subjects.join('+')}${item.score}`).join('、'),
    sieveResultItems: ranked.map(({ subjects, score }) => ({ subjects, score })),
  };
}

const applyRows = { 113: [], 114: [], 115: [] };
for (const year of [114, 115]) {
  for (const record of records(year, 'personal_application')) {
    applyRows[year].push({ programCode: record.programCode, schoolName: record.schoolName, departmentName: record.departmentName, result: correctedApplyResult(record) });
  }
}
const known = [...applyRows[114], ...applyRows[115]];
// 113 分發與繁星的系名來自 PDF 文字，沒有 OCR 錯字，可用來校正 113 個人申請的 OCR 系名。
const names113 = [
  ...Object.values(readJson(path.join(dataDir, 'distribution_results_113.json'), {})).map((row) => ({ schoolName: row.schoolName, departmentName: row.departmentName })),
  ...starRows[113].map((row) => ({ schoolName: row.schoolName, departmentName: row.departmentName })),
];
// 官方 113 校系代碼與系名（文字版「各校系分發標準一覽表」，tools/fetch_apply113_program_names.js）。
// OCR 讀代碼的錯誤率遠低於讀系名，所以預設相信代碼、改用官方系名；
// 只有 OCR 系名明顯是同校另一個官方系組時（代碼讀錯或錯列），改用那個系組。
const official113 = readJson(path.join(__dirname, 'apply113_program_names.json'), { programs: [] }).programs;
const officialByCode = new Map(official113.map((item) => [item.programCode, item]));
// Dice 係數：兩個名稱的雙字組重疊比例，長度差越多分數越低（避免「猷醫學系」被當成「醫學系」）。
const grams = (text) => { const t = norm(text); return new Set([...t].map((_, i) => t.slice(i, i + 2)).filter((g) => g.length === 2)); };
const twoWay = (a, b) => {
  const ga = grams(a);
  const gb = grams(b);
  return ga.size + gb.size ? (2 * [...ga].filter((g) => gb.has(g)).length) / (ga.size + gb.size) : 0;
};
function officialFor(row) {
  const ocr = row.departmentNameOcr || '';
  const own = officialByCode.get(row.programCode);
  if (own && norm(own.departmentName) === norm(ocr)) return { official: own, how: 'officialExact' };
  const sameSchool = official113.filter((item) => item.schoolCode === row.schoolCode);
  const scored = ocr ? sameSchool.map((item) => ({ item, score: twoWay(item.departmentName, ocr) })).sort((a, b) => b.score - a.score) : [];
  const best = scored[0];
  const ownScore = own ? twoWay(own.departmentName, ocr) : 0;
  // OCR 把相鄰兩列的系名黏在一起（出現兩次「學系／學程／學士班」）：成績可能屬於任一列，不改正。
  const mergedNames = (norm(ocr).match(/學系|學程|學士班/g) || []).length >= 2;
  // 名稱強烈指向另一個系組，且明顯比自己代碼的系名像，並且最高分唯一。
  if (!mergedNames && best && best.item !== own && best.score >= 0.6 && best.score - ownScore >= 0.25 && (!scored[1] || scored[1].score < best.score)) {
    return { official: best.item, how: 'officialByName' };
  }
  if (own) return { official: own, how: 'officialByCode' };
  return null;
}

const nameFix = { officialExact: 0, officialByCode: 0, officialByName: 0, exact: 0, byCode: 0, bySimilarity: 0, by113Name: 0, ocrOnly: 0 };
const corrected113 = [];
const rows113 = readJson(path.join(dataDir, 'apply_sieve_results_113.json'), { rows: [] }).rows;
// 同一官方代碼有多列（例如音樂系各主修分列）：保留篩選科目最多的一列。
const chosen113 = new Map();
for (const row of rows113) {
  const match = officialFor(row);
  if (!match) continue;
  const code = match.official.programCode;
  const count = (row.applySieveResult?.sieveResultItems || []).length;
  const current = chosen113.get(code);
  if (!current || count > current.count) chosen113.set(code, { row, match, count });
}
const handled = new Set([...chosen113.values()].map((item) => item.row));
for (const { row, match } of chosen113.values()) {
  nameFix[match.how] += 1;
  if (match.how === 'officialByName') corrected113.push(`${row.programCode}→${match.official.programCode} ${match.official.schoolName} ${match.official.departmentName}（OCR：${row.departmentNameOcr}）`);
  applyRows[113].push({ programCode: match.official.programCode, schoolName: row.schoolName, departmentName: match.official.departmentName, departmentNameOcr: row.departmentNameOcr, nameSource: match.how, result: row.applySieveResult, extra113: row });
}

for (const row of rows113) {
  if (handled.has(row)) continue;
  if (officialFor(row)) continue; // 同代碼已有較完整的一列
  const school = schoolNorm(row.schoolName);
  const sameSchool = known.filter((other) => schoolNorm(other.schoolName) === school);
  const ocr = row.departmentNameOcr;
  let name = sameSchool.find((other) => norm(other.departmentName) === norm(ocr))?.departmentName;
  let nameSource = 'exact';
  if (!name) {
    const byCode = applyRows[114].find((other) => other.programCode === row.programCode && schoolNorm(other.schoolName) === school);
    if (byCode && similarity(byCode.departmentName, ocr) >= 0.75) { name = byCode.departmentName; nameSource = 'byCode'; }
  }
  if (!name) {
    const scored = sameSchool.map((other) => ({ other, score: similarity(other.departmentName, ocr) })).filter((item) => item.score >= 0.85);
    const names = [...new Set(scored.map((item) => norm(item.other.departmentName)))];
    if (names.length === 1) { name = scored[0].other.departmentName; nameSource = 'bySimilarity'; }
  }
  if (!name && ocr) {
    // 雙向相似度（兩邊都要像），避免「某系(某組)」被校正成沒有組別的「某系」。
    // 個人申請特有的組別（願景組、公費生組等）不在分發、繁星名單裡：候選名稱少了組別就不採用。
    const dropsGroup = (candidate) => {
      const a = norm(ocr);
      const b = norm(candidate);
      return (a !== b && a.includes(b)) || (/組|公費|願景/.test(a) && !/組|公費|願景/.test(b));
    };
    const scored = names113.filter((other) => schoolNorm(other.schoolName) === school && !dropsGroup(other.departmentName))
      .map((other) => ({ other, score: Math.min(similarity(other.departmentName, ocr), similarity(ocr, other.departmentName), 1) * Math.min(norm(ocr).length, norm(other.departmentName).length) / Math.max(norm(ocr).length, norm(other.departmentName).length) }))
      .filter((item) => item.score >= 0.75)
      .sort((a, b) => b.score - a.score);
    // 最高分唯一（或並列者其實是同一系名）才採用。
    if (scored.length && (scored.length === 1 || scored[1].score < scored[0].score || norm(scored[1].other.departmentName) === norm(scored[0].other.departmentName))) {
      name = scored[0].other.departmentName;
      nameSource = 'by113Name';
      // 校正後的名稱若和 114/115 完全相同，下面以名稱串接即可接上。
    }
  }
  if (!name) { name = ocr; nameSource = 'ocrOnly'; }
  nameFix[nameSource] += 1;
  applyRows[113].push({ programCode: row.programCode, schoolName: row.schoolName, departmentName: name, departmentNameOcr: ocr, nameSource, result: row.applySieveResult, extra113: row });
}
const applySummary = buildTrends({
  channelLabel: '個人申請',
  slug: 'apply',
  rowsByYear: applyRows,
  entry: (row) => ({
    sieveResultStandard: row.result?.sieveResultStandard || '',
    // 113 的倍率逐科讀自官方圖檔：單科用該科倍率；合計科目各科倍率相同時用該倍率（同倍率科目會加總篩選）。
    sieveResultItems: (row.result?.sieveResultItems || []).map(({ subjects, score }) => {
      const m = row.extra113?.screeningMultipliers || {};
      const values = [...new Set(subjects.map((s) => m[s]).filter(Boolean))];
      const multiplier = values.length === 1 && subjects.every((s) => m[s]) ? values[0] : (subjects.length > 1 ? m['學測科目組合'] : undefined);
      return { subjects, score, ...(multiplier ? { multiplier } : {}) };
    }),
    ...(row.extra113?.quota ? { quota: row.extra113.quota } : {}),
    ...(row.extra113?.expectedSecondStageCount ? { expectedSecondStageCount: row.extra113.expectedSecondStageCount, expectedSecondStageCountEstimated: true } : {}),
    ...(row.nameSource ? { nameSource: row.nameSource, departmentNameOcr: row.departmentNameOcr } : {}),
  }),
  // 篩選科目（組合）不同時，最低級分不宜直接比較。
  comparableKey: (entry) => entry.sieveResultItems.map((item) => item.subjects.join('+')).join(' '),
  description: '113–115 學年度個人申請第一階段篩選各科最低級分，以校名＋系組名串接。113 為官方圖檔 OCR，nameSource 說明系組名如何對應（ocrOnly 表示只有 OCR 名稱）；comparableAcrossYears 為 false 時三年篩選科目不同。',
  sources: ['https://www.cac.edu.tw/cacportal/apply_his_report/113/113_sieve_standard/collegeList.htm', '甄選會 114、115 學年度篩選標準一覽表'],
});

// 官方有、但 OCR 完全沒讀到的系組（沒有篩選成績可用，需重跑 OCR 或人工補）。
const ocrCodes = new Set(applyRows[113].map((row) => row.programCode));
const missingFromOcr = official113.filter((item) => !ocrCodes.has(item.programCode));
const fs = require('node:fs');
const auditDir = path.join(__dirname, '..', 'docs', 'audits');
fs.mkdirSync(auditDir, { recursive: true });
fs.writeFileSync(path.join(auditDir, '113-apply-ocr-gaps.md'), [
  '# 113 個人申請篩選結果 OCR 缺口',
  '',
  `官方系組 ${official113.length}，OCR 讀到 ${rows113.length} 列。系名一律以官方文字版為準（tools/apply113_program_names.json）。`,
  '',
  `## 官方有、OCR 沒讀到的系組（${missingFromOcr.length}）`,
  '',
  ...missingFromOcr.map((item) => `- ${item.programCode} ${item.schoolName} ${item.departmentName}`),
  '',
  `## 依 OCR 系名改正代碼的列（${corrected113.length}，請抽查）`,
  '',
  ...corrected113.map((line) => `- ${line}`),
  '',
].join('\n'));

console.log(JSON.stringify({ star: starSummary, apply: { ...applySummary, nameMatching113: nameFix, officialMissingFromOcr: missingFromOcr.length } }, null, 2));
