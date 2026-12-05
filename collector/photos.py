"""의원 사진 썸네일: 열린국회정보 → web/assets/members/<MONA_CD>.webp (240×300)

1) 대상: 현직 의원(data/nwvrqwxyaytdsfvhu.json.gz) + 표결 행렬에 있는 22대 전·현직 의원(data/votes.json.gz)
2) 사진 주소: '국회의원 정보 통합' API(ALLNAMEMBER)의 NAAS_PIC — 의원 코드(NAAS_CD = MONA_CD)로 맞추고,
   코드가 없으면 이름이 전체에서 한 명뿐일 때만 이름으로 맞춘다.
3) 국회 원본은 수천 픽셀·수 MB라 그대로 쓰면 의원 목록 화면이 멈춘다. 한 번 줄여 같은 사이트에 둔다.
   화면의 가장 큰 아바타가 150px 원이라 고해상도 화면까지 고려해 240×300으로 만든다.
4) 이미 만든 썸네일은 원본 주소가 바뀐 경우에만 다시 만든다 (web/assets/members/index.json).

사용: ASSEMBLY_KEY=... python collector/photos.py   (키가 없으면 아무것도 바꾸지 않고 끝낸다)
"""
import gzip, io, json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None  # 국회 원본 중 1억 화소가 넘는 사진도 있다

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "assets" / "members"
INDEX = OUT / "index.json"
BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = {"User-Agent": "Mozilla/5.0 (assemblydata photos)"}
KEY = os.environ.get("ASSEMBLY_KEY", "").strip()
W, H = 240, 300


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
            total = next((h["list_total_count"] for h in blk[0]["head"] if "list_total_count" in h), 0)
            return total, [row for part in blk[1:] for row in part.get("row", [])]
        except Exception as e:  # 키는 메시지에 남기지 않는다
            if attempt == 3:
                raise RuntimeError(str(e).replace(KEY, "***"))
            time.sleep(2 + attempt * 3)


def all_rows(code):
    rows, page = [], 1
    while True:
        total, part = call(code, pIndex=page, pSize=1000)
        rows.extend(part)
        if not part or len(rows) >= total:
            return rows
        page += 1
        time.sleep(0.4)


def nz(v):
    return "" if v in (None, "null", "NULL") else str(v).strip()


def first(r, *keys):
    return next((nz(r.get(k)) for k in keys if nz(r.get(k))), "")


def load_gz(name):
    p = ROOT / "data" / name
    return json.load(gzip.open(p)) if p.exists() else None


def targets():
    """{MONA_CD: 이름} — 현직 + 22대 표결에 나온 전·현직."""
    out = {}
    cur = load_gz("nwvrqwxyaytdsfvhu.json.gz") or {}
    for r in cur.get("rows", []):
        if nz(r.get("MONA_CD")):
            out[nz(r["MONA_CD"])] = nz(r.get("HG_NM"))
    votes = load_gz("votes.json.gz") or {}
    for m in votes.get("members", []):
        if m and m[0]:
            out.setdefault(m[0], m[1] if len(m) > 1 else "")
    return out


def make(item):
    """한 명 처리 → ('made'|'kept'|'failed', code, src)."""
    code, name, src = item
    dst = OUT / f"{code}.webp"
    if index.get(code) == src and dst.exists():
        return "kept", code, src
    try:
        req = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0 assemblydata thumbnailer"})
        raw = urllib.request.urlopen(req, timeout=60).read()
        im = Image.open(io.BytesIO(raw))
        im.draft("RGB", (W * 4, H * 4))  # 큰 JPEG는 디코딩 단계에서 미리 줄임
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((W * 4, H * 4), Image.BILINEAR)  # 거대한 PNG도 먼저 한 번 줄여 메모리 절약
        im = ImageOps.fit(im, (W, H), Image.LANCZOS, centering=(0.5, 0.25))  # 얼굴이 위쪽에 오도록
        im.save(dst, "WEBP", quality=74, method=6)
        return "made", code, src
    except Exception as e:  # 한두 장 실패해도 전체는 계속
        print(f"실패 {name}({code}): {e}", file=sys.stderr)
        return "failed", code, src


if not KEY:
    print("ASSEMBLY_KEY가 없습니다. 사진은 그대로 둡니다.")
    sys.exit(0)

OUT.mkdir(parents=True, exist_ok=True)
index = json.load(open(INDEX)) if INDEX.exists() else {}
want = targets()
print(f"대상 의원 {len(want)}명")

# 사진 주소 (필드명이 바뀌어도 죽지 않게 후보 이름을 여러 개 본다)
by_code, by_name = {}, {}
for r in all_rows("ALLNAMEMBER"):
    pic = first(r, "NAAS_PIC", "NAAS_PIC_URL", "PHOTO")
    if not pic:
        continue
    pic = pic.replace("http://", "https://", 1)
    code, name = first(r, "NAAS_CD", "MONA_CD"), first(r, "NAAS_NM", "HG_NM")
    if code:
        by_code[code] = pic
    if name:
        by_name.setdefault(name, []).append(pic)

todo = []
for code, name in want.items():
    pic = by_code.get(code) or (by_name[name][0] if len(by_name.get(name, [])) == 1 else None)
    if pic:
        todo.append((code, name, pic))
print(f"사진 주소 찾음 {len(todo)}명 / 못 찾음 {len(want) - len(todo)}명")
if not todo:  # API가 비정상이면 기존 사진을 지우지 않고 끝낸다
    print("사진 주소를 하나도 찾지 못했습니다. 기존 사진을 그대로 둡니다.")
    sys.exit(0)

count = {"made": 0, "kept": 0, "failed": 0}
with ThreadPoolExecutor(max_workers=12) as ex:
    for status, code, src in ex.map(make, todo):
        count[status] += 1
        if status != "failed":
            index[code] = src

# 22대 의원이 아닌 사람의 썸네일 정리
for f in OUT.glob("*.webp"):
    if f.stem not in want:
        f.unlink()
        index.pop(f.stem, None)
# 예전 .jpg 방식 파일이 남아 있으면 정리 (화면은 .webp만 읽음)
for f in OUT.glob("*.jpg"):
    f.unlink()

json.dump(dict(sorted(index.items())), open(INDEX, "w"), ensure_ascii=False, indent=0)
total = sum(f.stat().st_size for f in OUT.glob("*.webp"))
print(f"썸네일 새로 {count['made']} · 유지 {count['kept']} · 실패 {count['failed']} · 전체 {total / 1024:.0f} KB")
