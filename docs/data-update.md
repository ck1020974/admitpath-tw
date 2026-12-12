# 更新校系資料（新增年度）

網站的年度全部由資料自動判斷，新增年度時**不需要改 `site/app.js` 或 `site/index.html`**。
照下面放好檔案、跑測試，推上 main 後部署流程會自動完成其餘工作。

## 網站怎麼決定要顯示哪些年度

- **校系查詢預設「最新年度」**：每個管道各自看自己最新的一年。例如 116 個申簡章已公告、116 分發還沒公告時，個申看 116、分發看 115。
- **年度選單**只列全站最近兩個年度（今年、去年），加上「最新年度」。
- **更早的年度**仍留在資料裡，校系詳情的近三年趨勢與落點分析照常使用，只是不放在年度選單。
- **簡章已公告、結果還沒公布**的年度要標 `resultsPending: true`：校系查詢會列出（詳情頁自動帶前一年的結果），落點分析會略過。

## 各類資料放在哪裡

| 資料 | 位置與檔名 | 說明 |
|---|---|---|
| 個申、繁星、分發、四技 | `site/data/records/年度_管道.json`（例如 `117_personal_application.json`） | 每筆需有 `id`、`year`（數字）、`channel`、`channelKey`、`schoolName`、`departmentName` |
| 軍校 | `site/data/records/年度_military_application.json` | `channelKey` 為 `personal_application`，並有 `militaryAdmission` |
| 特殊選才 | `site/data/special_admissions_年度.json` | `records` 陣列，每筆需有 `id`、`year`、`school`、`department`、`plan` |
| 特選報名門檻 | `site/data/special_requirements_年度.json` | 網站自動使用年度最新的一份 |
| 近三年趨勢 | `site/data/apply_trends_起年_迄年.json`（繁星 `star_`、分發 `distribution_`） | 網站自動使用迄年最新的一份 |

`channelKey` 只能是 `personal_application`、`star_recommendation`、`exam_distribution`、`tech_application`。

## 常用匯入工具

| 資料 | 工具 |
|---|---|
| 個申、繁星簡章 | `tools/import_cac_year.py 年度`（步驟寫在檔案開頭） |
| 簡章已公告、結果未公布 | `node tools/annotate_rule_changes.js 年度`（標 `resultsPending` 並比對與前一年的差異）；結果公布後用 `--clear 年度` |
| 四技申請 | `tools/import_tech_application.py` |
| 特殊選才（教育部 PDF 附件） | `python tools/import_special_admissions_pdf.py 一般附件.pdf 資安附件.pdf --year 年度` |

## 步驟

1. 用匯入工具產生資料（工具都在 `tools/`）。匯入工具改的是合併檔 `site/data/admissions_records.json` 時，接著執行：
   ```bash
   node tools/records_store.js split
   ```
   它會把資料依「年度_管道」寫回 `site/data/records/`，並更新 `records/index.json`。
2. 匯入某年度的**錄取結果**時，記得把該年度的 `resultsPending` 拿掉（或改成 `false`）。
3. 產生網站用的資料檔，並檢查格式：
   ```bash
   node tools/build_site_data.js
   ```
   ```bash
   node tools/run_tests.js
   ```
   `check-records-format.js` 會列出格式問題（年度不是數字、管道寫錯、缺少校名、ID 重複、檔名不對、舊年度還標著 `resultsPending` 等），全部通過才會部署。
4. 推上 main。部署流程會：
   - 依實際檔案產生 `data/data_years.json`：特殊選才有哪些年度、特選報名門檻與趨勢檔用哪一份，以及每個資料檔依內容算出的版本號（檔案有改，學生的瀏覽器才會重新下載）。
   - 依檔案內容替 CSS／JS 網址蓋上版本號，不必手動改 `index.html` 的 `?v=`。

## 本機預覽

```bash
node tools/build_site_data.js
```
```bash
node tools/serve-site.js site 5173
```
