"""정책 자료 목록을 여러 출처에서 받아 data/policy.json.gz 로 저장한다 (GitHub Actions에서 매일 실행).

출처 (모두 열린국회정보 Open API, 키는 Secrets에서만 읽음)
- 의정보고서            nmfcjtvmajsbhhckf  (매일 갱신)
- 정책세미나            nbqbmccpamsvwebkn  (연도별 HOST_DT 인자)
- 정책자료집            npggiwnfaihlruyso  (국회도서관 자료, 2017년 전후까지)
- 입법조사처 세미나     nyapimeoaczouxzhb
- 입법조사처 보고서     nxlcxbbkapsrjayur

- 본문은 저장하지 않는다. 제목·의원실·날짜·링크 같은 메타만 남긴다.
- 제목 키워드로 분야(cat)를 붙인다. 근사치이며 정확한 분류가 아니다.
- 항목 구조는 catalog/policy_schema.json 에 남긴다.

사용: ASSEMBLY_KEY=... python collector/policy.py
"""
import datetime, json, os, sys, time

import aggregate as A

CATS = [
    ("외교·안보·통일", ["외교", "안보", "국방", "통일", "북한", "한반도", "군사", "병역", "방위", "국군", "평화", "재외"]),
    ("보건·의료", ["의료", "보건", "건강", "질병", "감염", "병원", "약품", "의약", "마약", "치매", "정신건강", "식품안전"]),
    ("여성·가족·인권", ["여성", "가족", "아동", "청소년", "출산", "보육", "다문화", "인권", "성평등", "성폭력", "이주민", "돌봄"]),
    ("복지·노동", ["복지", "노동", "고용", "근로", "연금", "실업", "장애인", "취약", "빈곤", "소득", "임금", "노인", "사회보장", "주거급여"]),
    ("농림·수산·식품", ["농업", "농촌", "농민", "농산물", "농지", "축산", "수산", "어업", "어촌", "쌀", "임업", "산림", "농가", "식량", "농식품", "해양수산"]),
    ("환경·에너지", ["환경", "에너지", "기후", "탄소", "온실", "원전", "원자력", "재생", "대기", "수질", "폐기물", "미세먼지", "녹색", "태양광", "전력", "green"]),
    ("국토·교통·도시", ["도시", "주택", "부동산", "교통", "도로", "철도", "항공", "건설", "국토", "주거", "지역개발", "물류", "항만", "택지", "재개발", "공항", "광역"]),
    ("과학·정보통신", ["과학", "정보", "디지털", "인공지능", "ai", "통신", "데이터", "반도체", "기술", "ict", "플랫폼", "바이오", "우주", "로봇", "연구개발"]),
    ("경제·산업·금융", ["경제", "산업", "중소기업", "기업", "무역", "fta", "금융", "투자", "세제", "조세", "세금", "부가세", "물가", "수출", "소비", "창업", "벤처", "관세", "유통", "동반성장", "은행", "보험", "자본", "증권", "공정거래", "소상공인", "상거래"]),
    ("교육·문화·체육", ["교육", "학교", "대학", "학생", "문화", "체육", "관광", "방송", "언론", "콘텐츠", "예술", "영화", "스포츠", "도서", "학술", "역사", "국사"]),
    ("행정·법제·정치", ["법률", "법안", "특별법", "기본법", "관리법", "보호법", "촉진법", "특례법", "조례", "헌법", "행정", "지방", "자치", "선거", "국회", "정부", "공직", "사법", "검찰", "경찰", "법원", "국정감사", "예산", "재정", "결산", "정치", "규제", "공무원", "감사", "개혁", "소방", "재난", "안전"]),
]


def category(title):
    t = (title or "").lower()
    for name, words in CATS:
        if any(w.lower() in t for w in words):
            return name
    return "기타"


CLIP = 300
NOW_YEAR = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).year

# kind, 출처 코드, 제목·의원실·날짜·링크 항목 이름
SOURCES = [
    ("의정보고서", "nmfcjtvmajsbhhckf", {"title": "TITLE", "pub": "PUBLISHER", "date": "PUBLISH_DT", "url": "DETAIL_VIEW_URL"}),
    ("정책세미나", "nbqbmccpamsvwebkn", {"title": "TITLE", "pub": "HOST_INS_NAME", "date": "HOST_DT", "url": "DETAIL_VIEW_URL", "years": True}),
    ("정책자료집", "npggiwnfaihlruyso", {"title": "TITLE", "pub": "PUBLISHER", "date": "PUBLISH_DT", "url": "DETAIL_VIEW_URL"}),
    ("입법조사처 세미나", "nyapimeoaczouxzhb", {"title": "BOOKNM", "pub": None, "date": "INSERTDT", "url": "VIEWERURL"}),
    ("입법조사처 보고서", "nxlcxbbkapsrjayur", {"title": "BOOKNM", "pub": None, "date": "INSERTDT", "url": "VIEWERURL"}),
]
KINDS = [k for k, _, _ in SOURCES]


def clip(v):
    s = A.nz(v)
    return s if len(s) <= CLIP else s[:CLIP] + "…"


def date_of(v):
    s = A.nz(v)
    return s[:10] if len(s) >= 10 else s[:4]


def fetch(code, years):
    """출처 하나의 전체 목록. years=True 이면 연도별로 나눠 받는다(HOST_DT 필수)."""
    if not years:
        rows = A.all_rows(code)
        return len(rows), rows
    rows = []
    for y in range(2000, NOW_YEAR + 1):
        rows.extend(A.all_rows(code, HOST_DT=str(y)))
        time.sleep(0.2)
    return len(rows), rows


def main():
    if not A.KEY:
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    os.makedirs(A.OUT, exist_ok=True)
    out, schema, counts = [], {}, {}
    for kind, code, m in SOURCES:
        t0 = time.time()
        total, rows = fetch(code, m.get("years", False))
        counts[kind] = total
        fields = []
        for r in rows:
            for k in r:
                if k not in fields:
                    fields.append(k)
        schema[kind] = {"code": code, "total": total, "fields": fields,
                        "sample": [{k: A.nz(r.get(k))[:60] for k in fields} for r in rows[:2]]}
        print(f"{kind} ({code}): {total}건, 항목 {fields} ({time.time() - t0:.0f}초)")
        for r in rows:
            title = clip(r.get(m["title"]))
            if not title:
                continue
            pub = clip(r.get(m["pub"])) if m["pub"] else "국회입법조사처"
            url = A.nz(r.get(m["url"]))
            out.append({"kind": kind, "title": title, "pub": pub, "date": date_of(r.get(m["date"])),
                        "url": url if url.startswith("https://") else "", "cat": category(title)})
    A.save("policy.json.gz", {
        "kinds": KINDS, "cats": [c for c, _ in CATS] + ["기타"],
        "total": len(out), "counts": counts, "rows": out,
        "updated": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST",
    })
    os.makedirs("catalog", exist_ok=True)
    with open(os.path.join("catalog", "policy_schema.json"), "w", encoding="utf-8") as f:
        json.dump(schema, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
