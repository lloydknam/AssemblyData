"""정책자료 상세 페이지에 있는 포스터(썸네일) 이미지 위치를 점검한다 (수동 실행, GitHub Actions).

- 먼저 robots.txt를 읽고, 상세 페이지 경로가 허용되지 않으면 아무것도 받지 않고 끝낸다.
- 정책세미나 상세 페이지 3건만 열어 <img>·og:image 주소의 모양만 기록한다. 페이지 본문은 저장하지 않는다.
- 결과는 catalog/poster_probe.json 에 남긴다.

사용: python3 collector/poster_probe.py
"""
import gzip, json, os, re, time, urllib.request, urllib.robotparser
from urllib.parse import urljoin

UA = "Mozilla/5.0 (compatible; AssemblyTerminalBot/1.0; +https://lloydknam.github.io/AssemblyData/)"
HOST = "https://ampos.nanet.go.kr"
N = 3


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode("utf-8", "replace")


def main():
    report = {"checked": time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600)) + " KST"}
    rp = urllib.robotparser.RobotFileParser()
    try:
        status, txt = get(HOST + "/robots.txt")
        report["robots_status"] = status
        rp.parse(txt.splitlines())
        report["robots_head"] = [l for l in txt.splitlines() if l.strip()][:20]
    except Exception as e:
        report["robots_error"] = str(e)[:200]
        rp = None
    d = json.load(gzip.open("data/policy.json.gz"))
    urls = [r["url"] for r in d["rows"] if r["kind"] == "정책세미나" and r["url"]][:N]
    allowed = rp is not None and all(rp.can_fetch(UA, u) for u in urls)
    report["allowed_by_robots"] = allowed
    report["pages"] = []
    if allowed:
        for u in urls:
            time.sleep(2)
            try:
                status, html = get(u)
                imgs = re.findall(r'<img[^>]+src=["\']([^"\']+)["\']', html, re.I)
                og = re.findall(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)', html, re.I)
                report["pages"].append({"path": u.replace(HOST, ""), "status": status,
                                        "img_src": [i[:160] for i in imgs[:15]], "og_image": [o[:160] for o in og[:2]]})
            except Exception as e:
                report["pages"].append({"path": u.replace(HOST, ""), "error": str(e)[:200]})
    else:
        report["note"] = "robots.txt가 이 경로를 허용하지 않거나 읽지 못해 페이지를 열지 않았습니다."
    os.makedirs("catalog", exist_ok=True)
    with open(os.path.join("catalog", "poster_probe.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in report.items() if k != "robots_head"}, ensure_ascii=False, indent=1))
    print("robots_head:", report.get("robots_head"))


if __name__ == "__main__":
    main()
