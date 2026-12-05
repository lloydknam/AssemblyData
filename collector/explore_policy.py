"""정책 자료 후보 API가 최신 자료를 주는지 점검한다 (수동 실행, GitHub Actions).

결과는 catalog/policy_explore.json 에 남긴다: 항목 이름, 전체 건수, 날짜 항목별 가장 최근 값, 제목 앞 40자 3건.
본문은 저장하지 않는다. 키는 로그·파일에 남지 않는다.

사용: ASSEMBLY_KEY=... python collector/explore_policy.py
"""
import json, os, re, sys, time

import aggregate as A

CANDIDATES = [
    ("npggiwnfaihlruyso", "국회의원 정책자료실"),
    ("nbqbmccpamsvwebkn", "국회의원 정책 세미나 개최 현황"),
    ("nmfcjtvmajsbhhckf", "국회의원 의정보고서"),
    ("nyapimeoaczouxzhb", "국회입법조사처 세미나·간담회"),
    ("ninnagrlaelvtzfnt", "보도자료"),
    ("nyazvvwaarapcotdp", "국회뉴스ON_발행물 및 보고서"),
    ("ntbzdcigaongnbfxc", "국회뉴스ON_의원 입법안"),
    ("ALLNASPBLM", "국회발간물 통합 API"),
    ("ALLNANETPBLM", "국회도서관 제공 자료 통합 API"),
    ("ALLNARSPBLM", "국회입법조사처 제공 자료 통합 API"),
    ("ALLNAFIPBLM", "국회미래연구원 제공 자료 통합 API"),
    ("ALLNABOPBLM", "국회예산정책처 제공 자료 통합 API"),
    ("NANETPBLMLEGINEW", "최신외국입법정보"),
    ("nzkdlzgoadvnlcubt", "국회도서관 정책연구용역 보고서"),
    ("nxlcxbbkapsrjayur", "국회입법조사처 연구보고서(이슈와 논점)"),
    ("NARSBOOKDATA", "국회입법조사처 연구보고서(외국입법·정책 분석)"),
    ("nakxneqwaouwyagim", "국회예산정책처 정책연구용역"),
    ("ncsrgzrwabonoefxi", "NABO 조세분석 및 연구"),
    ("nijtjlghaowvisahk", "국회입법조사처 정책연구용역자료"),
    ("nlmqzojlayoicbxhw", "국회입법조사처 업무추진비(점검용 대조)"),
]
DATE_KEY = re.compile(r"(DT|DATE|_DAY|일자|YMD)", re.I)
TITLE_KEY = re.compile(r"(TITLE|NAME|_NM|SUBJ|CONF_NM|BOOK|PBLN)", re.I)


def norm_date(v):
    s = A.nz(v)
    m = re.match(r"^(\d{4})[-./]?(\d{2})[-./]?(\d{2})", s)
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else ""


def main():
    if not A.KEY:
        sys.exit("ASSEMBLY_KEY가 없습니다.")
    os.makedirs("catalog", exist_ok=True)
    report = []
    for code, label in CANDIDATES:
        entry = {"code": code, "label": label}
        try:
            extra = {}
            if code == "nbqbmccpamsvwebkn":
                # 필수 인자 HOST_DT: 형식을 몇 가지 시험한다
                for v in ["2026", "20260101", "2026-01-01", "202601"]:
                    try:
                        total, rows = A.call(code, pIndex=1, pSize=100, HOST_DT=v)
                        if total or rows:
                            extra = {"HOST_DT": v}
                            break
                    except Exception as e:
                        entry.setdefault("tried", []).append(f"{v}: {str(e)[:60]}")
                if not extra:
                    raise RuntimeError("HOST_DT 형식을 찾지 못함")
            else:
                total, rows = A.call(code, pIndex=1, pSize=100)
            fields = []
            for r in rows:
                for k in r:
                    if k not in fields:
                        fields.append(k)
            latest = {}
            for r in rows:
                for k in fields:
                    if DATE_KEY.search(k):
                        d = norm_date(r.get(k))
                        if d and d > latest.get(k, ""):
                            latest[k] = d
            titles = []
            tkeys = [k for k in fields if TITLE_KEY.search(k)][:1]
            for r in rows[:3]:
                titles.append({k: A.nz(r.get(k))[:40] for k in tkeys})
            entry.update({"params": extra, "total": total, "fetched": len(rows), "fields": fields,
                          "latest_by_date_field": latest, "sample_titles": titles})
            print(f"{code} {label}: 전체 {total}건, 항목 {fields}, 날짜 {latest}, 인자 {extra}")
            for t in titles:
                print("   예:", t)
        except Exception as e:
            entry["error"] = str(e)[:200]
            print(f"{code} {label}: 실패 {entry['error']}")
        report.append(entry)
        time.sleep(0.4)
    with open(os.path.join("catalog", "policy_explore.json"), "w", encoding="utf-8") as f:
        json.dump({"checked": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST",
                   "results": report}, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
