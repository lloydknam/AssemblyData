"""동적 차트용 집계 자료를 만든다 (매일 GitHub Actions에서 실행).

만드는 파일 (모두 gzip JSON, 키 값은 들어가지 않음)
- data/bills_lite.json.gz : 22대 의안 전체의 가벼운 목록 (발의일·위원회·처리결과·대표발의자·발의주체)
- data/votes.json.gz      : 본회의 표결 전체 + 의원별 표결 행렬 (의원 순서 고정, 글자 하나가 한 표)
    Y 찬성 · N 반대 · A 기권 · - 불참 · 공백 해당 없음(그때 의원이 아니었음)
  이미 받은 표결은 다시 받지 않는다 (증분).

사용: ASSEMBLY_KEY=... python collector/aggregate.py
"""
import gzip, json, os, sys, time, urllib.parse, urllib.request

BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = {"User-Agent": "Mozilla/5.0 (assemblydata aggregate)"}
KEY = os.environ.get("ASSEMBLY_KEY", "").strip()
OUT = "data"
T0 = time.time()
BUDGET = float(os.environ.get("BUDGET_MIN", "38")) * 60  # 이 시간이 지나면 새 표결은 다음 실행으로 미루고 저장한다


def call(code, **params):
    q = {"KEY": KEY, "Type": "json", **params}
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + code + "?" + urllib.parse.urlencode(q), headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                body = json.loads(r.read().decode("utf-8"))
            blk = body.get(code)
            if not blk:
                res = body.get("RESULT", {})
                if res.get("CODE") == "INFO-200":
                    return 0, []
                raise RuntimeError(f"{res.get('CODE')} {res.get('MESSAGE')}")
            head = blk[0]["head"]
            total = next((h["list_total_count"] for h in head if "list_total_count" in h), 0)
            rows = []
            for part in blk[1:]:
                rows.extend(part.get("row", []))
            return total, rows
        except Exception as e:  # 키는 메시지에 남기지 않는다
            msg = str(e).replace(KEY, "***")
            if attempt == 3:
                raise RuntimeError(msg)
            time.sleep(2 + attempt * 3)


def all_rows(code, **params):
    rows, page = [], 1
    while True:
        total, part = call(code, pIndex=page, pSize=1000, **params)
        rows.extend(part)
        if not part or len(rows) >= total:
            return rows
        page += 1
        time.sleep(0.4)


def nz(v):
    return "" if v in (None, "null", "NULL") else str(v).strip()


def save(name, doc):
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.GzipFile(os.path.join(OUT, name), "wb", mtime=0, compresslevel=9) as f:
        f.write(raw)
    print(f"저장 {name}: {len(raw):,}바이트 (압축 전)")


def load(name):
    try:
        with gzip.open(os.path.join(OUT, name)) as f:
            return json.loads(f.read().decode("utf-8"))
    except Exception:
        return None


def build_bills():
    rows = all_rows("TVBPMBILL11", AGE=22)
    dicts = {"c": [], "r": [], "k": []}
    idx = {k: {} for k in dicts}

    def code(k, v):
        if v not in idx[k]:
            idx[k][v] = len(dicts[k])
            dicts[k].append(v)
        return idx[k][v]

    out = []
    for b in rows:
        out.append([
            nz(b.get("PROPOSE_DT")),
            code("c", nz(b.get("CURR_COMMITTEE"))),
            code("r", nz(b.get("PROC_RESULT_CD"))),
            nz(b.get("RST_MONA_CD")),
            code("k", nz(b.get("PROPOSER_KIND"))),
            nz(b.get("PROC_DT")),
            nz(b.get("BILL_ID")),
            nz(b.get("BILL_NAME")),
        ])
    save("bills_lite.json.gz", {"cols": ["발의일", "위원회", "처리결과", "대표발의자", "발의주체", "처리일", "법안ID", "법안명"],
                                "dicts": dicts, "rows": out, "total": len(out),
                                "updated": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST"})


def build_votes():
    prev = load("votes.json.gz") or {"members": [], "bills": []}
    members = prev["members"]  # [[MONA_CD, 이름, 정당]]
    midx = {m[0]: i for i, m in enumerate(members)}
    have = {b["id"]: b for b in prev["bills"]}

    votes = all_rows("ncocpgfiaoituanbr", AGE=22)
    print(f"표결 {len(votes)}건, 이미 받은 것 {len(have)}건")
    bills = []
    new = 0
    for v in votes:
        bid = nz(v.get("BILL_ID"))
        if not bid:
            continue
        meta = {"id": bid, "dt": nz(v.get("PROC_DT")), "nm": nz(v.get("BILL_NAME")), "res": nz(v.get("PROC_RESULT_CD")),
                "kind": nz(v.get("BILL_KIND_CD")), "cm": nz(v.get("CURR_COMMITTEE")),
                "y": int(v.get("YES_TCNT") or 0), "n": int(v.get("NO_TCNT") or 0), "a": int(v.get("BLANK_TCNT") or 0),
                "t": int(v.get("MEMBER_TCNT") or 0)}
        if bid in have and have[bid].get("v"):
            meta["v"] = have[bid]["v"]
            bills.append(meta)
            continue
        if time.time() - T0 > BUDGET:
            bills.append(meta)  # 의원별 표는 다음 실행에서
            continue
        try:
            _, rows = call("nojepdqqaweusdfbi", AGE=22, BILL_ID=bid, pIndex=1, pSize=1000)
        except Exception as e:
            print(f"건너뜀 {bid}: {e}")
            bills.append(meta)
            continue
        vec = {}
        for r in rows:
            cd = nz(r.get("MONA_CD"))
            if not cd:
                continue
            if cd not in midx:
                midx[cd] = len(members)
                members.append([cd, nz(r.get("HG_NM")), nz(r.get("POLY_NM"))])
            else:
                members[midx[cd]][2] = nz(r.get("POLY_NM")) or members[midx[cd]][2]
            vec[midx[cd]] = {"찬성": "Y", "반대": "N", "기권": "A"}.get(nz(r.get("RESULT_VOTE_MOD")), "-")
        meta["v"] = vec  # 임시: 아래에서 문자열로 바꾼다
        bills.append(meta)
        new += 1
        time.sleep(0.15)
        if new % 100 == 0:
            print(f"  새로 받은 표결 {new}건")
    # 의원 수가 늘었을 수 있으니 모든 표결 문자열 길이를 맞춘다
    n = len(members)
    for b in bills:
        v = b.get("v")
        if isinstance(v, dict):
            b["v"] = "".join(v.get(i, " ") for i in range(n))
        elif isinstance(v, str):
            b["v"] = v.ljust(n)
    bills.sort(key=lambda b: (b["dt"], b["id"]), reverse=True)
    save("votes.json.gz", {"members": members, "bills": bills, "codes": {"Y": "찬성", "N": "반대", "A": "기권", "-": "불참", " ": "해당 없음"},
                           "updated": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST"})
    print(f"새로 받은 표결 {new}건, 의원 {n}명")


if __name__ == "__main__":
    if not KEY:
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    os.makedirs(OUT, exist_ok=True)
    build_bills()
    build_votes()
