"""以 RapidOCR 解析甄選會「各校系篩選標準一覽表」圖檔，取出各系組第一階段篩選最低級分。

Windows 內建 OCR 對這份圖檔的繁體字辨識不佳（例如把「國文」讀成「文」），因此改用 RapidOCR。
欄位位置依每張圖表頭的「篩選順序」自動判斷。

用法：
  python tools/ocr_apply_sieve_rapid.py --year 113        # 圖檔：work/cac113/apply（先跑 fetch_cac_history_113.js）
  python tools/ocr_apply_sieve_rapid.py --year 114        # 自動下載 114 圖檔到 work/apply114_rapid，用來比對網站現有資料
輸出：outputs/admissions_data/apply{year}_sieve_rapid.json
需要：pip install rapidocr onnxruntime lxml opencc-python-reimplemented
"""
import argparse
import json
import re
import urllib.request
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "outputs" / "admissions_data"
BASES = {
    113: "https://www.cac.edu.tw/cacportal/apply_his_report/113/113_sieve_standard/",
    114: "https://www.cac.edu.tw/CacLink/apply114/114appLy_3Hd_SieVe_QueRy_9dS4cqa1g_Kp3z/html_sieve_114_Ja9z51F/Standard/",
    115: "https://www.cac.edu.tw/CacLink/apply115/115Apply_sievE_Result_querY_615JG8Wgh9d/html_sieve_result_115_Zx57f1dW/Standard/",
}
WORK = {113: ROOT / "work" / "cac113" / "apply", 114: ROOT / "work" / "apply114_rapid", 115: ROOT / "work" / "apply115_rapid"}

SIMPLIFIED = str.maketrans("国圆数学识读实观题会语级顺额选组", "國國數學識讀實觀題會語級順額選組")
# 成績儲存格內的 OCR 誤讀（只用在成績欄，不改系名）。只收字形明確的情況；
# 「?文」這類無法判斷是國文或英文的，留給人工確認。
CELL_FIXES = [
    (r"[:：]", ""),
    (r"社[言曾普舎舍台富曲宙省]", "社會"),
    (r"[敷歉败敗散]", "數"),
    (r"[白]然|自[额額蒸]", "自然"),
    (r"白(?=\d)", "自"),
    (r"(?<=國)美", "英"),
    (r"B學(?=A)", "數學"),
    (r"(?<![數B])[收精双期]?[单享导學学](?=[AB])", "數學"),
    (r"期(?=[AB])", "數"),
    (r"[园网固因医]", "國"),
    # 「英」常被讀成形近的美、关、黄、共、奠、吴、苋、范；「國」的誤讀字形完全不同，不會混淆。
    (r"[美关黄共奠吴苋范苵芵][文义]|英义", "英文"),
    (r"[期]學", "數學"),
    (r"數[导单享學]?(?=[AB])", "數學"),
    # 分數中的 S、I、O 是 8、1、0 的誤讀（只在 A/B 後面）。
    (r"(?<=[AB])S", "8"),
    (r"(?<=[AB])I(?=\d)", "1"),
    (r"(?<=[AB]\d)O", "0"),
    (r"(?<=[AB])T(?=[一-鿿])", "+"),
    (r"置作", "實作"),
    (r"APCS.?念[題期题]", "APCS觀念題"),
]
TOKENS = r"APCS識讀|APCS實作|國文|英文|數[AB]|社會|自然|英聽|國|英|社|自"
TOKEN_NAME = {"國": "國文", "英": "英文", "社": "社會", "自": "自然", "數A": "數A", "數B": "數B"}
# 術科項目名稱；OCR 常把「主修」的「修」讀錯，兩個字且以「主」開頭的一律視為主修。
ART_WORDS = ("主修", "副修", "素描", "創意表現", "水墨", "書畫", "彩繪", "技法", "樂理", "視唱", "聽寫", "鑑賞", "術科")
# 表頭文字（每個區塊都有一組表頭，會落在該區塊第一列的範圍內）
HEADER_WORDS = ("順序", "序", "最低級分", "超額", "超", "同級分", "同设", "名稱", "名额", "名額", "倍率", "檢定", "性別")


_OPENCC = None


def to_traditional(text):
    """OCR 系名常混入簡體字（例如「工业管理」），轉回繁體以便和 114/115 比對。"""
    global _OPENCC
    if _OPENCC is None:
        from opencc import OpenCC
        _OPENCC = OpenCC("s2t")
    return _OPENCC.convert(text.translate(SIMPLIFIED))


def is_header(text):
    text = text.translate(SIMPLIFIED)
    return any(word in text for word in HEADER_WORDS)


def normalize_text(text):
    s = re.sub(r"\s+", "", text).translate(SIMPLIFIED)
    for pattern, right in CELL_FIXES:
        s = re.sub(pattern, right, s)
    return s


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(req, timeout=60).read()


def school_images(year):
    work = WORK[year]
    work.mkdir(parents=True, exist_ok=True)
    base = BASES[year]
    page = fetch(urljoin(base, "collegeList.htm")).decode("utf-8", "replace")
    schools = []
    for href, code, name in re.findall(r'href="([^"]*report/[^"]+)"[^>]*>\s*\((\d{3})\)([^<]+)<', page, re.I):
        image_url = urljoin(base, f"report/pict/{code}.png")
        path = work / f"{code}.png"
        if not path.exists():
            path.write_bytes(fetch(image_url))
        schools.append({"school_code": code, "school_name": name.strip(), "path": path, "image_url": image_url})
    return schools


def ocr(engine, path):
    cache = path.with_suffix(".rapid.json")
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf-8"))
    res = engine(str(path))
    items = []
    for box, text, score in zip(res.boxes, res.txts, res.scores):
        xs = [p[0] for p in box]
        ys = [p[1] for p in box]
        items.append({"text": text, "x": float(min(xs)), "x2": float(max(xs)), "y": float(min(ys)), "h": float(max(ys) - min(ys)), "score": float(score)})
    cache.write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
    return items


def fill_gaps(items, image_path, engine, min_gap=140):
    """整張圖辨識偶爾會整段漏掉（例如 113 臺大圖檔上方 0–405px 完全沒有結果，前 7 個系組因此消失）。
    找出沒有任何文字的水平帶，裁下該帶放大 1.5 倍再辨識一次，結果併回去；依位置快取在 <校代碼>.gaps.json。"""
    cache_path = image_path.with_suffix(".gaps.json")
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    import cv2
    image = cv2.imread(str(image_path))
    height, width = image.shape[:2]
    ys = sorted(i["y"] for i in items) + [height]
    gaps, previous = [], 0.0
    for y in ys:
        if y - previous > min_gap:
            gaps.append((max(0, int(previous) - 20), min(height, int(y) + 20)))
        previous = max(previous, y)
    added = []
    for y1, y2 in gaps:
        key = f"{y1},{y2}"
        if key not in cache:
            if engine is None:
                continue
            crop = cv2.resize(image[y1:y2, 0:width], None, fx=1.5, fy=1.5, interpolation=cv2.INTER_CUBIC)
            res = engine(crop)
            found = []
            if res.boxes is not None:
                for box, text, score in zip(res.boxes, res.txts, res.scores):
                    xs = [float(p[0]) / 1.5 for p in box]
                    ys2 = [float(p[1]) / 1.5 + y1 for p in box]
                    found.append({"text": text, "x": min(xs), "x2": max(xs), "y": min(ys2), "h": max(ys2) - min(ys2), "score": float(score), "gap": True})
            cache[key] = found
        # 只補進原本沒有文字的範圍，避免和重疊邊緣的結果重複。
        added.extend(i for i in cache[key] if all(abs(i["y"] - o["y"]) > 6 or abs(i["x"] - o["x"]) > 12 for o in items))
    cache_path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    return items + added


SUBJECT_HEADERS = [("國文", "國文"), ("英文", "英文"), ("社", "社會"), ("自然", "自然"), ("組合", "學測科目組合"), ("數", "數學")]


def table_layouts(items):
    """每個表格區塊的表頭位置：招生名額欄的範圍，以及「篩選倍率」各科欄位的中心（依表頭文字定位，不寫死像素）。
    倍率欄位於檢定標準的「英聽」之後、「篩選順序」之前。"""
    layouts = []
    for head in (i for i in items if re.search(r"名[額额]", i["text"])):
        region = [i for i in items if abs(i["y"] - head["y"]) <= 40]
        listening = [i for i in region if "聽" in i["text"] or "听" in i["text"]]
        order = [i for i in region if "順序" in i["text"].translate(SIMPLIFIED) or "顺序" in i["text"]]
        # 「英聽」表頭偶爾讀不到；欄位改由格線切分（CellReader），這裡只需要大概的左右範圍。
        left = (max(i["x2"] for i in listening) - 4) if listening else head["x2"]
        right = min((i["x"] for i in order if i["x"] > left), default=left + 320)
        cols = []
        for item in region:
            text = item["text"].translate(SIMPLIFIED)
            center = (item["x"] + item["x2"]) / 2
            if not left <= center < right:
                continue
            label = next((name for key, name in SUBJECT_HEADERS if key in text), None)
            if label == "數學":
                letter = next((i["text"].strip() for i in region if i["text"].strip() in ("A", "B") and item["x"] - 6 <= (i["x"] + i["x2"]) / 2 <= item["x2"] + 6), "")
                if not letter:
                    continue
                label = f"數{letter}"
            if label and all(label != c[0] for c in cols):
                cols.append((label, center))
        # 音樂、美術、體育等術科表格：倍率欄上下兩層（學測／術科），格位和標準表不同，只取名額、不取倍率。
        header_text = "".join(i["text"] for i in region).translate(SIMPLIFIED)
        special = bool(re.search(r"主修|素描|彩繪|術科|體育|百分|等級|創意表現|水墨|鑑賞", header_text))
        layouts.append({"y": head["y"], "quota": (head["x"] - 15, head["x2"] + 15), "left": left, "right": right, "cols": cols, "special": special})
    return sorted(layouts, key=lambda l: l["y"])


STANDARD_CELLS = ["招生名額"] + [f"檢定{s}" for s in ("國文", "英文", "數A", "數B", "社會", "自然", "英聽")] + \
    [f"倍率{s}" for s in ("國文", "英文", "數A", "數B", "社會", "自然", "學測科目組合")]


class CellReader:
    """依表格格線切出「招生名額」與「篩選倍率」的每一格，單格放大後只做文字辨識（不做文字偵測）。
    整張圖或整列放大辨識常漏掉單獨的小數字（例如倍率「3」），單格辨識不會。結果快取在 <校代碼>.cells.json。"""

    _rec_engine = None

    def __init__(self, image_path, engine):
        self.image_path = image_path
        # 只做文字辨識（use_det=False）的設定會留在 RapidOCR 物件上，影響之後的整張圖辨識，所以單格辨識另開一個引擎。
        if engine is not None and CellReader._rec_engine is None:
            from rapidocr import RapidOCR
            CellReader._rec_engine = RapidOCR()
        self.engine = CellReader._rec_engine if engine is not None else None
        self.cache_path = image_path.with_suffix(".cells.json")
        self.cache = json.loads(self.cache_path.read_text(encoding="utf-8")) if self.cache_path.exists() else {}
        self.image = None
        self.gray = None

    def _load(self):
        if self.image is None:
            import cv2
            self.image = cv2.imread(str(self.image_path))
            self.gray = cv2.cvtColor(self.image, cv2.COLOR_BGR2GRAY)

    def grid(self, yc, x_from, x_to):
        """該列的直線（格線）x 位置與上下橫線。"""
        self._load()
        yc, x_from, x_to = int(yc), max(0, int(x_from)), min(self.gray.shape[1], int(x_to))
        # 格線貫穿整列高度；文字筆畫（例如「前標」的直筆）只有字高，所以取上下 ±10px、要求 90% 以上是深色。
        band = self.gray[max(0, yc - 10): yc + 10, x_from:x_to]
        dark = (band < 140).mean(axis=0)
        groups = []
        for i, value in enumerate(dark):
            if value > 0.9:
                if groups and i - groups[-1][-1] <= 2:
                    groups[-1].append(i)
                else:
                    groups.append([i])
        xs = [x_from + round(sum(g) / len(g)) for g in groups]
        column = self.gray[max(0, yc - 22): yc + 22, x_from:x_to]
        rows = (column < 140).mean(axis=1)
        hs = [max(0, yc - 22) + i for i, v in enumerate(rows) if v > 0.6]
        top = max([h for h in hs if h < yc - 3], default=yc - 10) + 2
        bottom = min([h for h in hs if h > yc + 3], default=yc + 10) - 1
        return xs, top, bottom

    def read(self, x1, top, x2, bottom):
        key = f"{x1},{top},{x2},{bottom}"
        if key not in self.cache:
            if self.engine is None:
                return None
            import cv2
            self._load()
            crop = self.image[top:bottom, x1 + 2: x2 - 1]
            if crop.size == 0:
                self.cache[key] = ""
            else:
                crop = cv2.copyMakeBorder(cv2.resize(crop, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC),
                                          20, 20, 30, 30, cv2.BORDER_CONSTANT, value=(255, 255, 255))
                res = self.engine(crop, use_det=False, use_cls=False, use_rec=True)
                self.cache[key] = "".join(res.txts) if res.txts else ""
        return self.cache[key]

    def save(self):
        self.cache_path.write_text(json.dumps(self.cache, ensure_ascii=False), encoding="utf-8")


def cell_labels(cells, layout, items):
    """每一格的欄位名稱：標準表格（名額＋檢定 7 格＋倍率 7 格）直接對應；其他表格（例如多了體育百分等級）依表頭文字判斷，判斷不了就不讀。"""
    if len(cells) == len(STANDARD_CELLS):
        return STANDARD_CELLS
    header = [i for i in items if abs(i["y"] - layout["y"]) <= 40]
    labels, seen_listening = [], False
    for index, (a, b) in enumerate(cells):
        if index == 0:
            labels.append("招生名額")
            continue
        text = "".join(i["text"] for i in header if a <= (i["x"] + i["x2"]) / 2 < b).translate(SIMPLIFIED)
        label = next((name for key, name in SUBJECT_HEADERS if key in text), None)
        if label == "數學":
            label = "數A" if "A" in text else "數B" if "B" in text else None
        if "聽" in text or "听" in text:
            labels.append("檢定英聽")
            seen_listening = True
            continue
        labels.append(f"{'倍率' if seen_listening else '檢定'}{label}" if label else None)
    return labels if seen_listening else None


def read_quota_multipliers(reader, layout, items, row_y):
    """該列的招生名額與各科篩選倍率（「--」或空白的倍率不列）。讀不到時回傳 (None, {})。"""
    if not reader or not layout:
        return None, {}
    xs, top, bottom = reader.grid(row_y, layout["quota"][0] - 20, layout["right"] + 12)
    start = next((n for n, x in enumerate(xs) if x <= (layout["quota"][0] + layout["quota"][1]) / 2 < (xs[n + 1] if n + 1 < len(xs) else 1e9)), None)
    if start is None:
        return None, {}
    cells = list(zip(xs[start:], xs[start + 1:]))
    labels = cell_labels(cells, layout, items)
    if not labels:
        return None, {}
    quota_text = reader.read(cells[0][0], top, cells[0][1], bottom) or ""
    quota = quota_text if re.fullmatch(r"\d{1,3}", quota_text) else None
    multipliers = {}
    # 非標準表格（例如多了體育百分等級、主修欄）依表頭文字判斷欄位，114 驗證錯誤率高，只取名額、不取倍率。
    if labels is not STANDARD_CELLS or layout.get("special"):
        return quota, multipliers
    for (a, b), label in zip(cells, labels):
        if not label or not label.startswith("倍率"):
            continue
        text = (reader.read(a, top, b, bottom) or "").strip()
        if re.fullmatch(r"\d{1,2}(\.\d)?", text):
            multipliers[label[2:]] = text
    return quota, multipliers


def parse_cell(text):
    """'國英數B社45' → (['國文','英文','數B','社會'], '45', 'gsat')；'(英文+數學A+自然)41'、'社會10' 亦同。
    術科門檻（例如「素描72」「主修78.56」）→ (['素描'], '72', 'art')。"""
    s = normalize_text(text).replace("數學", "數").replace("程式", "APCS")
    s = s.replace("APCS觀念題", "APCS識讀").replace("APCS實作題", "APCS實作").strip("-—_|丨")
    m = re.fullmatch(r"(.+?)[)）]?([0-9]+(?:\.[0-9]+)?)", s)
    if not m:
        return None
    names = re.sub(r"[()（）+＋]", "", m.group(1))
    tokens = re.findall(TOKENS, names)
    if "".join(tokens) == names and len(tokens) == len(set(tokens)):
        return [TOKEN_NAME.get(t, t) for t in tokens], m.group(2), "gsat"
    if re.fullmatch(r"主[一-鿿]", names):
        return ["主修"], m.group(2), "art"
    # 「主修84.43」的「修」常被讀成數字或符號（「主584.43」「±憶87.11」）：取最後兩位整數＋小數為分數。
    art = re.fullmatch(r"[主±土][^\d]?(?:15|\d)?(\d{2}(?:\.\d{1,2})?)", s)
    if art and float(art.group(1)) <= 100:
        return ["主修"], art.group(1), "art"
    # 美術類「學測科目組合＋術科」特殊表格會把整排表頭黏在一起，太長的名稱不當作成績，留給人工確認。
    if len(names) <= 10 and "組合" not in names and any(word in names for word in ART_WORDS):
        return [names], m.group(2), "art"
    return None


def official_codes(year):
    """各校官方校系代碼（依代碼排序，與圖檔列序相同）。113 用文字版分發標準一覽表，114/115 用網站紀錄。"""
    if year == 113:
        path = ROOT / "tools" / "apply113_program_names.json"
        programs = json.loads(path.read_text(encoding="utf-8"))["programs"] if path.exists() else []
        codes = [p["programCode"] for p in programs]
    else:
        path = ROOT / "site" / "data" / "records" / f"{year}_personal_application.json"
        codes = [r["programCode"] for r in json.loads(path.read_text(encoding="utf-8"))] if path.exists() else []
    by_school = {}
    for code in sorted(set(codes)):
        by_school.setdefault(code[:3], []).append(code)
    return by_school


def edit_distance(a, b):
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        for j, cb in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        previous = current
    return previous[-1]


def resolve_code(text, official):
    """代碼欄的文字 → 官方代碼。完全相符，或只差一碼且唯一（例如「01502」→「001502」）。"""
    digits = re.sub(r"\D", "", text)
    if not 5 <= len(digits) <= 8:
        return None, None
    if official is None:
        return (digits, "exact") if len(digits) == 6 else (None, None)
    if digits in official:
        return digits, "exact"
    close = [code for code in official if edit_distance(digits, code) <= 1]
    return (close[0], "fuzzy") if len(close) == 1 else (None, None)


def find_rows(items, school, official, zoom):
    """找出每一列的位置與代碼。
    1. 代碼欄讀到的數字：完全相符或只差一碼的官方代碼。
    2. 「性別要求」欄（無／男／女）每列都有：該列沒有代碼時，把代碼欄放大重新辨識。
    3. 仍無代碼的列：若前後兩個已知代碼之間，官方清單缺的代碼數剛好等於這幾列，依順序對應。"""
    anchors = []
    for item in items:
        if item["x"] < 130:
            code, how = resolve_code(item["text"], official)
            if code:
                anchors.append({"y": item["y"] + item["h"] / 2, "code": code, "how": how, "item": item})
    genders = [i for i in items if 85 <= i["x"] < 150 and i["text"].strip() in ("男", "女", "無")]
    for gender in genders:
        cy = gender["y"] + gender["h"] / 2
        if any(abs(a["y"] - cy) <= 14 for a in anchors):
            continue
        row = {"y": cy, "code": None, "how": None, "item": None}
        if zoom:
            for z in zoom(0, cy - 16, 130, cy + 16):
                code, how = resolve_code(z["text"], official)
                if code:
                    row.update(code=code, how="zoom" if how == "exact" else "zoom_fuzzy")
                    break
        anchors.append(row)
    anchors.sort(key=lambda a: a["y"])
    # 圖上代碼由上到下遞增。讀到的代碼若打亂順序（例如 113 師大「002502」被讀成「002302」，出現在 002492 之後），
    # 一定是讀錯：取最長的不遞減序列，序列外的代碼清空，交給下面依官方清單順序補。
    # 只在同一個表格區塊內比較（【一般校系】【APCS組】等區塊各自從小排到大，區塊之間不連續）。
    if official:
        index = {code: n for n, code in enumerate(official)}
        section_tops = sorted(i["y"] for i in items if re.search(r"名[額额]", i["text"]))
        section_of = lambda y: sum(1 for top in section_tops if top < y)
        sections = {}
        for n, anchor in enumerate(anchors):
            if anchor["code"] in index:
                sections.setdefault(section_of(anchor["y"]), []).append(n)
        for known in sections.values():
            best = {}
            for n in known:
                prev = [best[m] for m in best if m < n and index[anchors[m]["code"]] <= index[anchors[n]["code"]]]
                best[n] = max(prev, key=len, default=[]) + [n]
            keep = set(max(best.values(), key=len, default=[]))
            for n in known:
                # 只清掉「同一張圖上另有一列也讀到同一代碼」的（讀錯的代碼一定撞到別列的真代碼，可能在別的區塊）；
                # 獨一無二的代碼保留，避免區塊表頭沒讀到時誤刪（例如【APCS組】區塊）。
                duplicated = any(m != n and anchors[m]["code"] == anchors[n]["code"] and abs(anchors[m]["y"] - anchors[n]["y"]) > 60 for m in range(len(anchors)))
                if n not in keep and duplicated:
                    anchors[n].update(code=None, how=None, item=None)
    # 同一代碼出現在多列（音樂系各主修）是正常的；但代碼若被兩個不同位置搶到，保留原位置的。
    if official:
        used = {a["code"] for a in anchors if a["code"]}
        n = 0
        while n < len(anchors):
            if anchors[n]["code"]:
                n += 1
                continue
            run_end = n
            while run_end < len(anchors) and not anchors[run_end]["code"]:
                run_end += 1
            before = anchors[n - 1]["code"] if n else None
            after = anchors[run_end]["code"] if run_end < len(anchors) else None
            lo = index[before] + 1 if before in index else 0
            hi = index[after] if after in index else len(official)
            gap = [code for code in official[lo:hi] if code not in used]
            if len(gap) == run_end - n:
                for anchor, code in zip(anchors[n:run_end], gap):
                    anchor.update(code=code, how="order")
                    used.add(code)
            n = run_end
    return [a for a in anchors if a["code"]]


def parse_school(items, school, official=None, zoom=None, cells=None):
    found = find_rows(items, school, official, zoom)
    codes = [dict(a["item"] or {"text": a["code"], "x": 0, "y": a["y"] - 10, "h": 20}, text=a["code"], how=a["how"]) for a in found]
    headers = [i for i in items if "順序" in i["text"]]
    result_x = (min(i["x"] for i in headers) - 40) if headers else 1200
    centers = [a["y"] for a in found]
    code_items = {id(a["item"]) for a in found if a["item"]}
    layouts = table_layouts(items)
    rows = []
    for idx, code in enumerate(codes):
        top = (centers[idx - 1] + centers[idx]) / 2 if idx else centers[idx] - 30
        bottom = (centers[idx] + centers[idx + 1]) / 2 if idx + 1 < len(codes) else centers[idx] + 30
        whole_band = [i for i in items if top <= i["y"] + i["h"] / 2 < bottom and id(i) not in code_items]
        band = [i for i in whole_band if not is_header(i["text"])]
        gender = next((i["text"] for i in band if 90 <= i["x"] < 145 and i["text"] in ("男", "女", "無")), "")
        # 系名可能和表頭字黏在同一段（例如「校系名稱資訊管理學系」），只刪表頭字、不整段丟掉。
        name_items = sorted([i for i in whole_band if 140 <= i["x"] < 540], key=lambda i: (round(i["y"] / 10), i["x"]))
        name = "".join(i["text"] for i in name_items)
        name = re.sub(r"校[系杀]名[稱称]|招生名[額额]|名[稱称]", "", name)
        name = to_traditional(name)
        # 「*」是超額篩選同級分標記；單獨的數字是篩選倍率欄，都不是最低級分。
        zone = [i for i in band if i["x"] >= result_x]
        results, unparsed, boxes = read_cells(zone)
        layout = next((l for l in reversed(layouts) if l["y"] < centers[idx]), None)
        quota, multipliers = read_quota_multipliers(cells, layout, items, centers[idx])
        rows.append({
            # 招生名額與各科篩選倍率（依表頭欄位定位）；預計甄試人數＝名額×最低倍率，由匯出程式計算。
            "quota": quota,
            "multipliers": multipliers,
            "program_code": code["text"],
            # 代碼來源：exact 直接讀到；fuzzy 只差一碼；zoom 放大重讀；order 依官方清單順序推定。
            "code_source": code["how"],
            "school_code": school["school_code"],
            "school_name": school["school_name"],
            "department_name_ocr": name,
            "gender": gender,
            "sieve_items": results,
            "unparsed_cells": unparsed,
            "unparsed_boxes": boxes,
            # 官方圖上篩選結果欄是「--」：該系組未進行倍率篩選（例如報名人數未超過甄試名額）。
            "official_blank": any(re.fullmatch(r"[-—─_－]{1,4}", i["text"].strip()) for i in zone),
            "result_box": [result_x, top, bottom],
            "min_confidence": min([r["confidence"] for r in results], default=None),
            "source_image_url": school["image_url"],
        })
    return rows


def read_cells(zone):
    """把篩選結果欄的 OCR 片段組成儲存格並解析，回傳 (成績, 無法解析的文字, 無法解析的位置)。"""
    # 「*」是超額篩選同級分標記；單獨的數字是篩選倍率欄，都不是最低級分。
    cells = sorted([dict(i, y2=i["y"] + i["h"]) for i in zone if not re.fullmatch(r"[*＊]|[0-9]+(\.[0-9]+)?", i["text"].strip())],
                   key=lambda i: (i["x"], i["y"]))
    # 同一格內上下兩行（例如「(APCS觀念題」「+APCS實作題)7」）：水平範圍重疊者依上下順序接起來。
    stacks = []
    for item in cells:
        stack = next((s for s in stacks if min(s["x2"], item["x2"]) - max(s["x"], item["x"]) > 0.5 * min(s["x2"] - s["x"], item["x2"] - item["x"])), None)
        if stack:
            stack["parts"].append(item)
            stack["x"], stack["x2"] = min(stack["x"], item["x"]), max(stack["x2"], item["x2"])
        else:
            stacks.append({"x": item["x"], "x2": item["x2"], "parts": [item]})
    cells = []
    for stack in sorted(stacks, key=lambda s: s["x"]):
        parts = sorted(stack["parts"], key=lambda i: i["y"])
        # 上一段已以數字結尾，代表是兩個獨立的成績，不合併。
        if any(re.search(r"\d$", p["text"]) for p in parts[:-1]):
            cells.extend(parts)
            continue
        cells.append({"text": "".join(p["text"] for p in parts), "x": stack["x"], "x2": stack["x2"],
                      "y": min(p["y"] for p in parts), "y2": max(p["y2"] for p in parts), "score": min(p["score"] for p in parts)})
    merged = []
    for item in cells:
        # 「(英文+數學」「A+自然)41」這類被拆開的儲存格：前一段沒有以數字結尾就接起來。
        if merged and not re.search(r"\d$", merged[-1]["text"]) and item["x"] - merged[-1]["x2"] < 60:
            last = merged[-1]
            merged[-1] = {**last, "text": last["text"] + item["text"], "x2": item["x2"], "y": min(last["y"], item["y"]),
                          "y2": max(last["y2"], item["y2"]), "score": min(last["score"], item["score"])}
        else:
            merged.append(dict(item))
    results, unparsed, boxes = [], [], []
    for cell in merged:
        parsed = parse_cell(cell["text"])
        # 一格 OCR 文字內有兩個成績（例如「(英文+數學B)21（國文+社會)26」）時，拆開分別解析。
        pieces = re.findall(r".+?\d+(?:\.\d+)?(?=[^\d.]|$)", normalize_text(cell["text"])) if not parsed else []
        if not parsed and len(pieces) > 1 and all(parse_cell(p) for p in pieces):
            for piece in pieces:
                sub = parse_cell(piece)
                results.append({"subjects": sub[0], "score": sub[1], "kind": sub[2], "confidence": round(cell["score"], 3), "raw": piece, "x": cell["x"]})
            continue
        if parsed:
            results.append({"subjects": parsed[0], "score": parsed[1], "kind": parsed[2], "confidence": round(cell["score"], 3), "raw": cell["text"], "x": cell["x"]})
        elif re.search(r"\d", cell["text"]) or len(cell["text"].strip("-—_|丨 ")) > 2:
            # 沒有數字的一兩個字（例如「水」）是格線或雜訊，略過。
            unparsed.append(cell["text"])
            boxes.append([cell["x"], cell["y"], cell["x2"], cell["y2"]])
    return results, unparsed, boxes


class Zoomer:
    """從原圖裁下一塊、放大三倍再辨識；結果依位置快取在 <校代碼>.zoom.json。"""

    def __init__(self, image_path, engine):
        self.image_path = image_path
        self.engine = engine
        self.cache_path = image_path.with_suffix(".zoom.json")
        self.cache = json.loads(self.cache_path.read_text(encoding="utf-8")) if self.cache_path.exists() else {}
        self.image = None

    def __call__(self, x1, y1, x2, y2):
        key = ",".join(str(round(v)) for v in (x1, y1, x2, y2))
        if key in self.cache:
            return self.cache[key]
        if self.engine is None:
            return []
        import cv2
        if self.image is None:
            self.image = cv2.imread(str(self.image_path))
        height, width = self.image.shape[:2]
        x1, y1 = max(0, int(x1) - 6), max(0, int(y1) - 6)
        x2, y2 = min(width, int(x2) + 6), min(height, int(y2) + 6)
        crop = cv2.resize(self.image[y1:y2, x1:x2], None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)
        res = self.engine(crop)
        items = []
        if res.boxes is not None:
            for box, text, score in zip(res.boxes, res.txts, res.scores):
                xs = [float(p[0]) / 3 + x1 for p in box]
                ys = [float(p[1]) / 3 + y1 for p in box]
                items.append({"text": text, "x": min(xs), "x2": max(xs), "y": min(ys), "h": max(ys) - min(ys), "score": float(score)})
        self.cache[key] = items
        return items

    def save(self):
        self.cache_path.write_text(json.dumps(self.cache, ensure_ascii=False), encoding="utf-8")


def recheck(rows, zoom):
    """第二輪：把讀不出來的格子、以及沒有讀到任何成績（且不是官方「--」）的整列，從原圖裁下放大三倍再辨識一次。
    只接受信心值 ≥ 0.8 且能完整解析的結果，並標記 recheck。"""
    for row in rows:
        targets = []
        if not row["sieve_items"] and not row["official_blank"]:
            result_x, top, bottom = row["result_box"]
            targets.append(("row", [result_x, top, 2008, bottom]))
        else:
            targets.extend(("cell", box) for box in row["unparsed_boxes"])
        still_unparsed = []
        for kind, box in targets:
            items = zoom(*box)
            items = [i for i in items if not is_header(i["text"])]
            found, unparsed, _ = read_cells(items)
            found = [f for f in found if f["confidence"] >= 0.8]
            if found and not unparsed:
                for f in found:
                    f["recheck"] = True
                row["sieve_items"].extend(found)
                if kind == "row":
                    row["unparsed_cells"], row["unparsed_boxes"] = [], []
            elif kind == "cell":
                still_unparsed.append(row["unparsed_cells"][row["unparsed_boxes"].index(box)])
            if kind == "row" and any(re.fullmatch(r"[-—─_－]{1,4}", i["text"].strip()) for i in items):
                row["official_blank"] = True
        if targets and any(k == "cell" for k, _ in targets):
            row["unparsed_cells"] = still_unparsed
        row["sieve_items"].sort(key=lambda r: r["x"])
        if row["sieve_items"]:
            row["min_confidence"] = min(r["confidence"] for r in row["sieve_items"])
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--year", type=int, choices=sorted(BASES), required=True)
    args = parser.parse_args()
    from rapidocr import RapidOCR
    engine = RapidOCR()
    rows = []
    schools = school_images(args.year)
    official = official_codes(args.year)
    for n, school in enumerate(schools, start=1):
        zoom = Zoomer(school["path"], engine)
        items = fill_gaps(ocr(engine, school["path"]), school["path"], engine)
        cells = CellReader(school["path"], engine)
        school_rows = parse_school(items, school, official.get(school["school_code"]), zoom, cells)
        cells.save()
        recheck(school_rows, zoom)
        zoom.save()
        rows.extend(school_rows)
        print(f"{n}/{len(schools)} {school['school_code']} {len(school_rows)} rows", flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"apply{args.year}_sieve_rapid.json"
    out.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({
        "year": args.year, "schools": len(schools), "rows": len(rows),
        "unparsed_rows": sum(1 for r in rows if r["unparsed_cells"]),
        "official_blank": sum(1 for r in rows if not r["sieve_items"] and r["official_blank"]),
        "empty_not_blank": sum(1 for r in rows if not r["sieve_items"] and not r["official_blank"]),
        "recheck_items": sum(1 for r in rows for i in r["sieve_items"] if i.get("recheck")),
        "code_source": {how: sum(1 for r in rows if r["code_source"] == how) for how in ("exact", "fuzzy", "zoom", "zoom_fuzzy", "order")},
        "official_programs_not_found": sum(len(set(codes) - {r["program_code"] for r in rows}) for codes in official.values()),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
