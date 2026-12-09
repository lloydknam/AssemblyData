"""의안정보시스템(likms) 법안 상세 페이지의 구조만 점검한다 (수동 실행, GitHub Actions).

- robots.txt를 먼저 읽는다. 허용되지 않으면 상세 페이지는 받지 않는다.
- 법안 1건의 상세 페이지 HTML에서 form·input 이름, 보안 토큰(meta/hidden) 이름, 제안이유 영역(prntSummary) 존재 여부만 기록한다.
- 본문 내용은 저장하지 않는다. 결과는 catalog/likms_probe.json.

사용: ASSEMBLY_KEY=... python3 collector/likms_probe.py
"""
import json, os, re, time, urllib.parse, urllib.request, urllib.robotparser

UA = "Mozilla/5.0 (compatible; AssemblyTerminalBot/1.0; +https://lloydknam.github.io/AssemblyData/)"
HOST = "https://likms.assembly.go.kr"


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read().decode("utf-8", "replace")


def open_api_first_bill():
    q = urllib.parse.urlencode({"KEY": os.environ["ASSEMBLY_KEY"], "Type": "json", "pIndex": 1, "pSize": 1, "AGE": "22"})
    # 주의: 응답이 400이면 키 누락 여부를 로그에 남기지 않도록 예외 타입만 기록한다
    with urllib.request.urlopen(f"https://open.assembly.go.kr/portal/openapi/BILLRCP?{q}", timeout=60) as r:
        d = json.loads(r.read().decode("utf-8", "replace"))
    rows = next((v[1]["row"] for v in d.values() if isinstance(v, list) and len(v) > 1 and isinstance(v[1], dict) and "row" in v[1]), [])
    return rows[0] if rows else {}


def main():
    rep = {"checked": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST"}
    rp = urllib.robotparser.RobotFileParser()
    try:
        st, _, txt = get(HOST + "/robots.txt")
        rp.parse(txt.splitlines())
        rep["robots_status"] = st
        rep["robots_disallow_count"] = sum(1 for l in txt.splitlines() if l.lower().startswith("disallow"))
    except Exception as e:
        rep["robots_error"] = type(e).__name__
        rp = None
    # 샘플: 저장소의 의안 목록(data/bills_lite.json.gz)에서 법안ID 한 건을 쓴다
    import gzip
    try:
        bl = json.load(gzip.open("data/bills_lite.json.gz", "rt", encoding="utf-8"))
        bill_id = next((r[6] for r in bl["rows"] if r and r[6]), None)
    except Exception as e:
        rep["sample_error"] = type(e).__name__
        bill_id = None
    rep["sample_has_id"] = bool(bill_id)
    if not bill_id:
        os.makedirs("catalog", exist_ok=True)
        json.dump(rep, open("catalog/likms_probe.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        return
    url = f"{HOST}/bill/billDetail.do?billId={urllib.parse.quote(bill_id)}"
    allowed = rp.can_fetch(UA, url) if rp else False
    rep["detail_allowed_by_robots"] = allowed
    if allowed:
        try:
            st, ctype, html = get(url)
            rep["detail_status"] = st
            rep["detail_content_type"] = ctype.split(";")[0]
            rep["has_prntSummary"] = "prntSummary" in html
            rep["form_count"] = len(re.findall(r"<form\b", html, re.I))
            rep["input_names"] = sorted(set(re.findall(r'<input[^>]*\bname="([^"]+)"', html, re.I)))[:40]
            rep["meta_names"] = sorted(set(re.findall(r'<meta[^>]*\bname="([^"]+)"', html, re.I)))[:20]
            rep["script_src_count"] = len(re.findall(r"<script\b", html, re.I))
        except Exception as e:
            rep["detail_error"] = type(e).__name__
    os.makedirs("catalog", exist_ok=True)
    with open("catalog/likms_probe.json", "w", encoding="utf-8") as f:
        json.dump(rep, f, ensure_ascii=False, indent=2)
    print(json.dumps({k: v for k, v in rep.items() if k != "input_names"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
