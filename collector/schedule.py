"""향후 국회 일정을 캘린더용으로 모은다 (매일 GitHub Actions의 aggregate 단계에서 실행).

가져오는 API (22대, UNIT_CD 100022)
- nekcaiymatialqlxr  본회의 일정
- nttmdfdcaakvibdar  위원회별 전체회의 일정
- nrkqqbvfanfybishu  위원회별 소위원회 일정
- napvpafracrdkxmoq  위원회별 공청회 일정
- nfcoioopazrwmjrgs  국회의원 세미나 일정

만드는 파일: data/schedule.json.gz
- items   : 오늘 기준 7일 전 ~ 120일 후 일정 (날짜·시간·종류·제목·위원회·장소·원문 링크·안건 목록)
- schema  : 각 API 응답의 필드 이름 (필드명이 바뀌었을 때 확인용, 값은 들어가지 않음)
- errors  : 실패한 API와 이유 (키는 들어가지 않음)

필드명은 API마다 다를 수 있어 여러 후보 이름과 값의 모양(8자리 날짜, 시각 등)으로 찾는다.

사용: ASSEMBLY_KEY=... python3 collector/schedule.py
자체 점검: python3 collector/schedule.py --selftest
"""
import datetime as dt
import gzip, json, os, re, sys, time, urllib.parse, urllib.request

BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = {"User-Agent": "Mozilla/5.0 (assemblydata schedule)"}
KEY = os.environ.get("ASSEMBLY_KEY", "").strip()
OUT = os.path.join("data", "schedule.json.gz")
UNIT = "100022"

ENDPOINTS = [
    ("nekcaiymatialqlxr", "본회의"),
    ("nttmdfdcaakvibdar", "전체회의"),
    ("nrkqqbvfanfybishu", "소위원회"),
    ("napvpafracrdkxmoq", "공청회"),
    ("nfcoioopazrwmjrgs", "세미나"),
]
KST = dt.timezone(dt.timedelta(hours=9))


def call(code, **params):
    q = {"KEY": KEY, "Type": "json", "pSize": 1000, **params}
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(BASE + code + "?" + urllib.parse.urlencode(q), headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                body = json.loads(r.read().decode("utf-8"))
            blk = body.get(code)
            if not blk:
                res = body.get("RESULT", {})
                if res.get("CODE") == "INFO-200":
                    return []
                raise RuntimeError(f"{res.get('CODE')} {res.get('MESSAGE')}")
            rows = []
            for part in blk[1:]:
                rows.extend(part.get("row", []))
            return rows
        except Exception as e:  # 키는 메시지에 남기지 않는다
            last = str(e).replace(KEY, "***") if KEY else str(e)
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(last or "unknown")


def first(row, names):
    for n in names:
        v = row.get(n)
        if v not in (None, ""):
            return str(v).strip()
    return ""


def by_pattern(row, pattern, shape=None):
    for k, v in row.items():
        if v in (None, "") or not re.search(pattern, k):
            continue
        if shape is None or shape.search(str(v)):
            return str(v).strip()
    return ""


DATE8 = re.compile(r"^\d{8}$")
DATE_DASH = re.compile(r"^\d{4}-\d{2}-\d{2}")
TIME_RE = re.compile(r"^\d{1,2}:\d{2}")


def norm_date(row):
    v = first(row, ["MEETTING_DATE", "MEETING_DATE", "CONF_DATE", "MEET_DATE", "HG_DATE", "DATE", "SCHE_DATE"])
    if not v:
        v = by_pattern(row, r"DATE|DT$|_DT", re.compile(r"^\d{8}$|^\d{4}-\d{2}-\d{2}"))
    v = v.replace(".", "-").replace("/", "-")
    if DATE8.match(v):
        return f"{v[:4]}-{v[4:6]}-{v[6:8]}"
    if DATE_DASH.match(v):
        return v[:10]
    return ""


def norm_time(row):
    v = first(row, ["MEETTING_TIME", "MEETING_TIME", "CONF_TIME", "MEET_TIME", "TIME"])
    if not v:
        v = by_pattern(row, r"TIME", TIME_RE)
    return v[:5] if TIME_RE.match(v or "") else (v or "")


def norm_title(row):
    v = first(row, ["TITLE", "CONF_TITLE", "SUBJECT", "MEETING_NAME", "CONF_NM", "SCHE_NM"])
    if not v:
        v = by_pattern(row, r"TITLE|SUBJ|NAME|_NM$")
    return v


def norm_cmit(row):
    v = first(row, ["CMIT_NM", "CMIT_NAME", "COMMITTEE_NAME", "CMIT", "CMITNAME"])
    if not v:
        v = by_pattern(row, r"CMIT|COMMITTEE")
    return v


def norm_url(row):
    v = first(row, ["LINK_URL", "URL", "CONF_URL", "LINK"])
    if not v:
        v = by_pattern(row, r"URL|LINK", re.compile(r"^https?://"))
    return v if re.match(r"^https?://", v or "") else ""


def agenda_of(row):
    html = first(row, ["CONTS", "CONTENT", "AGENDA", "ITEMS"])
    if not html:
        return []
    text = html.replace("<br>", "\n").replace("<br/>", "\n").replace("<br />", "\n")
    text = re.sub(r"<[^>]+>", "", text)
    out = []
    for t in text.split("\n"):
        t = t.strip()
        if t:
            out.append(t[:160])
    return out[:60]


def normalize(src, row):
    date = norm_date(row)
    if not date:
        return None
    return {
        "src": src,
        "date": date,
        "time": norm_time(row),
        "title": norm_title(row),
        "cmit": norm_cmit(row),
        "place": first(row, ["MEETING_PLACE", "PLACE", "ROOM", "CONF_PLACE"]) or by_pattern(row, r"PLACE|ROOM"),
        "url": norm_url(row),
        "agenda": agenda_of(row),
    }


def window():
    today = dt.datetime.now(KST).date()
    return (today - dt.timedelta(days=7)).isoformat(), (today + dt.timedelta(days=120)).isoformat()


def build():
    lo, hi = window()
    items, schema, errors = [], {}, {}
    for code, label in ENDPOINTS:
        try:
            rows = call(code, UNIT_CD=UNIT) if code != "nfcoioopazrwmjrgs" else call(code)
        except Exception as e:
            errors[code] = f"{label}: {e}"
            continue
        if rows:
            schema[code] = {"label": label, "fields": sorted(rows[0].keys())}
        for row in rows:
            it = normalize(label, row)
            if it and lo <= it["date"] <= hi:
                items.append(it)
        time.sleep(0.5)
    items.sort(key=lambda x: (x["date"], x["time"], x["src"]))
    return {
        "updated": dt.datetime.now(KST).strftime("%Y-%m-%d %H:%M KST"),
        "window": [lo, hi],
        "items": items,
        "schema": schema,
        "errors": errors,
    }


def save(doc):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)


def selftest():
    rows = [
        ("본회의", {"MEETTING_DATE": "20261209", "MEETTING_TIME": "14:00", "TITLE": "제439회 국회(정기회)", "CONTS": "<p>1. 법률안 A</p><br>2. 법률안 B", "LINK_URL": "https://likms.assembly.go.kr/x"}),
        ("전체회의", {"CONF_DATE": "2026-12-10", "CONF_TIME": "10:00", "CMIT_NM": "기획재정위원회", "CONF_TITLE": "법안심사", "MEETING_PLACE": "제1회의실"}),
        ("세미나", {"HOST_DATE": "2026-12-11", "SUBJECT": "연금 개혁 세미나", "HG_NM": "홍길동"}),
        ("본회의", {"MEETTING_DATE": "20200101", "TITLE": "오래된 일정"}),
    ]
    got = [normalize(s, r) for s, r in rows]
    assert got[0]["date"] == "2026-12-09" and got[0]["time"] == "14:00" and got[0]["agenda"] == ["1. 법률안 A", "2. 법률안 B"], got[0]
    assert got[0]["url"].startswith("https://likms"), got[0]
    assert got[1]["date"] == "2026-12-10" and got[1]["cmit"] == "기획재정위원회" and got[1]["title"] == "법안심사", got[1]
    assert got[1]["place"] == "제1회의실", got[1]
    assert got[2]["date"] == "2026-12-11" and got[2]["title"] == "연금 개혁 세미나", got[2]
    print("selftest ok")


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
        sys.exit(0)
    if not KEY:
        print("ASSEMBLY_KEY가 없습니다.", file=sys.stderr)
        sys.exit(1)
    doc = build()
    save(doc)
    print(f"일정 {len(doc['items'])}건 저장, 실패 {len(doc['errors'])}건")
