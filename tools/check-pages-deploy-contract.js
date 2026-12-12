const fs = require("fs");
const path = require("path");

const workflowPath = path.resolve(__dirname, "..", ".github", "workflows", "deploy-pages.yml");

function assert(condition, message) {
  if (!condition) {
    console.error(message);
    process.exit(1);
  }
}

assert(fs.existsSync(workflowPath), "Missing GitHub Pages deployment workflow");

const workflow = fs.readFileSync(workflowPath, "utf8");
assert(workflow.includes("actions/configure-pages@"), "Workflow should configure GitHub Pages");
assert(workflow.includes("actions/upload-pages-artifact@v5"), "Workflow should use the Node 24-compatible Pages artifact action");
assert(workflow.includes("path: ./site"), "Workflow should deploy the site directory, not the repository root");
assert(workflow.includes("actions/deploy-pages@"), "Workflow should deploy the Pages artifact");

// 資料與程式更新後瀏覽器要抓到新版：資料檔版本號由 build_site_data.js 產生，CSS／JS 版本號部署時蓋上。
assert(workflow.includes("node tools/build_site_data.js"), "Workflow should build site data (data_years.json carries per-file data versions)");
assert(workflow.includes("node tools/stamp_asset_versions.js"), "Workflow should stamp CSS/JS asset versions from file contents");
assert(workflow.indexOf("stamp_asset_versions") > workflow.indexOf("run_tests"), "Stamp asset versions after tests, right before upload");
assert(!/data_years\.json/.test(workflow.split("Remove internal review pages")[1]?.split("Upload website")[0] || ""), "data_years.json must be deployed");

assert(workflow.includes("node tools/build_dept_pages.js --update-sitemap"), "Workflow should build department pages and add them to the sitemap");
assert(workflow.indexOf("build_dept_pages") < workflow.indexOf("stamp_asset_versions"), "Build department pages before stamping asset versions");

console.log("Pages deployment contract check passed.");
