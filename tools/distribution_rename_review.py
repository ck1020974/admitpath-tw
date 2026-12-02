"""113 分發入學系組更名人工確認表。

export：從 site/data/distribution_trends_113_115.json 產生確認表 Excel，列出 113 缺少、
        且程式判斷為「疑似更名」或「查無相近系組」的系組，附上程式建議的 113 舊系組。
import：讀回填好的 Excel，寫成 tools/distribution_program_links.json，
        build_distribution_trends.js 會依此把更名系組的三年分數串在一起。

用法：
  python tools/distribution_rename_review.py export [輸出 xlsx]
  python tools/distribution_rename_review.py import [填好的 xlsx]
  node tools/build_distribution_trends.js
"""
import json
import re
import sys
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
DEFAULT_XLSX = ROOT / "docs" / "audits" / "113-distribution-rename-review.xlsx"
LINKS_JSON = ROOT / "tools" / "distribution_program_links.json"

SHEET = "待確認系組"
CHOICES = ["同一系組", "不是同一系組（新設）", "不確定"]
COLUMNS = [
    ("編號", 6),
    ("類型", 16),
    ("校名", 16),
    ("系組名（114/115）", 34),
    ("首次出現", 9),
    ("最新代碼", 9),
    ("最新採計及加權", 30),
    ("最新最低分", 10),
    ("程式建議的 113 系組", 34),
    ("建議系組 113 採計及加權", 30),
    ("建議系組 113 最低分", 12),
    ("其他候選 113 系組", 40),
    ("確認結果", 20),
    ("對應的 113 代碼（選其他候選時填）", 18),
    ("備註", 24),
]
INPUT_COLUMNS = {"確認結果", "對應的 113 代碼（選其他候選時填）", "備註"}
FONT = "Arial"
INPUT_FILL = PatternFill("solid", start_color="FFFF00")
HEADER_FILL = PatternFill("solid", start_color="D9E1F2")
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def split_candidate(text):
    match = re.match(r"^(\d{4})\s+(.*)$", text or "")
    return (match.group(1), match.group(2)) if match else ("", text or "")


def export(path):
    trends = json.loads((DATA / "distribution_trends_113_115.json").read_text(encoding="utf-8"))
    results113 = json.loads((DATA / "distribution_results_113.json").read_text(encoding="utf-8"))
    rows = []
    for program in trends["programs"]:
        if "113" in program["years"]:
            continue
        miss = next((m for m in program["missingYears"] if m["year"] == 113), None)
        if not miss or miss["reason"] not in ("renamed", "unmatched"):
            continue
        latest_year = "115" if "115" in program["years"] else "114"
        latest = program["years"][latest_year]
        candidates = miss.get("related") or []
        code, name = split_candidate(candidates[0]) if candidates else ("", "")
        cand = results113.get(f"113-{code}", {}) if code else {}
        rows.append([
            "疑似更名" if miss["reason"] == "renamed" else "查無相近系組",
            program["schoolName"],
            program["departmentName"],
            int("114" if "114" in program["years"] else "115"),
            latest["programCode"],
            latest["weightedSubjectsCompact"],
            latest["regularMinScore"],
            f"{code} {name}".strip(),
            cand.get("weightedSubjectsCompact", ""),
            float(cand["regularMinScore"]) if re.fullmatch(r"\d+(\.\d+)?", cand.get("regularMinScore", "")) else None,
            "\n".join(candidates[1:]),
        ])
    rows.sort(key=lambda r: (r[0] != "疑似更名", r[1], r[2]))

    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    headers = [name for name, _ in COLUMNS]
    ws.append(headers)
    for index, row in enumerate(rows, start=1):
        ws.append([index, *row, None, None, None])
    for col, (name, width) in enumerate(COLUMNS, start=1):
        letter = ws.cell(row=1, column=col).column_letter
        ws.column_dimensions[letter].width = width
        head = ws.cell(row=1, column=col)
        head.font = Font(name=FONT, bold=True)
        head.fill = INPUT_FILL if name in INPUT_COLUMNS else HEADER_FILL
        head.alignment = Alignment(wrap_text=True, vertical="center")
        head.border = BORDER
        for r in range(2, len(rows) + 2):
            cell = ws.cell(row=r, column=col)
            cell.font = Font(name=FONT)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = BORDER
            if name in INPUT_COLUMNS:
                cell.fill = INPUT_FILL
            if name in ("最新最低分", "建議系組 113 最低分"):
                cell.number_format = "0.00"
            if name in ("最新代碼", "對應的 113 代碼（選其他候選時填）"):
                cell.number_format = "@"
    ws.freeze_panes = "E2"
    ws.auto_filter.ref = f"A1:{ws.cell(row=1, column=len(COLUMNS)).column_letter}{len(rows) + 1}"
    choice_col = ws.cell(row=1, column=headers.index("確認結果") + 1).column_letter
    validation = DataValidation(type="list", formula1='"' + ",".join(CHOICES) + '"', allow_blank=True)
    validation.error = "請從下拉選單選擇"
    ws.add_data_validation(validation)
    validation.add(f"{choice_col}2:{choice_col}{len(rows) + 1}")

    guide = wb.create_sheet("說明")
    lines = [
        ["113 分發入學系組更名確認表"],
        [],
        ["要填的欄位（黃色）"],
        ["確認結果", "從下拉選單選：同一系組／不是同一系組（新設）／不確定。不確定可先留著。"],
        ["對應的 113 代碼", "只有在「同一系組」、但正確的舊系組不是「程式建議的 113 系組」時才填，填其他候選前面的 4 位數代碼。"],
        ["備註", "任意文字，例如查到的更名公告。"],
        [],
        ["判斷提示"],
        ["", "採計科目與加權相近、最低分接近，通常是同一系組改名。"],
        ["", "一個舊系拆成多組、或多系合併成一系時，選與它最接近的一個舊系組即可；對不到就選「不是同一系組（新設）」。"],
        ["", "代碼每年重編，不同年代碼不同是正常的。"],
        [],
        ["填寫範例（僅示範，不在確認清單內）"],
        ["系組名（114/115）", "程式建議的 113 系組", "確認結果", "對應的 113 代碼", "備註"],
        ["國立成功大學 統計與資料科學學系", "0262 統計學系", "同一系組", "", "系名更改"],
        ["國立成功大學 能源工程國際學士學位學程", "（無）", "不是同一系組（新設）", "", "115 新設"],
        [],
        ["填完後", "存檔並告訴 Claude，或執行：python tools/distribution_rename_review.py import"],
        ["資料來源", "大學分發委員會 113–115 學年度各系組最低錄取標準一覽表；候選系組由名稱比對產生，非官方對照。"],
    ]
    for line in lines:
        guide.append(line)
    guide.column_dimensions["A"].width = 36
    guide.column_dimensions["B"].width = 80
    for c in "CDE":
        guide.column_dimensions[c].width = 22
    for row in guide.iter_rows():
        for cell in row:
            cell.font = Font(name=FONT, bold=cell.row in (1, 3, 8, 13, 14))
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    guide["A1"].font = Font(name=FONT, bold=True, size=14)

    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    print(f"已產生 {path}（{len(rows)} 筆：疑似更名 {sum(r[0] == '疑似更名' for r in rows)}、查無相近 {sum(r[0] != '疑似更名' for r in rows)}）")


def import_review(path):
    wb = load_workbook(path, data_only=True)
    ws = wb[SHEET]
    headers = [cell.value for cell in ws[1]]
    col = {name: headers.index(name) for name in headers if name}
    links, new_programs, pending = [], [], 0
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row[col["校名"]]:
            continue
        decision = (row[col["確認結果"]] or "").strip()
        school, dept = row[col["校名"]], row[col["系組名（114/115）"]]
        note = row[col["備註"]] or ""
        if decision == "同一系組":
            override = str(row[col["對應的 113 代碼（選其他候選時填）"]] or "").strip()
            code = override.zfill(4) if override else split_candidate(row[col["程式建議的 113 系組"]])[0]
            if not re.fullmatch(r"\d{4}", code):
                raise SystemExit(f"{school} {dept}：選了同一系組，但找不到 113 代碼")
            links.append({"schoolName": school, "departmentName": dept, "programCode113": code, "note": note})
        elif decision.startswith("不是同一系組"):
            new_programs.append({"schoolName": school, "departmentName": dept, "note": note})
        else:
            pending += 1
    LINKS_JSON.write_text(json.dumps({
        "description": "人工確認的分發系組更名對照（由 tools/distribution_rename_review.py import 產生）。",
        "links": links,
        "confirmedNew": new_programs,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"已寫入 {LINKS_JSON}：同一系組 {len(links)}、新設 {len(new_programs)}、未確認 {pending}")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    target = Path(sys.argv[2]) if len(sys.argv) > 2 else DEFAULT_XLSX
    if command == "export":
        export(target)
    elif command == "import":
        import_review(target)
    else:
        print(__doc__)
        sys.exit(1)
