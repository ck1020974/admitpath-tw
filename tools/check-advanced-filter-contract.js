const fs = require("fs");
const path = require("path");
const vm = require("vm");

const appJsPath = path.join(__dirname, "..", "site", "app.js");
const indexPath = path.join(__dirname, "..", "site", "index.html");
const recordsPath = path.join(__dirname, "..", "site", "data", "admissions_records.json");
const groupsPath = path.join(__dirname, "..", "site", "data", "group_departments.json");

const source = fs.readFileSync(appJsPath, "utf8");
const index = fs.readFileSync(indexPath, "utf8");
const records = JSON.parse(fs.readFileSync(recordsPath, "utf8"));
const groups = JSON.parse(fs.readFileSync(groupsPath, "utf8"));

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
  "advancedFilterDrawer",
  "openAdvancedFiltersButton",
  "advancedFilterSummary",
].forEach((pattern) => {
  if (!index.includes(pattern)) fail(`Missing advanced filter markup: ${pattern}`);
});

[
  "recordMatchesAdvancedFilters",
  "recordSubjectKeys",
  "schoolOwnership",
  "isTopUniversity",
  "renderAdvancedFilterDrawer",
  "advancedFilterSummaryText",
].forEach((name) => extractFunction(name));

const sandbox = {
  state: {
    groups,
    filters: {
      advanced: {
        excludedSubjects: [],
        groups: [],
        schools: [],
      },
    },
  },
  normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/[（）]/g, (char) => (char === "（" ? "(" : ")"));
  },
};

vm.createContext(sandbox);
vm.runInContext([
  extractFunction("recordMatchesAdvancedFilters"),
  extractFunction("recordSubjectKeys"),
  extractFunction("recordRankedSubjectKeys"),
  extractFunction("advancedSubjectKeysFromText"),
  extractFunction("advancedSubjectKey"),
  extractFunction("shortSubject"),
  extractFunction("normalizeSubject"),
  extractFunction("schoolOwnership"),
  extractFunction("isTopUniversity"),
  extractFunction("specialAdmissionInfo"),
  extractFunction("specialAdmissionModeAllows"),
  extractFunction("advancedCategoryNeedles"),
  extractFunction("groupRowsToNeedles"),
  extractFunction("categorySelectionNames"),
  extractFunction("cachedGroupNeedles"),
  extractFunction("stripSchoolCampus"),
  extractFunction("groupKey"),
  extractFunction("withoutCampus"),
  extractFunction("isSameDepartmentTrack"),
  extractFunction("recordDepartmentKeys"),
  extractFunction("matchesGroup"),
].join("\n\n"), sandbox);

const ntuApply = records.find((record) => (
  record.channelKey === "personal_application"
  && record.schoolName === "國立臺灣大學"
  && record.departmentName.includes("中國文學")
));
if (!ntuApply) fail("Could not find NTU personal application sample.");

if (!sandbox.isTopUniversity(ntuApply)) fail("NTU should be treated as a top university.");
if (sandbox.schoolOwnership(ntuApply) !== "public") fail("National universities should be public.");

sandbox.state.filters.advanced.excludedSubjects = ["數A"];
if (!sandbox.recordMatchesAdvancedFilters(ntuApply)) {
  fail("An alternative 數B threshold should remain available when excluding 數A.");
}
// 「數A不篩選」：數A有篩選倍率的排除；只有檢定門檻的保留。
const screens = (record, name) => (record.cacDetail?.screeningSubjects || [])
  .some((item) => sandbox.advancedSubjectKeysFromText(item.subject).includes(name) && /\d/.test(String(item.screening_multiplier || "")));
const thresholdOnly = (record, name) => !screens(record, name)
  && !(record.applySieveResult?.rankedItems || []).some((item) => (item.subjects || []).some((s) => sandbox.advancedSubjectKeysFromText(s).includes(name)))
  && (record.cacDetail?.screeningSubjects || []).some((item) => sandbox.advancedSubjectKeysFromText(item.subject).includes(name) && item.standard && item.standard !== "--");
const applyRecords = records.filter((record) => record.channelKey === "personal_application");
const mathAScreened = applyRecords.find((record) => screens(record, "數A"));
if (!mathAScreened || sandbox.recordMatchesAdvancedFilters(mathAScreened)) fail("數A不篩選 should exclude programs that screen on 數A.");
sandbox.state.filters.advanced.excludedSubjects = ["國文"];
const chineseThreshold = applyRecords.find((record) => thresholdOnly(record, "國文"));
if (!chineseThreshold || !sandbox.recordMatchesAdvancedFilters(chineseThreshold)) fail("國文不篩選 should keep programs that only set a 國文 threshold.");
const chineseScreened = applyRecords.find((record) => screens(record, "國文"));
if (!chineseScreened || sandbox.recordMatchesAdvancedFilters(chineseScreened)) fail("國文不篩選 should exclude programs that screen on 國文.");
const distribution = records.find((record) => record.channelKey === "exam_distribution" && (record.weightedSubjects || []).some((item) => /國\s*文/.test(item.subject || "")));
if (distribution && sandbox.recordMatchesAdvancedFilters(distribution)) fail("國文不採計 should exclude distribution programs weighting 國文.");
// 「管道:科目」只套用在該管道：分發不採計國文，不影響個申。
sandbox.state.filters.advanced.excludedSubjects = ["分發:國文"];
if (!sandbox.recordMatchesAdvancedFilters(chineseScreened)) fail("分發:國文 should not affect personal application programs.");
if (distribution && sandbox.recordMatchesAdvancedFilters(distribution)) fail("分發:國文 should exclude distribution programs weighting 國文.");
sandbox.state.filters.advanced.excludedSubjects = ["個申:國文"];
if (sandbox.recordMatchesAdvancedFilters(chineseScreened)) fail("個申:國文 should exclude personal application programs screening on 國文.");
if (distribution && !sandbox.recordMatchesAdvancedFilters(distribution)) fail("個申:國文 should not affect distribution programs.");

sandbox.state.filters.advanced.excludedSubjects = [];
sandbox.state.filters.advanced.schools = ["國立臺灣大學"];
if (!sandbox.recordMatchesAdvancedFilters(ntuApply)) {
  fail("Selected school should include the matching record.");
}
const privateRecord = records.find((record) => record.schoolName && !record.schoolName.startsWith("國立") && !record.schoolName.startsWith("市立"));
if (!privateRecord) fail("Could not find private sample.");
if (sandbox.recordMatchesAdvancedFilters(privateRecord)) {
  fail("Unselected school should be excluded.");
}

sandbox.state.filters.advanced.schools = [];
sandbox.state.filters.advanced.groups = ["資訊學群"];
if (sandbox.recordMatchesAdvancedFilters(ntuApply)) {
  fail("Chinese literature should be excluded when 資訊學群 is selected.");
}

const ntuCs = records.find((record) => record.schoolName === "國立臺灣大學" && record.departmentName.includes("資訊工程"));
if (!ntuCs) fail("Could not find NTU CS sample.");
if (!sandbox.recordMatchesAdvancedFilters(ntuCs)) {
  fail("NTU CS should match 資訊學群.");
}

sandbox.state.filters.advanced.groups = [];
const addedSpecialGroups = records.filter(record => /飛鳶/.test(`${record.departmentName || ""} ${record.category || ""}`));
if (!addedSpecialGroups.some(record => record.departmentName.includes("飛鳶"))) fail("Missing 飛鳶 fixture.");
// 中正紫荊是不分系學程、臺師大青年儲蓄帳戶組不限弱勢：兩者都是一般校系。
for (const record of records.filter(record => /紫荊|青年儲蓄/.test(record.departmentName || ""))) {
  if (sandbox.specialAdmissionInfo(record).special) fail(`Should be a general program: ${record.departmentName}`);
}
for (const record of addedSpecialGroups) {
  if (!sandbox.specialAdmissionInfo(record).special) fail(`Not classified as special: ${record.departmentName}`);
  if (record.channelKey === "special_selection") continue;
  sandbox.state.filters.advanced.specialAdmissionMode = "exclude";
  if (sandbox.recordMatchesAdvancedFilters(record)) fail(`Special group leaked into general results: ${record.departmentName}`);
  for (const mode of ["include", "only"]) {
    sandbox.state.filters.advanced.specialAdmissionMode = mode;
    if (!sandbox.recordMatchesAdvancedFilters(record)) fail(`Special group missing in ${mode}: ${record.departmentName}`);
  }
}
console.log(`Advanced filter contract check passed, including ${addedSpecialGroups.length} 飛鳶 records.`);
