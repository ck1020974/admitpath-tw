'use strict';
// 部署時把 site/*.html 裡本站 CSS／JS 網址的 ?v= 換成依檔案內容算出的版本號：
// 檔案改了，瀏覽器就會下載新版；沒改的檔案沿用快取。改程式後不必再手動改 index.html 的版本號。
// 用法：node tools/stamp_asset_versions.js         改寫 site/*.html
//       node tools/stamp_asset_versions.js --check 只列出會改哪些，不寫檔
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const siteDir = path.resolve(__dirname, '../site');

function hashOf(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
}

function stamp(html, htmlDir) {
  let count = 0;
  const text = html.replace(/((?:href|src)=")(\.\/[^"?#]+\.(?:css|js))\?v=[^"]*(")/g, (match, before, url, after) => {
    const file = path.join(htmlDir, url);
    if (!fs.existsSync(file)) return match;
    count += 1;
    return `${before}${url}?v=${hashOf(file)}${after}`;
  });
  return { text, count };
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  for (const name of fs.readdirSync(siteDir).filter(item => item.endsWith('.html'))) {
    const file = path.join(siteDir, name);
    const { text, count } = stamp(fs.readFileSync(file, 'utf8'), siteDir);
    if (!check) fs.writeFileSync(file, text);
    if (count) console.log(`${name}: ${count} asset versions ${check ? 'checked' : 'stamped'}`);
  }
}

module.exports = { stamp, hashOf };
