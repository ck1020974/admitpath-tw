'use strict';
// 把 tools/special_requirements_116_private/*.js（依各校 116 特殊選才簡章整理的報名資格）併入
// site/data/special_requirements_116.json。國立大學部分原本就在該檔內，這裡補私校與漏掉的校系。
// 用法：node tools/merge_special_requirements_116.js [--check]
//
// 各校檔案格式：{ school, sourceUrl, records: { 系名: 條件 } }
// - 系名寫法同教育部校系表；資安外加名額寫成「系名【資安外加】」；分校區學校寫成「銘傳大學(臺北)|系名」。
// - 條件為 [[type, text], ...] 時，代表「符合任一條件即可」（logic any）。
// - 也可寫成 { logic, n, name, items } 單一群組，或 { groups: [...], recommend }。
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const target = path.join(root, 'site', 'data', 'special_requirements_116.json');
const admissions = JSON.parse(fs.readFileSync(path.join(root, 'site', 'data', 'special_admissions_116.json'), 'utf8')).records;
const known = new Set(admissions.map((r) => `${r.school}|${r.department}|${r.plan}`));
const TYPES = new Set(['identity', 'lang', 'apcs', 'exam', 'cert', 'rank', 'class', 'contest', 'work', 'course', 'experience', 'talent', 'recommend', 'other']);
const LOGIC = new Set(['any', 'all', 'nOf', 'open', 'identity']);

function group(spec) {
  const items = Array.isArray(spec) ? spec : spec.items;
  const out = { logic: Array.isArray(spec) ? 'any' : spec.logic || 'any', items: items.map(([type, text]) => ({ type, text })) };
  if (!Array.isArray(spec)) {
    if (spec.n) out.n = spec.n;
    if (spec.name) out.name = spec.name;
    if (spec.alt) out.alt = spec.alt;
  }
  return out;
}

const data = JSON.parse(fs.readFileSync(target, 'utf8'));
const errors = [];
let added = 0;
const dir = path.join(__dirname, 'special_requirements_116_private');
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
  const mod = require(path.join(dir, file));
  for (const [name, spec] of Object.entries(mod.records)) {
    const [school, rawDept] = name.includes('|') ? name.split('|') : [mod.school, name];
    const plan = rawDept.endsWith('【資安外加】') ? '資安外加' : '特殊選才';
    const department = rawDept.replace('【資安外加】', '');
    const key = `${school}|${department}|${plan}`;
    if (!known.has(key)) errors.push(`${file}: 教育部校系表沒有 ${key}`);
    const groups = (!Array.isArray(spec) && spec.groups ? spec.groups : [spec]).map(group);
    for (const g of groups) {
      if (!LOGIC.has(g.logic)) errors.push(`${file}: ${key} 不明的 logic ${g.logic}`);
      for (const item of g.items) {
        if (!TYPES.has(item.type)) errors.push(`${file}: ${key} 不明的 type ${item.type}`);
        if (!item.text) errors.push(`${file}: ${key} 空白條件`);
      }
    }
    data.records[key] = { groups, sourceUrl: spec.sourceUrl || mod.sourceUrl, ...(spec.recommend ? { recommend: spec.recommend } : {}) };
    added += 1;
  }
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
const missing = admissions.filter((r) => !data.records[`${r.school}|${r.department}|${r.plan}`]);
console.log(`併入 ${added} 個校系；仍缺 ${missing.length} 個`);
if (process.argv.includes('--missing')) for (const r of missing) console.log(`  ${r.school}|${r.department}|${r.plan}`);
data.note = '依各校 116 學年度特殊選才簡章整理（國立與私立大學），報名前請以學校公告為準。';
// 與原檔一致：一格縮排。
if (!process.argv.includes('--check')) fs.writeFileSync(target, `${JSON.stringify(data, null, 1)}\n`);
