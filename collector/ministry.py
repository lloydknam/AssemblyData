"""법안별 소관부처 매핑을 만든다 (GitHub Actions에서 실행).

국회 의안 API에는 소관부처 항목이 없어서, 법안 이름에서 법령명을 뽑아
법제처 법령 검색(소관부처명)으로 찾는다. 법령명이 정확히 같은 결과만 쓴다.

만드는 파일 (gzip JSON, 키 값은 들어가지 않음)
- data/bill_ministry.json.gz
    rows : 소관부처를 찾은 22대 법안 [BILL_ID, 의안명, 발의일, 제안자, 위원회, 처리결과, 소관부처] (뒤의 셋은 dicts 번호)
    laws : 법령명 → [소관부처, 확인일]  (못 찾은 법령은 "" — 30일 뒤 다시 찾는다)
  이미 찾은 법령은 다시 묻지 않는다 (증분). 시간 예산을 넘기면 저장하고 다음 실행에서 이어간다.

사용: ASSEMBLY_KEY=... LAW_OC=... python collector/ministry.py
"""
import os, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

import aggregate as A  # call/all_rows/nz/save/load 재사용 (같은 폴더)

LAW_OC = os.environ.get("LAW_OC", "").strip()
LAW_URL = "https://www.law.go.kr/DRF/lawSearch.do"
BUDGET = float(os.environ.get("MINISTRY_BUDGET_MIN", "28")) * 60
RECHECK_DAYS = 30
T0 = time.time()
KST = timezone(timedelta(hours=9))
TODAY = datetime.now(KST).strftime("%Y-%m-%d")

# 법안 이름 → 법령명
# "조세특례제한법 일부개정법률안(대안)(기획재정위원장)" → "조세특례제한법"
# "공공기관의 운영에 관한 법률 일부개정법률안" → "공공기관의 운영에 관한 법률"
# "인공지능 기본법안"(제정) → "인공지능 기본법" (이미 시행 중인 법과 이름이 같을 때만 찾힌다)
# 법령명 안의 괄호("이스포츠(전자스포츠) 진흥에 관한 법률")는 살리고, 핵심어 뒤의 (대안)(제안자)만 뗀다
TAIL = r"(?:\s*[(（].*)?$"
AMEND = re.compile(r"^(.+?)\s*(?:일부|전부)?\s*(?:개정|폐지)\s*(?:법률)?안" + TAIL)
ENACT = re.compile(r"^(.+?(?:법|법률))안" + TAIL)


def law_of(name):
    s = A.nz(name)
    m = AMEND.match(s)
    if m:
        return m.group(1).strip()
    m = ENACT.match(s)
    if m:
        return m.group(1).strip()
    return ""


def norm(s):
    return re.sub(r"[\s·ㆍ・]", "", s)


def tag(xml, t):
    m = re.search(rf"<{t}>([\s\S]*?)</{t}>", xml)
    return re.sub(r"<!\[CDATA\[|\]\]>|<[^>]+>", "", m.group(1)).strip() if m else ""


def law_page(law, page):
    q = {"OC": LAW_OC, "target": "law", "type": "XML", "display": "100", "page": str(page), "query": law}
    url = LAW_URL + "?" + urllib.parse.urlencode(q)
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=A.UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:  # 키는 메시지에 남기지 않는다
            if attempt == 2:
                raise RuntimeError(str(e).replace(LAW_OC, "***"))
            time.sleep(2 + attempt * 3)


def law_ministry(law, max_pages=5):
    """법제처에서 법령명이 정확히 같은 법률의 소관부처명. 없으면 "".
    "민법"처럼 짧은 이름은 검색 결과가 100건을 넘을 수 있어 몇 페이지 더 본다."""
    want = norm(law)
    for page in range(1, max_pages + 1):
        xml = law_page(law, page)
        found = []
        for body in re.findall(r"<law id=\"\d+\">([\s\S]*?)</law>", xml):
            if norm(tag(body, "법령명한글")) == want:
                mn = tag(body, "소관부처명")
                if mn:
                    found.append((tag(body, "법령구분명"), mn))
        if found:
            found.sort(key=lambda x: 0 if x[0] == "법률" else 1)  # 법률을 먼저
            return found[0][1]
        total = int(tag(xml, "totalCnt") or 0)
        if page * 100 >= total:
            return ""
        time.sleep(0.2)
    return ""


def main():
    if not A.KEY:
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    if not LAW_OC:
        sys.exit("LAW_OC가 없습니다.")
    os.makedirs(A.OUT, exist_ok=True)

    prev = A.load("bill_ministry.json.gz") or {}
    laws = prev.get("laws", {})  # 법령명 → [소관부처, 확인일]

    bills = A.all_rows("TVBPMBILL11", AGE=22)
    print(f"22대 법안 {len(bills)}건")
    want = {}
    for b in bills:
        law = law_of(b.get("BILL_NAME"))
        if law:
            want.setdefault(law, 0)
            want[law] += 1
    print(f"법령명을 뽑은 법안 {sum(want.values())}건, 서로 다른 법령 {len(want)}개, 이미 아는 법령 {sum(1 for l in want if l in laws)}개")

    stale = (datetime.now(KST) - timedelta(days=RECHECK_DAYS)).strftime("%Y-%m-%d")
    todo = [l for l in sorted(want, key=lambda l: -want[l])
            if l not in laws or (not laws[l][0] and laws[l][1] < stale)]
    asked = hit = 0
    for law in todo:
        if time.time() - T0 > BUDGET:
            print(f"시간 예산 도달: 남은 법령 {len(todo) - asked}개는 다음 실행에서")
            break
        try:
            mn = law_ministry(law)
        except Exception as e:
            print(f"건너뜀 {law}: {e}")
            continue
        laws[law] = [mn, TODAY]
        asked += 1
        hit += bool(mn)
        if asked % 200 == 0:
            print(f"  법제처 조회 {asked}개 (찾음 {hit})")
        time.sleep(0.25)
    print(f"이번 조회 {asked}개, 찾음 {hit}개")

    dicts = {"c": [], "r": [], "m": []}
    idx = {k: {} for k in dicts}

    def code(k, v):
        if v not in idx[k]:
            idx[k][v] = len(dicts[k])
            dicts[k].append(v)
        return idx[k][v]

    rows = []
    for b in bills:
        law = law_of(b.get("BILL_NAME"))
        mn = laws.get(law, ["", ""])[0] if law else ""
        if not mn:
            continue
        rows.append([A.nz(b.get("BILL_ID")), A.nz(b.get("BILL_NAME")), A.nz(b.get("PROPOSE_DT")), A.nz(b.get("PROPOSER")),
                     code("c", A.nz(b.get("CURR_COMMITTEE"))), code("r", A.nz(b.get("PROC_RESULT_CD"))), code("m", mn)])
    rows.sort(key=lambda r: (r[2], r[0]), reverse=True)
    A.save("bill_ministry.json.gz", {
        "cols": ["BILL_ID", "의안명", "발의일", "제안자", "위원회", "처리결과", "소관부처"],
        "dicts": dicts, "rows": rows, "laws": laws,
        "stats": {"bills": len(bills), "law_bills": sum(want.values()), "mapped": len(rows)},
        "updated": datetime.now(KST).strftime("%Y-%m-%d %H:%M") + " KST"})
    print(f"소관부처를 찾은 법안 {len(rows)}건 / 전체 {len(bills)}건")


if __name__ == "__main__":
    main()
