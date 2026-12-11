'use strict';
// 113–115 學年度趨勢檔共用的系組串接邏輯（分發入學、個人申請、繁星推薦）。
// 各管道每年都可能重編代碼或沿用代碼換系名，因此以「校名＋系組名」串接，
// 某年缺少時以名稱比對推測原因，並套用人工確認的更名對照。
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'site', 'data');
const auditDir = path.join(root, 'docs', 'audits');
const YEARS = [113, 114, 115];

const norm = (value) => String(value || '').replace(/[()（）【】\[\]\s\-－、．.,，:：]/g, '').replace(/臺/g, '台');
// 校名更改：舊名 → 新名（比對時視為同一校）。
const SCHOOL_ALIASES = { 馬偕醫學院: '馬偕醫學大學' };
const schoolNorm = (name) => norm(SCHOOL_ALIASES[name] || name);
const baseName = (name) => {
  const match = norm(name).match(/^(.*?(學士學位學程|學士班|學系|系|學程))/);
  return match ? match[1] : norm(name);
};
const bigrams = (text) => new Set([...text].map((_, i) => text.slice(i, i + 2)).filter((gram) => gram.length === 2));
const similarity = (a, b) => {
  const ga = bigrams(norm(a));
  const gb = bigrams(norm(b));
  return [...ga].filter((gram) => gb.has(gram)).length / Math.max(1, Math.min(ga.size, gb.size));
};

function readJson(file, fallback) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) : fallback;
}

/**
 * @param {object} options
 * @param {string} options.channelLabel   例如「分發入學」
 * @param {string} options.slug           檔名用，例如 distribution
 * @param {Record<number, object[]>} options.rowsByYear  每列需有 schoolName、departmentName、programCode
 * @param {(row: object) => object} options.entry       每年保存的欄位
 * @param {(entry: object) => string} [options.comparableKey]  三年此值相同才視為分數可直接比較
 * @param {string} options.description
 * @param {string[]} options.sources
 */
function buildTrends(options) {
  const { channelLabel, slug, rowsByYear, entry, comparableKey, description, sources } = options;
  const programKey = (row) => `${schoolNorm(row.schoolName)}|${norm(row.departmentName)}`;
  const index = Object.fromEntries(YEARS.map((y) => [y, new Map((rowsByYear[y] || []).map((row) => [programKey(row), row]))]));

  function relatedPrograms(row, year) {
    return (rowsByYear[year] || [])
      .filter((other) => schoolNorm(other.schoolName) === schoolNorm(row.schoolName))
      .map((other) => ({ other, sameBase: baseName(other.departmentName) === baseName(row.departmentName), score: similarity(row.departmentName, other.departmentName) }))
      .filter((item) => item.sameBase || item.score >= 0.6)
      .sort((a, b) => (b.sameBase - a.sameBase) || (b.score - a.score))
      .slice(0, 4);
  }

  // 推測某系組在另一年缺少的原因（以名稱比對，屬推測，非官方說明）。
  function explainAbsence(row, year) {
    if (!(rowsByYear[year] || []).some((other) => schoolNorm(other.schoolName) === schoolNorm(row.schoolName))) {
      return { reason: 'school_absent', label: `該校該年未參加${channelLabel}`, related: [] };
    }
    const related = relatedPrograms(row, year);
    const names = related.map(({ other }) => `${other.programCode} ${other.departmentName}`);
    if (related.some((item) => item.sameBase)) return { reason: 'regrouped', label: '系組調整（同系分組、合併或組名更動）', related: names };
    if (related.length) return { reason: 'renamed', label: '疑似更名（名稱相近，需人工確認）', related: names };
    return { reason: 'unmatched', label: '查無相近系組（多為新設或停招，需人工確認）', related: [] };
  }

  const programs = [];
  const used = Object.fromEntries(YEARS.map((y) => [y, new Set()]));
  for (const year of [...YEARS].reverse()) {
    for (const row of rowsByYear[year] || []) {
      const key = programKey(row);
      if (used[year].has(key)) continue;
      const years = {};
      for (const y of YEARS) {
        const match = index[y].get(key);
        if (!match) continue;
        used[y].add(key);
        years[y] = { programCode: match.programCode, departmentName: match.departmentName, ...entry(match) };
      }
      programs.push({
        schoolName: row.schoolName,
        departmentName: row.departmentName,
        years,
        missingYears: YEARS.filter((y) => !years[y]).map((y) => ({ year: y, ...explainAbsence(row, y) })),
      });
    }
  }

  // 人工確認的更名對照：把舊系組各年資料併到新系組（舊名可能沿用到 114）。
  // 113→114→115 連續更名時，兩筆對照指向同一個 113 代碼，依序合併後會成為同一條三年資料。
  const manual = readJson(path.join(__dirname, `${slug}_program_links.json`), { links: [], confirmedNew: [] });
  const findProgram = (school, dept) => programs.find((p) => schoolNorm(p.schoolName) === schoolNorm(school) && norm(p.departmentName) === norm(dept));
  for (const link of manual.links || []) {
    const target = findProgram(link.schoolName, link.departmentName);
    const source = programs.find((p) => schoolNorm(p.schoolName) === schoolNorm(link.schoolName) && p.years[113]?.programCode === link.programCode113);
    if (!target || !source || target === source) {
      console.warn(`略過無法套用的對照：${link.schoolName} ${link.departmentName} ← 113 代碼 ${link.programCode113}`);
      continue;
    }
    const moved = YEARS.filter((y) => !target.years[y] && source.years[y]);
    for (const y of moved) {
      target.years[y] = source.years[y];
      delete source.years[y];
    }
    target.linkedBy = 'manual';
    if (link.note) target.manualNotes = [...(target.manualNotes || []), ...(source.manualNotes || []), link.note];
    target.missingYears = target.missingYears.filter((m) => !moved.includes(m.year));
    if (!YEARS.some((y) => source.years[y])) programs.splice(programs.indexOf(source), 1);
    else source.missingYears.push(...moved.map((y) => ({ year: y, reason: 'merged', label: '該年資料已人工併入其他系組', related: [`${target.schoolName} ${target.departmentName}`] })));
  }
  for (const item of manual.confirmedNew || []) {
    const program = findProgram(item.schoolName, item.departmentName);
    if (!program) continue;
    const firstYear = YEARS.find((y) => program.years[y]);
    for (const miss of program.missingYears.filter((m) => m.year < firstYear)) {
      Object.assign(miss, { reason: 'confirmed_new', label: '人工確認：新設系組', related: [] });
    }
    if (item.note) program.manualNotes = [...(program.manualNotes || []), item.note];
  }
  // 系組名以最新一年為準，較早年度用過的名稱列在 formerNames。
  for (const program of programs) {
    const present = YEARS.filter((y) => program.years[y]);
    program.departmentName = program.years[present[present.length - 1]].departmentName;
    const former = [];
    for (const y of present) {
      const name = program.years[y].departmentName;
      if (norm(name) === norm(program.departmentName)) continue;
      const existing = former.find((item) => item.name === name);
      if (existing) existing.years.push(y);
      else former.push({ name, years: [y] });
    }
    if (former.length) program.formerNames = former;
  }
  if (comparableKey) {
    for (const program of programs) {
      const present = YEARS.filter((y) => program.years[y]);
      program.comparableAcrossYears = new Set(present.map((y) => comparableKey(program.years[y]))).size === 1;
    }
  }
  programs.sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'zh-Hant') || a.departmentName.localeCompare(b.departmentName, 'zh-Hant'));

  const allYears = programs.filter((program) => YEARS.every((y) => program.years[y]));
  const tally = (rows) => rows.reduce((acc, row) => ((acc[row.label] = (acc[row.label] || 0) + 1), acc), {});
  const missing113 = programs.filter((p) => !p.years[113] && (p.years[114] || p.years[115]))
    .map((p) => ({ program: p, ...p.missingYears.find((m) => m.year === 113) }));
  const closedAfter113 = programs.filter((p) => p.years[113] && !p.years[115])
    .map((p) => ({ program: p, ...p.missingYears.find((m) => m.year === 115) }));
  const summary = {
    counts: Object.fromEntries(YEARS.map((y) => [y, (rowsByYear[y] || []).length])),
    linkedAllThreeYears: allYears.length,
    ...(comparableKey ? { linkedAllThreeYearsComparable: allYears.filter((p) => p.comparableAcrossYears).length } : {}),
    missingIn113: missing113.length,
    missingIn113ByReason: tally(missing113),
    in113ButNotIn115: closedAfter113.length,
    in113ButNotIn115ByReason: tally(closedAfter113),
  };

  fs.writeFileSync(path.join(dataDir, `${slug}_trends_113_115.json`), `${JSON.stringify({ description, sources, summary, programs })}\n`);

  const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csvRows = [['類型', '校名', '系組名', '114代碼', '115代碼', '113代碼', '推測原因', '相關系組']];
  for (const item of missing113) {
    csvRows.push(['113 缺少', item.program.schoolName, item.program.departmentName, item.program.years[114]?.programCode, item.program.years[115]?.programCode, '', item.label, item.related.join(' / ')]);
  }
  for (const item of closedAfter113) {
    csvRows.push(['113 有、115 沒有', item.program.schoolName, item.program.departmentName, item.program.years[114]?.programCode, '', item.program.years[113].programCode, item.label, item.related.join(' / ')]);
  }
  fs.mkdirSync(auditDir, { recursive: true });
  fs.writeFileSync(path.join(auditDir, `113-115-${slug}-coverage.csv`), `﻿${csvRows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`);

  const lines = [
    `# 113–115 學年度${channelLabel}系組比對`,
    '',
    `各年系組以校名＋系組名串接（代碼每年可能重編）。資料來源：${sources.join('、')}`,
    '',
    '| 學年度 | 系組數 |', '| --- | --- |',
    ...YEARS.map((y) => `| ${y} | ${summary.counts[y]} |`),
    '',
    `- 三年都有的系組：${summary.linkedAllThreeYears}${comparableKey ? `，其中三年條件相同、分數可直接比較：${summary.linkedAllThreeYearsComparable}` : ''}`,
    `- 114 或 115 有、113 沒有：${summary.missingIn113}`,
    ...Object.entries(summary.missingIn113ByReason).map(([label, n]) => `  - ${label}：${n}`),
    `- 113 有、115 沒有：${summary.in113ButNotIn115}`,
    ...Object.entries(summary.in113ButNotIn115ByReason).map(([label, n]) => `  - ${label}：${n}`),
    '',
    '原因由名稱比對推測，不是官方說明；「疑似更名」與「查無相近系組」請人工確認。完整清單見同目錄的 CSV。',
    '',
    '## 113 缺少、且不是同系分組調整的系組',
    '',
    '| 首次出現 | 校名 | 系組名 | 推測原因 | 113 相關系組 |', '| --- | --- | --- | --- | --- |',
    ...missing113.filter((item) => item.reason !== 'regrouped').map((item) => `| ${item.program.years[114] ? 114 : 115} | ${item.program.schoolName} | ${item.program.departmentName} | ${item.label} | ${item.related.join('、') || '—'} |`),
    '',
  ];
  fs.writeFileSync(path.join(auditDir, `113-115-${slug}-coverage.md`), lines.join('\n'));
  return summary;
}

module.exports = { YEARS, dataDir, norm, schoolNorm, similarity, readJson, buildTrends };
