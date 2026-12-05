"""정책자료 상세 페이지에서 표지(포스터) 이미지 주소를 찾아 data/poster_map.json.gz 에 적는다 (매일, GitHub Actions).

- 최신 자료부터, 아직 적지 않은 자료만 하루 POSTER_MAX 건(기본 400)까지 연다. 요청 사이 1.5초.
- robots.txt가 상세 경로를 막으면 아무것도 열지 않는다.
- 이미지는 받아 저장하지 않는다. 표지 주소 문자열만 기록한다. 주소가 없으면 빈 값("")으로 적어 다시 열지 않는다.
- 네트워크 오류 난 자료는 적지 않아서 다음 날 다시 시도한다. 연속 20건 오류면 그날은 멈춘다.
"""
import gzip, json, os, re, time, urllib.request, urllib.robotparser
from urllib.parse import urljoin

UA = "Mozilla/5.0 (compatible; AssemblyTerminalBot/1.0; +https://lloydknam.github.io/AssemblyData/)"
HOST = "https://ampos.nanet.go.kr"
MAX = int(os.environ.get("POSTER_MAX", "400"))
DELAY = 1.5
BUDGET_SEC = 30 * 60   # 워크플로 제한(45분) 전에 끝내려고 이 시간이 지나면 멈춘다
SAVE_EVERY = 20
OUT = os.path.join("data", "poster_map.json.gz")
CTL = re.compile(r"control_no=(PAMP\d+)")
IMG = re.compile(r"""<img[^>]+src=["']([^"']+)["']""", re.I)
RELATED = "관련 정책세미나"


def ctl(url):
    m = CTL.search(url or "")
    return m.group(1) if m else ""


def pick(html, page_url, key):
    """상세 페이지의 표지 이미지 주소. 관련 자료 목록 앞부분에서만 고르고, 자료 번호가 든 것을 먼저 쓴다."""
    head = html.split(RELATED, 1)[0]
    srcs = [urljoin(page_url, s) for s in IMG.findall(head)]
    cov = [s for s in srcs if "/repo-link/apos/COVER/" in s]
    own = [s for s in cov if key in s]
    return (own or cov or [""])[0]


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode("utf-8", "replace")


def load_map():
    """표지를 찾은 자료만 남긴다. 빈 값은 다음에 다시 연다."""
    if os.path.exists(OUT):
        m = json.load(gzip.open(OUT)).get("map", {})
        return {k: v for k, v in m.items() if v}
    return {}


def save(m):
    doc = {"map": m, "checked": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST",
           "total": len(m), "with_cover": sum(1 for v in m.values() if v)}
    with gzip.open(OUT, "wt", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False)
    return doc


def main():
    t0 = time.time()
    rp = urllib.robotparser.RobotFileParser()
    try:
        _, txt = get(HOST + "/robots.txt")
        rp.parse(txt.splitlines())
    except Exception as e:
        print("robots.txt 읽기 실패, 오늘은 열지 않습니다:", str(e)[:120])
        return
    if not rp.can_fetch(UA, HOST + "/materialSeminarDetail.do"):
        print("robots.txt가 상세 경로를 허용하지 않습니다. 열지 않습니다.")
        return
    m = load_map()
    data = json.load(gzip.open("data/policy.json.gz"))
    rows = [r for r in data["rows"] if r.get("url", "").startswith(HOST)]
    rows.sort(key=lambda r: re.sub(r"[.\-/]", "-", r.get("date") or ""), reverse=True)
    todo, seen = [], set()
    for r in rows:
        k = ctl(r["url"])
        if not k or k in m or k in seen:
            continue
        seen.add(k)
        todo.append((k, r["url"]))
        if len(todo) >= MAX:
            break
    print(f"이번 실행 대상 {len(todo)}건 (이미 적은 {len(m)}건)")
    done = found = errors = streak = debug = 0
    for k, u in todo:
        if time.time() - t0 > BUDGET_SEC:
            print("시간 예산을 넘어 여기서 멈춥니다. 나머지는 다음 날.")
            break
        time.sleep(DELAY)
        try:
            _, html = get(u)
            cov = pick(html, u, k)
            streak = 0
            if debug < 2:
                debug += 1
                head = html.split(RELATED, 1)[0]
                print(f"[점검] {k} 길이 {len(html)} · COVER 글자 {html.count('/repo-link/apos/COVER/')} · 관련 목록 위치 {html.find(RELATED)} · 머리 부분 img {len(IMG.findall(head))}개")
                for src in IMG.findall(head)[:8]:
                    print("   img:", src[:140])
                print("   고른 표지:", cov[:140])
        except Exception as e:
            errors += 1
            streak += 1
            if errors <= 3:
                print("오류:", k, str(e)[:120])
            if streak >= 20:
                print("연속 오류 20건, 오늘은 멈춥니다.")
                break
            continue
        m[k] = cov
        done += 1
        found += bool(cov)
        if done % SAVE_EVERY == 0:
            save(m)
    doc = save(m)
    print(f"이번에 연 {done}건, 표지 찾음 {found}건, 오류 {errors}건 · 누계 {doc['total']}건 중 표지 {doc['with_cover']}건")


if __name__ == "__main__":
    main()
