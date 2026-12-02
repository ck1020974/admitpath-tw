"""113 繁星推薦、個人申請人工確認表（比照 distribution_rename_review.py）。

工作表：
  繁星更名、個人申請更名：114/115 有、113 找不到同名系組，程式判斷為「疑似更名」或「查無相近系組」者，
                         附程式建議的 113 舊系組，請選「同一系組／不是同一系組（新設）／不確定」。
  個人申請缺漏成績：官方 113 校系清單有、但篩選結果圖檔 OCR 沒讀到的系組，附官方圖檔連結，請看圖填寫。

用法：
  python tools/cac_113_review.py export [輸出 xlsx，預設 docs/audits/113-cac-review.xlsx]
  python tools/cac_113_review.py import [填好的 xlsx]
  node tools/export_cac_113_results.js && node tools/build_cac_trends.js
import 會寫出 tools/star_program_links.json、tools/apply_program_links.json、tools/apply113_manual_rows.json。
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
TOOLS = ROOT / "tools"
DEFAULT_XLSX = ROOT / "docs" / "audits" / "113-cac-review.xlsx"
CHOICES = ["同一系組", "不是同一系組（新設）", "不確定"]
FONT = "Arial"
INPUT_FILL = PatternFill("solid", start_color="FFFF00")
HEADER_FILL = PatternFill("solid", start_color="D9E1F2")
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

CHANNELS = {
    "star": {"sheet": "繁星更名", "label": "繁星推薦"},
    "apply": {"sheet": "個人申請更名", "label": "個人申請"},
}
RENAME_COLUMNS = [
    ("編號", 6), ("類型", 14), ("校名", 16), ("系組名（114/115）", 34), ("首次出現", 9), ("最新代碼", 10),
    ("最新條件", 40), ("程式建議的 113 系組", 34), ("建議系組 113 條件", 40), ("其他候選 113 系組", 40),
    ("確認結果", 20), ("對應的 113 代碼（選其他候選時填）", 18), ("備註", 24),
]
GAP_SHEET = "個人申請缺漏成績"
GAP_COLUMNS = [
    ("編號", 6), ("代碼", 10), ("校名", 16), ("系組名（官方）", 36), ("官方圖檔（找此代碼那一列）", 60),
    ("114 同代碼篩選結果（參考）", 34), ("篩選最低級分", 34), ("官方未篩選（--）", 14), ("備註", 24),
]
INPUT_COLUMNS = {"確認結果", "對應的 113 代碼（選其他候選時填）", "備註", "篩選最低級分", "官方未篩選（--）"}


def summarize(channel, entry):
    """把一年的條件寫成一行，方便比較。"""
    if not entry:
        return ""
    if channel == "star":
        tests = "、".join(f"{t['subject']}{t.get('standard') or ''}" for t in entry.get("testRequirements", []) if t.get("standard"))
        academic = entry.get("academicFirstRound") or ""
        return f"檢定 {tests or '無'}｜在校學業第一輪 {academic or '—'}"
    return entry.get("sieveResultStandard") or "（無篩選結果）"


def split_candidate(text):
    match = re.match(r"^(\d{5,6})\s+(.*)$", text or "")
    return (match.group(1), match.group(2)) if match else ("", text or "")


def style_sheet(ws, columns, rows_count):
    headers = [name for name, _ in columns]
    for col, (name, width) in enumerate(columns, start=1):
        letter = ws.cell(row=1, column=col).column_letter
        ws.column_dimensions[letter].width = width
        head = ws.cell(row=1, column=col)
        head.font = Font(name=FONT, bold=True)
        head.fill = INPUT_FILL if name in INPUT_COLUMNS else HEADER_FILL
        head.alignment = Alignment(wrap_text=True, vertical="center")
        head.border = BORDER
        for r in range(2, rows_count + 2):
            cell = ws.cell(row=r, column=col)
            cell.font = Font(name=FONT, color="0563C1", underline="single") if cell.hyperlink else Font(name=FONT)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = BORDER
            if name in INPUT_COLUMNS:
                cell.fill = INPUT_FILL
            if "代碼" in name:
                cell.number_format = "@"
    ws.freeze_panes = "E2"
    ws.auto_filter.ref = f"A1:{ws.cell(row=1, column=len(columns)).column_letter}{rows_count + 1}"
    return headers


def add_choice(ws, headers, column, choices, rows_count):
    letter = ws.cell(row=1, column=headers.index(column) + 1).column_letter
    validation = DataValidation(type="list", formula1='"' + ",".join(choices) + '"', allow_blank=True)
    validation.error = "請從下拉選單選擇"
    ws.add_data_validation(validation)
    validation.add(f"{letter}2:{letter}{rows_count + 1}")


def export(path):
    wb = Workbook()
    wb.remove(wb.active)
    counts = {}
    for channel, meta in CHANNELS.items():
        trends = json.loads((DATA / f"{channel}_trends_113_115.json").read_text(encoding="utf-8"))
        by113 = {}
        for program in trends["programs"]:
            if "113" in program["years"]:
                by113[(program["schoolName"], program["years"]["113"]["programCode"])] = program["years"]["113"]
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
            rows.append([
                "疑似更名" if miss["reason"] == "renamed" else "查無相近系組",
                program["schoolName"], program["departmentName"],
                int("114" if "114" in program["years"] else "115"), latest["programCode"],
                summarize(channel, latest), f"{code} {name}".strip(),
                summarize(channel, by113.get((program["schoolName"], code))) if code else "",
                "\n".join(candidates[1:]),
            ])
        rows.sort(key=lambda r: (r[0] != "疑似更名", r[1], r[2]))
        ws = wb.create_sheet(meta["sheet"])
        ws.append([name for name, _ in RENAME_COLUMNS])
        for index, row in enumerate(rows, start=1):
            ws.append([index, *row, None, None, None])
        headers = style_sheet(ws, RENAME_COLUMNS, len(rows))
        add_choice(ws, headers, "確認結果", CHOICES, len(rows))
        counts[meta["sheet"]] = len(rows)

    # 個人申請缺漏成績
    official = json.loads((TOOLS / "apply113_program_names.json").read_text(encoding="utf-8"))["programs"]
    ocr_codes = {row["programCode"] for row in json.loads((DATA / "apply_sieve_results_113.json").read_text(encoding="utf-8"))["rows"]}
    trends = json.loads((DATA / "apply_trends_113_115.json").read_text(encoding="utf-8"))
    linked = {p["years"]["113"]["programCode"] for p in trends["programs"] if "113" in p["years"]}
    recs114 = {r["programCode"]: r for r in json.loads((DATA / "records" / "114_personal_application.json").read_text(encoding="utf-8"))}
    gaps = [p for p in official if p["programCode"] not in linked]
    ws = wb.create_sheet(GAP_SHEET)
    ws.append([name for name, _ in GAP_COLUMNS])
    base = "https://www.cac.edu.tw/cacportal/apply_his_report/113/113_sieve_standard/report/pict/"
    for index, program in enumerate(gaps, start=1):
        hint = recs114.get(program["programCode"])
        hint_text = ""
        if hint:
            hint_text = f"{hint['departmentName']}：{(hint.get('applySieveResult') or {}).get('sieveResultStandard') or '（無）'}"
        url = f"{base}{program['schoolCode']}.png"
        ws.append([index, program["programCode"], program["schoolName"], program["departmentName"], url, hint_text, None, None, None])
        ws.cell(row=index + 1, column=5).hyperlink = url
    headers = style_sheet(ws, GAP_COLUMNS, len(gaps))
    add_choice(ws, headers, "官方未篩選（--）", ["是"], len(gaps))
    counts[GAP_SHEET] = len(gaps)

    guide = wb.create_sheet("說明")
    lines = [
        ["113 繁星推薦、個人申請人工確認表"],
        [],
        ["只需填黃色欄位；不確定的可留白或選「不確定」，之後再補。"],
        [],
        ["繁星更名、個人申請更名"],
        ["確認結果", "同一系組／不是同一系組（新設）／不確定。"],
        ["對應的 113 代碼", "只有在「同一系組」、但正確的舊系組不是「程式建議的 113 系組」時才填，填其他候選前面的代碼。"],
        ["判斷提示", "條件（繁星：學測檢定與在校學業百分比；個人申請：篩選科目）相近，通常是同一系組改名。代碼每年可能不同。"],
        [],
        ["個人申請缺漏成績"],
        ["篩選最低級分", "依圖檔上該代碼那一列，按篩選順序填寫，以頓號分隔；合計科目用 + 連接。"],
        ["官方未篩選（--）", "圖上篩選結果欄是「--」時選「是」，篩選最低級分留白。"],
        [],
        ["填寫範例（僅示範，不在清單內）"],
        ["工作表", "欄位", "填法"],
        ["個人申請缺漏成績", "篩選最低級分", "國文13、英文12、國文+英文+數A38"],
        ["個人申請缺漏成績", "官方未篩選（--）", "是"],
        ["繁星更名", "確認結果", "同一系組"],
        [],
        ["填完後", "存檔並告訴 Claude，或執行：python tools/cac_113_review.py import <檔案>"],
        ["資料來源", "甄選會官方歷年資料（113 篩選結果圖檔、繁星錄取標準）、114/115 甄選會資料；候選系組由名稱比對產生，非官方對照。"],
    ]
    for line in lines:
        guide.append(line)
    guide.column_dimensions["A"].width = 22
    guide.column_dimensions["B"].width = 34
    guide.column_dimensions["C"].width = 70
    for row in guide.iter_rows():
        for cell in row:
            cell.font = Font(name=FONT, bold=cell.row in (1, 5, 10, 14, 15))
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    guide["A1"].font = Font(name=FONT, bold=True, size=14)

    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
    print(f"已產生 {path}：" + "、".join(f"{k} {v} 筆" for k, v in counts.items()))


SUBJECT = r"國文|英文|數A|數B|社會|自然|英聽|APCS識讀|APCS實作"


def parse_standard(text):
    """'國文13、英文12、國文+英文+數A38' → [{'subjects': [...], 'score': '13'}, ...]"""
    items = []
    for part in re.split(r"[、,，;；\s]+", str(text or "").strip()):
        if not part:
            continue
        part = part.replace("數學A", "數A").replace("數學B", "數B").replace("＋", "+")
        match = re.fullmatch(rf"[(（]?((?:{SUBJECT})(?:\+(?:{SUBJECT}))*)[)）]?(\d+(?:\.\d+)?)", part)
        if not match:
            raise ValueError(f"看不懂「{part}」，請寫成「國文13」或「國文+英文25」")
        items.append({"subjects": match.group(1).split("+"), "score": match.group(2)})
    return items


def import_review(path):
    wb = load_workbook(path, data_only=True)
    summary = {}
    for channel, meta in CHANNELS.items():
        ws = wb[meta["sheet"]]
        headers = [cell.value for cell in ws[1]]
        col = {name: headers.index(name) for name in headers if name}
        links, new_programs, pending = [], [], 0
        for row in ws.iter_rows(min_row=2, values_only=True):
            if not row[col["校名"]]:
                continue
            decision = (row[col["確認結果"]] or "").strip()
            school, dept, note = row[col["校名"]], row[col["系組名（114/115）"]], row[col["備註"]] or ""
            if decision == "同一系組":
                override = str(row[col["對應的 113 代碼（選其他候選時填）"]] or "").strip()
                width = 5 if channel == "star" else 6
                code = override.zfill(width) if override else split_candidate(row[col["程式建議的 113 系組"]])[0]
                if not re.fullmatch(rf"\d{{{width}}}", code or ""):
                    raise SystemExit(f"{meta['sheet']}：{school} {dept} 選了同一系組，但找不到 113 代碼")
                links.append({"schoolName": school, "departmentName": dept, "programCode113": code, "note": note})
            elif decision.startswith("不是同一系組"):
                new_programs.append({"schoolName": school, "departmentName": dept, "note": note})
            else:
                pending += 1
        (TOOLS / f"{channel}_program_links.json").write_text(json.dumps({
            "description": f"人工確認的{meta['label']}系組更名對照（由 tools/cac_113_review.py import 產生）。",
            "links": links, "confirmedNew": new_programs,
        }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        summary[meta["sheet"]] = f"同一系組 {len(links)}、新設 {len(new_programs)}、未確認 {pending}"

    ws = wb[GAP_SHEET]
    headers = [cell.value for cell in ws[1]]
    col = {name: headers.index(name) for name in headers if name}
    manual_rows, pending = [], 0
    for row in ws.iter_rows(min_row=2, values_only=True):
        code = str(row[col["代碼"]] or "").strip()
        if not code:
            continue
        blank = (row[col["官方未篩選（--）"]] or "").strip() == "是"
        standard = row[col["篩選最低級分"]]
        if not blank and not standard:
            pending += 1
            continue
        try:
            items = [] if blank else parse_standard(standard)
        except ValueError as error:
            raise SystemExit(f"{GAP_SHEET} {code}：{error}")
        manual_rows.append({"programCode": code.zfill(6), "schoolName": row[col["校名"]], "departmentName": row[col["系組名（官方）"]],
                            "officialBlank": blank, "sieveItems": items, "note": row[col["備註"]] or ""})
    (TOOLS / "apply113_manual_rows.json").write_text(json.dumps(manual_rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary[GAP_SHEET] = f"已填 {len(manual_rows)}、未填 {pending}"
    print("；".join(f"{k}：{v}" for k, v in summary.items()))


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
