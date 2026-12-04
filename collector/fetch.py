"""열린국회정보 API를 받아 data/{코드}.json으로 저장한다.

사용: ASSEMBLY_KEY=... python collector/fetch.py [--age 22] [--codes A,B] [--max-pages 50]
키는 환경변수로만 받고 출력·파일에 남기지 않는다.
"""
import argparse, gzip, json, os, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone, timedelta

BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = {"User-Agent": "Mozilla/5.0 (assemblydata collector)"}
PAGE = 1000  # 열린국회정보 pSize 최대값
KST = timezone(timedelta(hours=9))

# 레포에 미리 받아 두는 것은 작은 기준 자료만. 큰 의안 목록은 Worker가 실시간 조회(캐시)한다.
PILOT = ["nwvrqwxyaytdsfvhu"]  # 국회의원 인적사항
# 연락처·사무실 등 공개할 필요 없는 항목은 저장하지 않는다.
DROP = {"nwvrqwxyaytdsfvhu": {"TEL_NO", "E_MAIL", "HOMEPAGE", "ASSEM_ADDR", "STAFF", "SECRETARY", "SECRETARY2"}}
NEEDS_AGE = {"TVBPMBILL11", "nzmimeepazxkubdpn"}


def get_page(code, key, age, p_index, extra=None):
    q = {"KEY": key, "Type": "json", "pIndex": p_index, "pSize": PAGE}
    if age and code in NEEDS_AGE:
        q["AGE"] = age
    q.update(extra or {})  # 코드별 필수 인자 (probe 등)
    req = urllib.request.Request(BASE + code + "?" + urllib.parse.urlencode(q), headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def rows_and_total(body, code):
    block = body.get(code)
    if not block:
        # 오류 응답: {"RESULT": {...}} 형태
        res = body.get("RESULT", {})
        raise RuntimeError(f"응답 없음: {res.get('CODE')} {res.get('MESSAGE')}")
    head = block[0]["head"]
    result = next((h["RESULT"] for h in head if "RESULT" in h), {})
    total = next((h["list_total_count"] for h in head if "list_total_count" in h), 0)
    if result.get("CODE") not in ("INFO-000", "INFO-200"):
        raise RuntimeError(f"{result.get('CODE')} {result.get('MESSAGE')}")
    rows = []
    for part in block[1:]:
        rows.extend(part.get("row", []))
    return rows, total


def resolve(extra, key, age, allp):
    """값이 "@코드.필드" (여러 개면 "|"로 이어서 앞에서부터 시도)면 목록 API 첫 행에서 가져온다 (probe용 시드)."""
    out = {}
    for k, v in (extra or {}).items():
        if isinstance(v, str) and v.startswith("@"):
            errs = []
            for ref in v[1:].split("|"):
                scode, field = ref.split(".", 1)
                try:
                    rows, _ = rows_and_total(get_page(scode, key, age, 1, allp.get(scode)), scode)
                except RuntimeError as e:
                    errs.append(f"{scode}: {e}")
                    continue
                if rows and field in rows[0]:
                    out[k] = str(rows[0][field])
                    break
                errs.append(f"{scode}.{field} 없음, 행 필드: {list(rows[0].keys())[:20] if rows else []}")
            else:
                raise RuntimeError("시드 실패 " + " / ".join(errs))
        else:
            out[k] = v
    return out


def fetch_code(code, key, age, max_pages, extra=None):
    rows, page = [], 1
    total = None
    while page <= max_pages:
        body = get_page(code, key, age, page, extra)
        part, total = rows_and_total(body, code)
        rows.extend(part)
        if not part or len(rows) >= (total or 0):
            break
        page += 1
        time.sleep(0.5)  # 호출을 천천히
    return rows, total or len(rows), page


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--age", default="22")
    ap.add_argument("--codes", default=",".join(PILOT))  # 기본: 레포에 저장하는 작은 자료
    ap.add_argument("--max-pages", type=int, default=50)
    ap.add_argument("--out", default="data")
    ap.add_argument("--params", default="")  # {코드: {인자: 값}} JSON 파일 (선택)
    args = ap.parse_args()

    key = os.environ.get("ASSEMBLY_KEY", "").strip()
    if not key:
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    os.makedirs(args.out, exist_ok=True)
    params = json.load(open(args.params, encoding="utf-8")) if args.params else {}
    now = datetime.now(KST).strftime("%Y-%m-%d %H:%M KST")
    ok = fail = 0
    for code in [c.strip() for c in args.codes.split(",") if c.strip()]:  # 빈 코드는 건너뜀
        try:
            extra = resolve(params.get(code), key, args.age, params)
            rows, total, pages = fetch_code(code, key, args.age, args.max_pages, extra)
            drop = DROP.get(code, set())
            rows = [{k: v for k, v in r.items() if k not in drop} for r in rows]
            doc = {"code": code, "age": args.age, "fetched_at": now,
                   "total": total, "count": len(rows), "pages": pages, "rows": rows}
            raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            # mtime=0로 두어 내용이 같으면 바이트도 같게 (불필요한 커밋 방지)
            with gzip.GzipFile(os.path.join(args.out, f"{code}.json.gz"), "wb", mtime=0, compresslevel=9) as f:
                f.write(raw)
            print(f"OK {code}: {len(rows)}/{total}건, {pages}페이지")
            ok += 1
        except Exception as e:  # 키 값은 메시지에 없도록 예외 문구만 출력
            print(f"FAIL {code}: {type(e).__name__} {str(e).replace(key, '***')}")
            fail += 1
    print(f"완료: 성공 {ok}, 실패 {fail}")
    if ok == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
