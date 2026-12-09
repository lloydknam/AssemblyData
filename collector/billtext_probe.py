"""법안 제안이유 본문을 열린국회정보 API에서 받을 수 있는지 점검한다 (수동 실행, GitHub Actions).

- 키(ASSEMBLY_KEY)는 환경변수로만 읽고 출력·저장하지 않는다.
- 후보 API 몇 개를 1건씩 호출해 응답의 항목 이름과 긴 문자열 항목의 길이만 기록한다. 본문 자체는 저장하지 않는다.
- 결과는 catalog/billtext_probe.json 에 남긴다.

사용: ASSEMBLY_KEY=... python3 collector/billtext_probe.py
"""
import json, os, time, urllib.parse, urllib.request

BASE = "https://open.assembly.go.kr/portal/openapi/"
CANDIDATES = ["BILLINFODETAIL", "BILLINFOPPSR", "VCONFATTEXPLANLIST"]
UA = "Mozilla/5.0 assembly-terminal-probe"


def call(code, params):
    q = urllib.parse.urlencode({"KEY": os.environ["ASSEMBLY_KEY"], "Type": "json", "pIndex": 1, "pSize": 1, **params})
    req = urllib.request.Request(f"{BASE}{code}?{q}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def shape(obj):
    """응답 구조만 기록: 키 이름과 문자열 길이. 값 자체는 남기지 않는다."""
    out = {}
    def walk(node, path):
        if isinstance(node, dict):
            for k, v in node.items():
                walk(v, f"{path}.{k}" if path else k)
        elif isinstance(node, list):
            for v in node[:2]:
                walk(v, path)
        elif isinstance(node, str):
            out[path] = len(node)
    walk(obj, "")
    return out


def main():
    report = {"checked": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST", "apis": {}}
    # 목록에서 법안 하나를 얻는다
    try:
        lst = call("BILLRCP", {"AGE": "22"})
        rows = next((v[1]["row"] for v in lst.values() if isinstance(v, list) and len(v) > 1 and isinstance(v[1], dict) and "row" in v[1]), [])
        bill_id = rows[0].get("BILL_ID") if rows else None
        bill_no = rows[0].get("BILL_NO") if rows else None
        report["sample"] = {"has_id": bool(bill_id), "has_no": bool(bill_no)}
    except Exception as e:
        bill_id = bill_no = None
        report["sample_error"] = type(e).__name__
    for code in CANDIDATES:
        params = {"AGE": "22"}
        if code in ("BILLINFODETAIL", "BILLINFOPPSR") and bill_id:
            params["BILL_ID"] = bill_id
        try:
            report["apis"][code] = shape(call(code, params))
        except Exception as e:
            report["apis"][code] = {"error": type(e).__name__}
    # 제안설명서 파일 주소: 주소의 호스트와 응답 형식만 기록 (키 없음, 파일은 받지 않는다)
    try:
        dl = call("VCONFATTEXPLANLIST", {})
        rows2 = next((v[1]["row"] for v in dl.values() if isinstance(v, list) and len(v) > 1 and isinstance(v[1], dict) and "row" in v[1]), [])
        url = rows2[0].get("DOWN_URL", "") if rows2 else ""
        host = urllib.parse.urlsplit(url).netloc
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            ctype = r.headers.get("Content-Type", "")
        report["download_probe"] = {"host": host, "content_type": ctype.split(";")[0], "file_ext": (rows2[0].get("FILE_CN") or "").rsplit(".", 1)[-1][:6] if rows2 else ""}
    except Exception as e:
        report["download_probe"] = {"error": type(e).__name__}
    os.makedirs("catalog", exist_ok=True)
    with open("catalog/billtext_probe.json", "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(json.dumps(report, ensure_ascii=False, indent=2)[:3000])


if __name__ == "__main__":
    main()
