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
for (const row of readJson(path.join(dataDir, 'star_admission_results_113.json'), { rows: [] }).rows) {
  if (row.isExtraQuota) continue;
  starRows[113].push({ programCode: row.programCode, schoolName: row.schoolName, departmentName: row.departmentName, result: row.starAdmissionResult });
}
const starSummary = buildTrends({
  channelLabel: '繁星推薦',
  slug: 'star',
  rowsByYear: starRows,
  entry: (row) => starEntry(row.result),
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
const applyRows = { 113: [], 114: [], 115: [] };
for (const year of [114, 115]) {
  for (const record of records(year, 'personal_application')) {
    applyRows[year].push({ programCode: record.programCode, schoolName: record.schoolName, departmentName: record.departmentName, result: record.applySieveResult });
  }
}
const known = [...applyRows[114], ...applyRows[115]];
// 113 分發與繁星的系名來自 PDF 文字，沒有 OCR 錯字，可用來校正 113 個人申請的 OCR 系名。
const names113 = [
  ...Object.values(readJson(path.join(dataDir, 'distribution_results_113.json'), {})).map((row) => ({ schoolName: row.schoolName, departmentName: row.departmentName })),
  ...starRows[113].map((row) => ({ schoolName: row.schoolName, departmentName: row.departmentName })),
];
const nameFix = { exact: 0, byCode: 0, bySimilarity: 0, by113Name: 0, ocrOnly: 0 };
for (const row of readJson(path.join(dataDir, 'apply_sieve_results_113.json'), { rows: [] }).rows) {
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
  applyRows[113].push({ programCode: row.programCode, schoolName: row.schoolName, departmentName: name, departmentNameOcr: ocr, nameSource, result: row.applySieveResult });
}
const applySummary = buildTrends({
  channelLabel: '個人申請',
  slug: 'apply',
  rowsByYear: applyRows,
  entry: (row) => ({
    sieveResultStandard: row.result?.sieveResultStandard || '',
    sieveResultItems: (row.result?.sieveResultItems || []).map(({ subjects, score }) => ({ subjects, score })),
    ...(row.nameSource ? { nameSource: row.nameSource, departmentNameOcr: row.departmentNameOcr } : {}),
  }),
  // 篩選科目（組合）不同時，最低級分不宜直接比較。
  comparableKey: (entry) => entry.sieveResultItems.map((item) => item.subjects.join('+')).join(' '),
  description: '113–115 學年度個人申請第一階段篩選各科最低級分，以校名＋系組名串接。113 為官方圖檔 OCR，nameSource 說明系組名如何對應（ocrOnly 表示只有 OCR 名稱）；comparableAcrossYears 為 false 時三年篩選科目不同。',
  sources: ['https://www.cac.edu.tw/cacportal/apply_his_report/113/113_sieve_standard/collegeList.htm', '甄選會 114、115 學年度篩選標準一覽表'],
});

console.log(JSON.stringify({ star: starSummary, apply: { ...applySummary, nameMatching113: nameFix } }, null, 2));
