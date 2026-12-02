const fs = require("fs");
const path = require("path");
const vm = require("vm");

const appJsPath = path.join(__dirname, "..", "site", "app.js");
const indexPath = path.join(__dirname, "..", "site", "index.html");
const recordsPath = path.join(__dirname, "..", "site", "data", "admissions_records.json");
const resultsPath = path.join(__dirname, "..", "site", "data", "distribution_results.json");
const groupsPath = path.join(__dirname, "..", "site", "data", "group_departments.json");
const standardsPath = path.join(__dirname, "..", "site", "data", "ceec_gsat_five_standard_scores.json");

const source = fs.readFileSync(appJsPath, "utf8");
const index = fs.readFileSync(indexPath, "utf8");
const records = JSON.parse(fs.readFileSync(recordsPath, "utf8"));
const results = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
const groups = JSON.parse(fs.readFileSync(groupsPath, "utf8"));
const standards = JSON.parse(fs.readFileSync(standardsPath, "utf8"));
const applySieveOverrideMatch = source.match(/const\s+APPLY_SIEVE_SCORE_OVERRIDES\s*=\s*\{[\s\S]*?\n\};/);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function extractFunction(name) {
  const match = source.match(new RegExp(`function\\s+${name}\\s*\\(`));
  const start = match ? match.index : -1;
  if (start < 0) fail(`Could not find ${name} in site/app.js`);
  let index = source.indexOf("{", start);
  let depth = 0;
  for (; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  fail(`Could not parse ${name} in site/app.js`);
}

[
  'data-view="placement"',
  'id="placementView"',
  'id="placementResults"',
  'data-placement-score="數A"',
  'id="placementYearFilter"',
  'id="placementChannelFilter"',
  'data-placement-school-scope="public"',
  'data-placement-school-scope="central"',
  'id="placementKeywordInput"',
].forEach((pattern) => {
  if (!index.includes(pattern)) fail(`Missing placement analysis markup: ${pattern}`);
});

[
  "defaultPlacementState",
  "renderPlacementAnalysis",
  "placementProfile",
  "evaluatePlacementRecord",
  "placementRecordRequirements",
  "placementMatchesFilters",
  "placementResultSummary",
].forEach((name) => extractFunction(name));

const sandbox = {
  AdmissionRules: require("../site/admission-rules.js"),
  Intl,
  state: {
    filters: { advanced: {} },
    records,
    results,
    groups,
    gsatStandards: standards,
    placement: {
      scores: {
        國文: 13,
        英文: 12,
        數A: 10,
        數B: "",
        社會: 12,
        自然: 13,
        英聽: "",
        在校: 8,
        數甲: "",
        數乙: "",
        歷史: "",
        地理: "",
        公民: "",
        物理: "",
        化學: "",
        生物: "",
      },
      channels: ["personal_application", "star_recommendation"],
      schoolOwnership: "all",
      topUniversityOnly: false,
      groups: ["資訊學群", "工程學群"],
      categories: ["資訊工程學類", "電機工程學類"],
      year: "all",
      channel: "all",
      schoolScope: "all",
      keyword: "",
    },
  },
  fmt: new Intl.NumberFormat("zh-Hant-TW"),
};

vm.createContext(sandbox);
vm.runInContext([
  applySieveOverrideMatch ? applySieveOverrideMatch[0] : "const APPLY_SIEVE_SCORE_OVERRIDES = {};",
  extractFunction("defaultPlacementState"),
  extractFunction("placementProfile"),
  extractFunction("placementSubjects"),
  extractFunction("placementAnalysisRows"),
  extractFunction("placementStatusWeight"),
  extractFunction("evaluatePlacementRecord"),
  extractFunction("evaluatePlacementRecordBase"),
  extractFunction("placementSafetyMargin"),
  extractFunction("placementMissingReason"),
  extractFunction("evaluateTechPlacement"),
  extractFunction("formatTechLevel"),
  extractFunction("formatTechGap"),
  extractFunction("placementRecordRequirements"),
  extractFunction("placementApplyRequirements"),
  extractFunction("applySieveOverrideConfig"),
  extractFunction("applySieveRankedItems"),
  extractFunction("placementStarRequirements"),
  extractFunction("placementDistributionRequirements"),
  extractFunction("uniquePlacementRequirements"),
  extractFunction("placementMatchesFilters"),
  extractFunction("placementSchoolScopeAllows"),
  extractFunction("placementSelectedNeedles"),
  extractFunction("placementChannelHasRequiredScores"),
  extractFunction("placementResultSummary"),
  extractFunction("placementRequirementLabel"),
  extractFunction("placementScoreValue"),
  extractFunction("placementRequirementResult"),
  extractFunction("advancedSubjectKey"),
  extractFunction("advancedSubjectKeysFromText"),
  extractFunction("schoolOwnership"),
  extractFunction("isTopUniversity"),
  extractFunction("specialAdmissionInfo"),
  extractFunction("specialAdmissionModeAllows"),
  extractFunction("advancedCategoryNeedles"),
  extractFunction("groupRowsToNeedles"),
  extractFunction("categorySelectionNames"),
  extractFunction("cachedGroupNeedles"),
  extractFunction("isTechRecord"),
  extractFunction("shortcutList"),
  extractFunction("schoolScopesAllow"),
  extractFunction("regionsAllow"),
  extractFunction("stripSchoolCampus"),
  extractFunction("groupKey"),
  extractFunction("withoutCampus"),
  extractFunction("isSameDepartmentTrack"),
  extractFunction("recordDepartmentKeys"),
  extractFunction("matchesGroup"),
  extractFunction("distributionResult"),
  extractFunction("distributionSubjectLabel"),
  extractFunction("distributionWeightLabel"),
  extractFunction("shortSubject"),
  extractFunction("normalizeSubject"),
  extractFunction("subjectKey"),
  extractFunction("normalize"),
  extractFunction("recordSearchText"),
  extractFunction("queryKeywordMatches"),
].join("\n\n"), sandbox);

const profile = sandbox.placementProfile();
if (!profile.channels.includes("personal_application") || !profile.channels.includes("star_recommendation")) {
  fail("Placement profile should expose selected channels.");
}

const ntuCs = records.find((record) => record.schoolName === "國立臺灣大學" && record.departmentName.includes("資訊工程"));
if (!ntuCs) fail("Could not find NTU CS sample.");
if (!sandbox.placementMatchesFilters(ntuCs, profile)) {
  fail("NTU CS should match selected 資訊/工程學類 filters.");
}

const ntuLiterature = records.find((record) => record.schoolName === "國立臺灣大學" && record.departmentName.includes("中國文學"));
if (!ntuLiterature) fail("Could not find NTU literature sample.");
if (sandbox.placementMatchesFilters(ntuLiterature, profile)) {
  fail("Literature should not match selected 資訊/工程學類 filters.");
}

const evaluation = sandbox.evaluatePlacementRecord(ntuCs, profile);
if (!["safe", "match", "near", "miss", "missing"].includes(evaluation.status)) {
  fail(`Unexpected placement status: ${evaluation.status}`);
}
if (!Array.isArray(evaluation.requirements) || !evaluation.requirements.length) {
  fail("Placement evaluation should expose checked requirements.");
}
if (!sandbox.placementResultSummary(evaluation)) {
  fail("Placement evaluation should provide a readable summary.");
}

const mergedRequirements = sandbox.uniquePlacementRequirements([
  { kind: "score", subjects: ["國文"], threshold: 10, source: "篩選" },
  { kind: "score", subjects: ["國文"], threshold: 12, source: "申請" },
  { kind: "score", subjects: ["英文"], threshold: 11, source: "篩選" },
]);
if (mergedRequirements.length !== 2 || mergedRequirements.find((item) => item.subjects[0] === "國文")?.threshold !== 12) {
  fail("Duplicate subject thresholds should keep only the stricter, higher requirement.");
}
if (sandbox.placementRequirementLabel({ kind: "score", subjects: ["國文"], actual: 11, threshold: 13 }) !== "國文 11／13") {
  fail("Single-subject labels should clearly separate the entered score and the threshold.");
}

// 保底：最緊的篩選門檻超過 2 分以上；檢定只需通過，不影響保底判斷。
const margin = (reqs) => sandbox.placementSafetyMargin(reqs);
if (margin([{ status: "match", gap: -2, source: "倍率篩選" }, { status: "match", gap: -5, source: "倍率篩選" }]) !== 2) {
  fail("Safety margin should use the tightest screening threshold.");
}
if (margin([{ status: "match", gap: -3, source: "倍率篩選" }, { status: "match", gap: 0, source: "檢定" }]) !== 3) {
  fail("Pass/fail 檢定 thresholds should not block 保底.");
}
const star = (rank) => sandbox.evaluatePlacementRecord(
  { channelKey: "star_recommendation", starRankStandard: { academicRankPercentileStandard: "20%" } },
  { ...profile, scores: { ...profile.scores, 在校: rank } }).status;
if (star(20) !== "match" || star(19) !== "match" || star(18) !== "safe" || star(21) === "safe") {
  fail("Exactly meeting or +1 should be 符合; +2 or more should be 保底.");
}

const ntnu = { schoolName: "國立臺灣師範大學" };
const ncue = { schoolName: "國立彰化師範大學" };
if (!sandbox.placementSchoolScopeAllows(ntnu, "ntnu") || sandbox.placementSchoolScopeAllows(ncue, "ntnu")) {
  fail("師大 should only include 國立臺灣師範大學.");
}
if (sandbox.placementSchoolScopeAllows(ntnu, "teacher") || !sandbox.placementSchoolScopeAllows(ncue, "teacher")) {
  fail("師範 should include other normal/education universities but not 臺師大.");
}

const started = Date.now();
const cachedRows = sandbox.placementAnalysisRows(profile);
const coldMs = Date.now() - started;
const warmStarted = Date.now();
if (sandbox.placementAnalysisRows(profile) !== cachedRows) fail("Unchanged criteria must reuse analysis.");
const warmMs = Date.now() - warmStarted;
const collator = new Intl.Collator("zh-Hant");
const originalRows = records.filter(record => sandbox.placementMatchesFilters(record, profile))
  .map(record => ({ record, evaluation: sandbox.evaluatePlacementRecord(record, profile) }))
  .sort((a, b) => Number(b.record.year) - Number(a.record.year)
    || sandbox.placementStatusWeight(a.evaluation.status) - sandbox.placementStatusWeight(b.evaluation.status)
    || Number(a.evaluation.specialConditions) - Number(b.evaluation.specialConditions)
    || sandbox.isTechRecord(a.record) - sandbox.isTechRecord(b.record)
    || a.evaluation.gapTotal - b.evaluation.gapTotal
    || (a.evaluation.margin ?? 0) - (b.evaluation.margin ?? 0)
    || collator.compare(`${a.record.schoolCode}${a.record.departmentName}`, `${b.record.schoolCode}${b.record.departmentName}`));
if (JSON.stringify(cachedRows) !== JSON.stringify(originalRows)) fail("Cached analysis changed results/order.");
console.log(`Placement analysis contract check passed (${cachedRows.length} matching candidates; cold ${coldMs} ms, cached ${warmMs} ms).`);
