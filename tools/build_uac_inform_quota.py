"""解析大學分發委員會「登記相關資訊：系組代碼及核定名額」PDF（{year}inform.pdf），取得各系組名額。

113 學年度分發資料只有「最低錄取標準及錄取人數」，沒有名額；這份 PDF 補上名額，供近三年趨勢使用。
用法：py tools/build_uac_inform_quota.py --year 113 --pdf <113inform.pdf>
      （不給 --pdf 時從 https://www.uac.edu.tw/{year}data/{year}inform.pdf 下載）
輸出：site/data/distribution_quota_{year}.json
"""
import argparse
import json
import re
import tempfile
import urllib.request
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parent.parent


def clean(value):
    return re.sub(r"\s+", " ", str(value or "").replace("\n", "")).strip()


def parse(pdf_path, year, source_url):
    programs = {}
    with pdfplumber.open(pdf_path) as pdf:
        for page_index, page in enumerate(pdf.pages, start=1):
            for table in page.extract_tables():
                if not table or len(table) < 2:
                    continue
                header = [clean(c) for c in table[0]]
                if "校名" not in header or not any("系組" in h and "代碼" in h for h in header):
                    continue
                for row in table[1:]:
                    cells = [clean(c) for c in row]
                    if len(cells) < 6:
                        continue
                    school_name, dept_name, code, quota, indigenous, other_extra = cells[:6]
                    if not re.fullmatch(r"\d{4}", code) or not re.fullmatch(r"\d+", quota):
                        continue
                    programs[code] = {
                        "schoolName": school_name,
                        "departmentName": dept_name.replace(" ", ""),
                        "quota": quota,
                        "indigenousExtraQuota": indigenous,
                        "otherExtraQuota": other_extra,
                        "page": page_index,
                    }
    return {"year": year, "source": source_url, "programs": programs}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--pdf")
    args = parser.parse_args()
    source_url = f"https://www.uac.edu.tw/{args.year}data/{args.year}inform.pdf"
    pdf_path = args.pdf
    if not pdf_path:
        pdf_path = Path(tempfile.gettempdir()) / f"uac_{args.year}_inform.pdf"
        request = urllib.request.Request(source_url, headers={"User-Agent": "Mozilla/5.0"})
        pdf_path.write_bytes(urllib.request.urlopen(request, timeout=60).read())
    data = parse(pdf_path, args.year, source_url)
    out = ROOT / "site" / "data" / f"distribution_quota_{args.year}.json"
    out.write_text(json.dumps(data, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{args.year} 學年度：{len(data['programs'])} 系組名額 → {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
