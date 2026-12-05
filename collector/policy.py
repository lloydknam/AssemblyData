"""국회의원 정책자료실 목록을 받아 data/policy.json.gz 로 저장한다 (GitHub Actions에서 매일 실행).

- API: npggiwnfaihlruyso (국회의원 정책자료실)
- 본문은 저장하지 않는다. 300자가 넘는 값은 잘라서 제목·날짜·의원·링크 같은 메타만 남긴다.
- 제목 키워드로 분야(cat)를 붙인다. 근사치이며 정확한 분류가 아니다.
- 응답 항목 이름이 바뀌었을 수 있어 항목 목록을 catalog/policy_schema.json 에도 남긴다.

사용: ASSEMBLY_KEY=... python collector/policy.py
"""
import json, os, sys, time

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

CODE = "npggiwnfaihlruyso"
CLIP = 300


def clip(v):
    s = A.nz(v)
    return s if len(s) <= CLIP else s[:CLIP] + "…"


def main():
    if not A.KEY:
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    os.makedirs(A.OUT, exist_ok=True)
    t0 = time.time()
    rows = A.all_rows(CODE)
    fields = []
    for r in rows:
        for k in r:
            if k not in fields:
                fields.append(k)
    print(f"국회의원 정책자료 {len(rows)}건, 항목 {len(fields)}개 ({time.time() - t0:.0f}초)")
    print("항목: " + ", ".join(fields))
    out = [dict({k: clip(r.get(k)) for k in fields}, cat=category(r.get("TITLE"))) for r in rows]
    A.save("policy.json.gz", {
        "fields": fields + ["cat"], "total": len(out), "rows": out, "cats": [c for c, _ in CATS] + ["기타"],
        "updated": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST",
    })
    # 항목 구조만 남기는 설명 파일 (값은 앞 80자만, 3건)
    schema = {"fields": fields, "total": len(rows),
              "sample": [{k: A.nz(r.get(k))[:80] for k in fields} for r in rows[:3]]}
    os.makedirs("catalog", exist_ok=True)
    with open(os.path.join("catalog", "policy_schema.json"), "w", encoding="utf-8") as f:
        json.dump(schema, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
