"""국회의원 정책자료실 목록을 받아 data/policy.json.gz 로 저장한다 (GitHub Actions에서 매일 실행).

- API: npggiwnfaihlruyso (국회의원 정책자료실)
- 본문은 저장하지 않는다. 300자가 넘는 값은 잘라서 제목·날짜·의원·링크 같은 메타만 남긴다.
- 응답 항목 이름이 바뀌었을 수 있어 항목 목록을 catalog/policy_schema.json 에도 남긴다.

사용: ASSEMBLY_KEY=... python collector/policy.py
"""
import os, sys, time

import aggregate as A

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
    out = [{k: clip(r.get(k)) for k in fields} for r in rows]
    A.save("policy.json.gz", {
        "fields": fields, "total": len(out), "rows": out,
        "updated": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST",
    })
    # 항목 구조만 남기는 설명 파일 (값은 앞 80자만, 3건)
    import json
    schema = {"fields": fields, "total": len(rows),
              "sample": [{k: A.nz(r.get(k))[:80] for k in fields} for r in rows[:3]]}
    os.makedirs("catalog", exist_ok=True)
    with open(os.path.join("catalog", "policy_schema.json"), "w", encoding="utf-8") as f:
        json.dump(schema, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
