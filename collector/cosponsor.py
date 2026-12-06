"""의원 간 공동발의 통계를 만든다 (주 1회 GitHub Actions에서 실행).

만드는 파일 (모두 gzip JSON, 키 값은 들어가지 않음)
- data/cosponsor_cache.json.gz : 의안번호 → [대표·공동발의 의원 (코드, 이름, 정당)] (증분 수집)
- data/cosponsor_pairs.json.gz : 의원별 공동발의 상위 파트너, 전체 상위 의원 쌍, 집계 시각

의안별 공동발의자는 국회 공개 API(BILLINFOPPSR)에서 한 건씩 받는다.
한 번 받은 의안은 다시 받지 않으므로(증분), 최신 의안부터 여러 주에 걸쳐 채워진다.

사용: ASSEMBLY_KEY=... python collector/cosponsor.py  (병렬: MODE=fetch SHARD=0..4 NSHARDS=5, 이후 MODE=build)
"""
import gzip, itertools, json, os, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

BASE = "https://open.assembly.go.kr/portal/openapi/"
CODE = "BILLINFOPPSR"
UA = {"User-Agent": "Mozilla/5.0 (assemblydata cosponsor)"}
KEY = os.environ.get("ASSEMBLY_KEY", "").strip()
OUT = "data"
T0 = time.time()
BUDGET = float(os.environ.get("BUDGET_MIN", "38")) * 60  # 이 시간이 지나면 나머지는 다음 실행으로 미룬다
MODE = os.environ.get("MODE", "all")  # fetch: 샤드 수집 · build: 병합·집계 · all: 한 번에
TOP_PARTNERS = 30
TOP_PAIRS = 400


def call_page(bill_id, page):
    q = {"KEY": KEY, "Type": "json", "AGE": "22", "BILL_ID": bill_id, "pIndex": page, "pSize": 100}
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + CODE + "?" + urllib.parse.urlencode(q), headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                body = json.loads(r.read().decode("utf-8"))
            blk = body.get(CODE)
            if not blk:
                res = body.get("RESULT", {})
                if res.get("CODE") == "INFO-200":
                    return 0, []
                raise RuntimeError(f"{res.get('CODE')} {res.get('MESSAGE')}")
            head = blk[0]["head"]
            total = next((h["list_total_count"] for h in head if "list_total_count" in h), 0)
            return total, (blk[1].get("row", []) if len(blk) > 1 else [])
        except Exception as e:  # 키는 메시지에 남기지 않는다
            msg = str(e).replace(KEY, "***")
            if attempt == 3:
                raise RuntimeError(msg)
            time.sleep(2 + attempt * 3)


def fetch_bill(bill_id):
    total, rows = call_page(bill_id, 1)
    while len(rows) < total:
        _, part = call_page(bill_id, len(rows) // 100 + 1)
        if not part:
            break
        rows.extend(part)
        time.sleep(0.3)
    out = {}
    for r in rows:
        code = str(r.get("NASS_CD") or "").strip()
        name = str(r.get("PPSR_NM") or "").strip()
        if code and name:
            out[code] = [code, name, str(r.get("PPSR_POLY_NM") or "").strip()]
    return list(out.values())


def load_gz(name, default):
    path = os.path.join(OUT, name)
    if not os.path.exists(path):
        return default
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def save_gz(name, doc):
    path = os.path.join(OUT, name)
    tmp = path + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8", compresslevel=9) as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


SEMINAR_HOST = re.compile(r"([^,()]+?) 의원실\(")


def build_seminar():
    """정책세미나 주최 의원실 목록에서 공동주최 의원 쌍을 센다 (주최 표기: '이름 의원실(정당, 지역)')."""
    members = load_gz("nwvrqwxyaytdsfvhu.json.gz", {"rows": []})["rows"]
    name_codes = {}
    for m in members:
        name_codes.setdefault(str(m.get("HG_NM", "")).strip(), set()).add(str(m.get("MONA_CD", "")).strip())
    policy = load_gz("policy.json.gz", {"rows": []})["rows"]
    pair_count = {}
    seminars = 0
    for r in policy:
        if r.get("kind") != "정책세미나":
            continue
        names = {n.strip() for n in SEMINAR_HOST.findall(r.get("pub") or "")}
        codes = set()
        for n in names:
            cs = name_codes.get(n, set())
            if len(cs) == 1:  # 동명이인은 건너뛴다
                codes |= cs
        if len(codes) < 2:
            continue
        seminars += 1
        for a, b in itertools.combinations(sorted(codes), 2):
            pair_count[(a, b)] = pair_count.get((a, b), 0) + 1
    meta = {str(m.get("MONA_CD", "")).strip(): {"name": str(m.get("HG_NM", "")).strip(), "party": str(m.get("POLY_NM", "")).strip()} for m in members}
    return seminars, pair_count, meta


def build_pairs(cache, bill_ids):
    pair_count = {}
    members = {}
    bills_used = 0
    for bid in bill_ids:
        people = cache.get(bid)
        if not people:
            continue
        bills_used += 1
        for code, name, party in people:
            members.setdefault(code, {"name": name, "party": party, "bills": 0})
            members[code]["bills"] += 1
        codes = sorted({p[0] for p in people})
        for a, b in itertools.combinations(codes, 2):
            pair_count[(a, b)] = pair_count.get((a, b), 0) + 1

    partners = {code: [] for code in members}
    for (a, b), n in pair_count.items():
        partners[a].append([b, n])
        partners[b].append([a, n])
    out_members = {}
    for code, info in members.items():
        top = sorted(partners[code], key=lambda x: -x[1])[:TOP_PARTNERS]
        out_members[code] = {**info, "partners": top}
    return bills_used, {"members": out_members, "pair_counts": pair_count}


def ordered_bill_ids():
    bills = load_gz("bills_lite.json.gz", {"rows": []})["rows"]
    # 최신 의안부터 수집 (대표·공동발의자 모두 공동발의자 조회 결과에 들어 있다)
    ordered = sorted(
        [(str(r[0] or ""), str(r[6] or "")) for r in bills if r[6]],
        key=lambda x: x[0],
        reverse=True,
    )
    return [bid for _, bid in ordered]


def fetch_shard(shard, nshards):
    """병렬 수집: 미수집 의안을 nshards등분해 shard번째 몫만 받아 shards/ 에 저장한다 (병합은 build 단계)."""
    bill_ids = ordered_bill_ids()
    cache = load_gz("cosponsor_cache.json.gz", {})
    todo = [bid for i, bid in enumerate(bill_ids) if bid not in cache and i % nshards == shard]
    print(f"[샤드 {shard}/{nshards}] 이번 대상 {len(todo)}건 (전체 미수집 {sum(1 for b in bill_ids if b not in cache)}건)")
    got = {}
    for bid in todo:
        if time.time() - T0 > BUDGET:
            print("시간 예산을 채워 나머지는 다음 실행으로 미룹니다.")
            break
        try:
            got[bid] = fetch_bill(bid)
        except Exception as e:
            print("건너뜀:", bid, str(e).replace(KEY, "***")[:120])
        time.sleep(0.4)
    os.makedirs("shards", exist_ok=True)
    with gzip.open(f"shards/shard_{shard}.json.gz", "wt", encoding="utf-8") as f:
        json.dump(got, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[샤드 {shard}] {len(got)}건 저장")


def build():
    """샤드 결과를 합쳐 누적 캐시를 갱신하고 통계 파일을 만든다 (API 호출 없음)."""
    bill_ids = ordered_bill_ids()
    cache = load_gz("cosponsor_cache.json.gz", {})
    merged = 0
    for name in sorted(os.listdir("shards") if os.path.isdir("shards") else []):
        with gzip.open(os.path.join("shards", name), "rt", encoding="utf-8") as f:
            part = json.load(f)
        for bid, people in part.items():
            cache[bid] = people
            merged += 1
    print(f"샤드 병합 {merged}건 · 누적 캐시 {len(cache)}건")
    save_gz("cosponsor_cache.json.gz", cache)
    bills_used, pairs = build_pairs(cache, bill_ids)
    seminars, sem_pairs, meta = build_seminar()
    # 두 관계를 합친다: 공동발의 건수(cos)와 공동 정책세미나 건수(sem)
    keys = set(pairs["pair_counts"]) | set(sem_pairs)
    rel = {}
    for k in keys:
        rel[k] = [pairs["pair_counts"].get(k, 0), sem_pairs.get(k, 0)]
    partners = {}
    for (a, b), (c, s_) in rel.items():
        partners.setdefault(a, []).append([b, c, s_])
        partners.setdefault(b, []).append([a, c, s_])
    members = {}
    for code, info in {**meta, **pairs["members"]}.items():
        base = {**meta.get(code, {}), **pairs["members"].get(code, {})}
        plist = sorted(partners.get(code, []), key=lambda x: -(x[1] + x[2]))[:TOP_PARTNERS]
        if not base.get("name") and not plist:
            continue
        members[code] = {"name": base.get("name", code), "party": base.get("party", ""), "bills": base.get("bills", 0), "partners": plist}
    top = sorted(([a, b, c, s_] for (a, b), (c, s_) in rel.items()), key=lambda x: -(x[2] + x[3]))[:TOP_PAIRS]
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")
    save_gz("cosponsor_pairs.json.gz", {
        "updated": stamp,
        "age": 22,
        "bills": bills_used,
        "bills_total": len(bill_ids),
        "seminars": seminars,
        "members": members,
        "pairs_top": top,
    })
    print(f"관계 통계 저장: 공동발의 {bills_used}건 · 공동 정책세미나 {seminars}건 · 의원 {len(members)}명")


def main():
    if not KEY and MODE != "build":
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    if MODE == "build":
        return build()
    if MODE == "fetch":
        return fetch_shard(int(os.environ.get("SHARD", "0")), int(os.environ.get("NSHARDS", "1")))
    fetch_shard(0, 1)
    build()


if __name__ == "__main__":
    main()
