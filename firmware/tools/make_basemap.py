#!/usr/bin/env python3
"""OpenStreetMap のデータ（Overpass API の JSON）を、StopWatch のレーダーの下に敷く地図に変換する。

使い方（PCで。ネットにつながる所で1回だけ）:
  python firmware/tools/make_basemap.py fetch  > osm_raw.json      # 会場まわりを Overpass から取る
  python firmware/tools/make_basemap.py build osm_raw.json          # data/basemap.json を作る

- 座標は data/venue.json の geo（地図座標(0,0)の緯度経度）と northDeg で、venue と同じ地図座標（m）に直す。
- 出典: © OpenStreetMap contributors。データのライセンスは ODbL 1.0（data/basemap.json もODbL）。
- 公式の会場マップは使っていない（AGENTS.md: 公式マップ画像はリポジトリに含めない）。
"""
import json, math, os, sys, urllib.parse, urllib.request

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
VENUE = os.path.join(ROOT, "data", "venue.json")
OUT = os.path.join(ROOT, "data", "basemap.json")
RADIUS_M = 1500  # 地図座標(0,0)からこの範囲の正方形を取る（800mレンジの端まで埋まるように）

QUERY = """[out:json][timeout:60];
(
  way["building"]({s},{w},{n},{e});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|pedestrian|footway|living_street|motorway_link|trunk_link|primary_link|secondary_link)$"]({s},{w},{n},{e});
  way["railway"~"^(rail|light_rail|monorail)$"]({s},{w},{n},{e});
  way["natural"~"^(water|coastline|beach)$"]({s},{w},{n},{e});
  way["waterway"]({s},{w},{n},{e});
  way["leisure"~"^(park|garden|pitch|stadium)$"]({s},{w},{n},{e});
  way["landuse"~"^(grass|forest)$"]({s},{w},{n},{e});
  way["amenity"="parking"]({s},{w},{n},{e});
);
out geom;"""


def load_venue():
    with open(VENUE, encoding="utf-8") as f:
        v = json.load(f)
    g = v.get("geo") or {}
    if "lat0" not in g:
        sys.exit("data/venue.json に geo（lat0, lng0）がない")
    return g["lat0"], g["lng0"], float(v.get("northDeg", 0))


def bbox(lat0, lng0):
    # 地図座標の原点を中心に、回転しても足りるよう半径×√2の緯度経度範囲
    r = RADIUS_M * 1.42
    dlat = r / 111320.0
    dlng = r / (111320.0 * math.cos(math.radians(lat0)))
    return lat0 - dlat, lng0 - dlng, lat0 + dlat, lng0 + dlng


def fetch():
    lat0, lng0, _ = load_venue()
    s, w, n, e = bbox(lat0, lng0)
    q = QUERY.format(s=f"{s:.6f}", w=f"{w:.6f}", n=f"{n:.6f}", e=f"{e:.6f}")
    data = urllib.parse.urlencode({"data": q}).encode()
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=data,
                                 headers={"User-Agent": "autosalon-radar-basemap/1"})
    with urllib.request.urlopen(req, timeout=120) as r:
        sys.stdout.write(r.read().decode("utf-8"))


def to_map(lat, lng, lat0, lng0, north):
    # ファーム（main.cpp の GPS 換算）と同じ式: 真北基準 → 地図基準に -northDeg 回す
    dy_n = (lat - lat0) * 111320.0
    dx_e = (lng - lng0) * 111320.0 * math.cos(math.radians(lat0))
    a = math.radians(-north)
    mx = dx_e * math.cos(a) - (-dy_n) * math.sin(a)
    my = dx_e * math.sin(a) + (-dy_n) * math.cos(a)
    return mx, my


def simplify(pts, tol):
    # Douglas-Peucker
    if len(pts) < 3:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    dx, dy = x1 - x0, y1 - y0
    L = math.hypot(dx, dy)
    best, bi = -1, 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        d = abs(dy * (px - x0) - dx * (py - y0)) / L if L > 1e-9 else math.hypot(px - x0, py - y0)
        if d > best:
            best, bi = d, i
    if best <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[: bi + 1], tol)[:-1] + simplify(pts[bi:], tol)


def layer_of(tags):
    if "building" in tags:
        return "building"
    if tags.get("railway"):
        return "rail"
    if tags.get("natural") in ("water", "coastline") or "waterway" in tags:
        return "water"
    if tags.get("natural") == "beach":
        return "park"
    if tags.get("leisure") or tags.get("landuse"):
        return "park"
    if tags.get("amenity") == "parking":
        return "parking"
    h = tags.get("highway", "")
    if h in ("motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link", "secondary_link"):
        return "road_major"
    if h in ("footway", "pedestrian", "living_street"):
        return "path"
    if h:
        return "road"
    return None


def build(raw_path):
    lat0, lng0, north = load_venue()
    with open(raw_path, encoding="utf-8") as f:
        raw = json.load(f)
    layers = {}
    for el in raw.get("elements", []):
        if el.get("type") != "way" or "geometry" not in el:
            continue
        lay = layer_of(el.get("tags", {}))
        if not lay:
            continue
        pts = [to_map(p["lat"], p["lon"], lat0, lng0, north) for p in el["geometry"]]
        lim = RADIUS_M + 200
        if all(abs(x) > lim or abs(y) > lim for x, y in pts):
            continue
        pts = simplify(pts, 1.0 if lay == "building" else 1.5)
        if len(pts) < 2:
            continue
        flat = []
        for x, y in pts:
            flat += [round(x), round(y)]
        layers.setdefault(lay, []).append(flat)
    out = {
        "version": 1,
        "unit": "m",
        "source": "© OpenStreetMap contributors",
        "license": "ODbL 1.0 (https://opendatacommons.org/licenses/odbl/)",
        "note": "OpenStreetMap の建物・道路・鉄道・水辺を data/venue.json と同じ地図座標（m）に変換したもの。firmware/tools/make_basemap.py で作る。公式の会場マップではない。",
        "northDeg": north,
        "geo": {"lat0": lat0, "lng0": lng0},
        "layers": layers,
    }
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    n = sum(len(v) for v in layers.values())
    print(f"{OUT}: {n} 本（" + ", ".join(f"{k} {len(v)}" for k, v in sorted(layers.items())) + f"）、{os.path.getsize(OUT)} バイト")


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "fetch":
        fetch()
    elif len(sys.argv) >= 3 and sys.argv[1] == "build":
        build(sys.argv[2])
    else:
        sys.exit(__doc__)
