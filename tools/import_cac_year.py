"""匯入單一年度的大學個人申請、繁星推薦校系分則（甄選會簡章資料）。

prepare_site_data.py 會從 outputs/ 的原始檔重建全部年度，但原始檔不進 Git，
換電腦後通常只剩新抓的年度。這支只重建指定年度，其他年度的 site/data/records 原樣保留。

步驟（在專案根目錄執行）：
  python tools/scrape_admissions_data.py 116      抓校系索引
  python tools/scrape_cac_detail_pages.py          抓各校系分則頁
  node tools/records_store.js merge
  python tools/import_cac_year.py 116              本程式
  node tools/records_store.js split
  node tools/build_site_data.js

簡章公告當下還沒有該年度的篩選與錄取結果，只匯入規則；落點分析仍用有結果的年度。
"""
import json
import sys
from pathlib import Path

from prepare_site_data import (ROOT, load_cac_details, normalize_record)
from apply_sieve_score_guard import sanitize_record

SITE_RECORDS = Path("site/data/admissions_records.json")
CHANNELS = {
    "personal_application": "apply",
    "star_recommendation": "star",
}


def build(year):
    details = load_cac_details()
    records = []
    for channel_key, short in CHANNELS.items():
        path = ROOT / f"admissions_{year}_{channel_key}_index.json"
        rows = json.load(path.open(encoding="utf-8"))
        missing = []
        for row in rows:
            key = (year, channel_key, str(row.get("program_code")))
            detail = details.get(key)
            if not detail:
                missing.append(row.get("program_code"))
            record = normalize_record(f"{year}_{short}", row, detail)
            sanitize_record(record)
            records.append(record)
        if missing:
            raise ValueError(f"{year} {channel_key} 有 {len(missing)} 個校系缺分則頁：{missing[:10]}")
        print(f"{year} {channel_key}：{len(rows)} 個校系")
    ids = [record["id"] for record in records]
    if len(ids) != len(set(ids)):
        raise ValueError("校系 id 重複")
    return records


def main(years):
    existing = json.loads(SITE_RECORDS.read_text(encoding="utf-8"))
    replace = lambda record: record.get("year") in years and record.get("channelKey") in CHANNELS and not record.get("militaryAdmission")
    kept = [record for record in existing if not replace(record)]
    added = [record for year in years for record in build(year)]
    SITE_RECORDS.write_text(json.dumps(kept + added, ensure_ascii=False), encoding="utf-8")
    print(f"新增 {len(added)} 筆；其他 {len(kept)} 筆維持不變。")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    main([int(arg) for arg in sys.argv[1:]] or [116])
