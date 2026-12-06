"""정책자료 포스터 원본을 내려받아 작은 WebP 썸네일로 저장한다."""
import gzip, json, os, re, time, urllib.request, io
from PIL import Image, ImageOps

MAP = "data/poster_map.json.gz"
POLICY = "data/policy.json.gz"
OUT = "web/assets/posters"
UA = {"User-Agent": "Mozilla/5.0 (compatible; AssemblyData/1.0)"}

def poster_url(row, mapping):
    m = re.search(r"control_no=(PAMP\d{10,})", row.get("url", ""))
    if not m or not row.get("url", "").startswith("https://ampos.nanet.go.kr"):
        return None, None
    key = m.group(1)
    url = mapping.get(key)
    if not url:
        digits = key[4:]
        url = f"https://ampos.nanet.go.kr:7443/repo-link/apos/COVER/DLIB/PAMP/{digits[:4]}/{digits[4:8]}/{key}/{key}.jpg"
    return key, url

def main():
    os.makedirs(OUT, exist_ok=True)
    with gzip.open(MAP, "rt", encoding="utf-8") as f:
        mapping = json.load(f).get("map", {})
    with gzip.open(POLICY, "rt", encoding="utf-8") as f:
        rows = json.load(f).get("rows", [])
    targets = {}
    for row in rows:
        key, url = poster_url(row, mapping)
        if key and url:
            targets[key] = url
    made = skipped = failed = 0
    for key, url in targets.items():
        path = os.path.join(OUT, key + ".webp")
        if os.path.exists(path) and os.path.getsize(path) > 500:
            skipped += 1
            continue
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=20) as response:
                raw = response.read(12 * 1024 * 1024 + 1)
            if len(raw) > 12 * 1024 * 1024:
                raise ValueError("원본 파일이 너무 큼")
            im = Image.open(io.BytesIO(raw))
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((320, 420), Image.Resampling.LANCZOS)
            im.save(path, "WEBP", quality=72, method=6)
            made += 1
            time.sleep(0.15)
        except Exception as exc:
            failed += 1
            print(f"SKIP {key}: {type(exc).__name__}: {exc}")
    print(f"포스터 썸네일: 생성 {made}, 기존 {skipped}, 실패 {failed}, 대상 {len(targets)}")

if __name__ == "__main__":
    main()
