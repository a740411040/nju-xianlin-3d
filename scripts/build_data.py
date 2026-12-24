import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw" / "osm_xianlin.json"
OUT = ROOT / "public" / "data" / "campus.json"

LON0, LAT0 = 118.9532, 32.1198
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110574.0

data = json.loads(RAW.read_text(encoding="utf-8"))
els = data["elements"]
nodes = {e["id"]: (e["lon"], e["lat"]) for e in els if e["type"] == "node"}
ways = {e["id"]: e for e in els if e["type"] == "way"}
rels = [e for e in els if e["type"] == "relation"]


def to_xz(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KY)


def way_pts(w):
    return [to_xz(*nodes[n]) for n in w.get("nodes", []) if n in nodes]


def clean_ring(pts):
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.2:
            out.append(p)
    if len(out) > 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 0.5:
        out.pop()
    return out


def signed_area(poly):
    a = 0.0
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        a += x1 * z2 - x2 * z1
    return 0.5 * a


def ring_area(poly):
    return abs(signed_area(poly))


def pip(x, z, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def centroid(poly):
    if not poly:
        return (0.0, 0.0)
    return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))


def bbox_of(polys):
    pts = [p for poly in polys for p in poly]
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return (min(xs), min(zs), max(xs), max(zs))


def assemble_rings(member_ways):
    segs = []
    for w in member_ways:
        pts = clean_ring(way_pts(w))
        if len(pts) >= 3:
            segs.append(pts)
    rings = []
    used = set()
    for i, s in enumerate(segs):
        if i in used:
            continue
        ring = list(s)
        used.add(i)
        changed = True
        while changed:
            changed = False
            if math.hypot(ring[0][0] - ring[-1][0], ring[0][1] - ring[-1][1]) < 0.5:
                break
            end = ring[-1]
            best = None
            best_d = 3.0
            for j, s2 in enumerate(segs):
                if j in used:
                    continue
                for cand, rev in ((s2, False), (list(reversed(s2)), True)):
                    d = math.hypot(end[0] - cand[0][0], end[1] - cand[0][1])
                    if d < best_d:
                        best = (j, cand, rev, d)
                        best_d = d
            if best is not None:
                j, cand, rev, d = best
                if d < 0.5:
                    ring.extend(cand[1:])
                else:
                    ring.append(((end[0] + cand[0][0]) / 2, (end[1] + cand[0][1]) / 2))
                    ring.extend(cand)
                used.add(j)
                changed = True
            else:
                break
        ring = clean_ring(ring)
        if len(ring) >= 3 and ring_area(ring) > 4:
            rings.append(ring)
    return rings


# Campus boundary: reliable south/west/northwest perimeter from OSM way 89910837,
# plus east boundary parallel to Yuanhua Road (way 89911078) west curb.
perim_way = clean_ring(way_pts(ways[89910837]))
yh_pts = clean_ring(way_pts(ways[89911078]))  # ordered from SE (771,-771 north_y) to N
# Convert yh_pts to north_y ascending order (south -> north)
yh_sorted = sorted(yh_pts, key=lambda p: p[1])  # note p[1] is z (south positive)


def yh_x_at_z(z):
    pts = sorted(yh_pts, key=lambda p: p[1])
    for i in range(len(pts) - 1):
        (x1, z1), (x2, z2) = pts[i], pts[i + 1]
        if (z1 - z) * (z2 - z) <= 0 and abs(z2 - z1) > 1e-6:
            t = (z - z1) / (z2 - z1)
            return x1 + (x2 - x1) * t
    return pts[0][0] if abs(z - pts[0][1]) < abs(z - pts[-1][1]) else pts[-1][0]


# South edge points follow Xianlin Avenue north curb (converted from earlier verified points)
south_ny = [
    (-274.0, -910.0),
    (-253.5, -928.9),
    (-48.4, -894.4),
    (74.0, -874.2),
    (159.7, -860.5),
    (222.0, -848.6),
    (321.8, -836.5),
    (442.6, -823.3),
    (547.9, -795.8),
]
south_xz = [(x, -ny) for x, ny in south_ny]
se_corner = (yh_x_at_z(735.0) - 28.0, 735.0)
boundary_xz = list(south_xz) + [se_corner]
for z in [650, 500, 350, 200, 50, -100, -250, -400, -550, -700, -820]:
    boundary_xz.append((yh_x_at_z(z) - 28.0, float(z)))
boundary_xz.append((yh_x_at_z(-913.9) - 28.0, -913.9))
boundary_xz += [
    (205.9, -913.9),
    (66.6, -918.4),
    (-35.0, -860.0),
    (-130.0, -815.0),
    (-216.0, -805.0),
    (-273.1, -798.1),
    (-375.0, -800.3),
    (-481.3, -788.6),
    (-570.5, -781.1),
    (-681.4, -769.9),
    (-688.1, -683.1),
    (-701.2, -523.1),
    (-704.3, -397.6),
    (-701.7, -335.6),
    (-695.8, -277.7),
    (-679.1, -167.5),
    (-659.7, -64.1),
    (-645.2, -3.6),
    (-641.3, 11.0),
    (-635.4, 27.5),
    (-593.6, 144.2),
    (-490.1, 392.7),
    (-487.8, 398.1),
    (-274.9, 910.2),
]
boundary_xz = clean_ring(boundary_xz)
if signed_area(boundary_xz) < 0:
    boundary_xz.reverse()

print(f"Clean campus boundary: {len(boundary_xz)} vertices, area={ring_area(boundary_xz)/1e6:.3f} km^2")


def in_boundary(x, z, margin=0.0):
    return pip(x, z, boundary_xz)


# ---------------- Terrain height function ----------------
def smoothstep(a, b, t):
    t = max(0.0, min(1.0, (t - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def gauss(x, z, cx, cz, rx, rz, rot=0.0):
    dx, dz = x - cx, z - cz
    c, s = math.cos(rot), math.sin(rot)
    u = dx * c + dz * s
    v = -dx * s + dz * c
    return math.exp(-0.5 * ((u / rx) ** 2 + (v / rz) ** 2))


OBS_X, OBS_Z = 225.6, -478.6

def terrain_h(x, z):
    # gentle rolling plain
    h = 0.9 * math.sin(x * 0.0042 + 0.7) * math.cos(z * 0.0038 - 0.3) + 0.5 * math.sin((x + z) * 0.007)
    # Nanyong Mountain ridge (NE-center)
    h += 54.0 * gauss(x, z, 292.0, -492.0, 180.0, 250.0, -0.25)
    h += 18.0 * gauss(x, z, 355.0, -645.0, 130.0, 150.0, 0.3)
    h += 10.0 * gauss(x, z, 175.0, -365.0, 110.0, 100.0, -0.4)
    # Meiling hill (west-center)
    h += 24.0 * gauss(x, z, -92.0, -66.0, 78.0, 105.0, -0.35)
    h += 9.0 * gauss(x, z, -130.0, -110.0, 60.0, 65.0, 0.2)
    # Subtle suppression inside dense flat southern teaching zone
    south_flat = math.exp(-0.5 * (((x - 150.0) / 420.0) ** 2 + ((z - 650.0) / 260.0) ** 2))
    h *= (1.0 - 0.85 * south_flat)
    # Surrounding outer hills (context, outside campus)
    h += 62.0 * gauss(x, z, -1280.0, 120.0, 260.0, 380.0, 0.1)   # Yangshan west
    h += 55.0 * gauss(x, z, 980.0, 1320.0, 320.0, 220.0, 0.2)    # Guishan SE
    h += 70.0 * gauss(x, z, 1750.0, 1650.0, 380.0, 260.0, -0.2)
    h += 42.0 * gauss(x, z, 420.0, -1280.0, 360.0, 200.0, 0.0)
    # Level terrace for observatory on Nanyong slope
    d_obs = math.hypot((x - OBS_X) / 34.0, (z - OBS_Z) / 29.0)
    if d_obs < 1.6:
        w_obs = 1.0 - smoothstep(0.5, 1.6, d_obs)
        obs_h = 37.5
        h = h * (1.0 - w_obs) + obs_h * w_obs
    return round(h, 2)


# Height grid (x from -1550 to 1550, z from -1500 to 1500, step 25m)
GX0, GX1, GZ0, GZ1, GSTEP = -1550, 1550, -1500, 1500, 25
NX = (GX1 - GX0) // GSTEP + 1
NZ = (GZ1 - GZ0) // GSTEP + 1
grid = []
for j in range(NZ):
    z = GZ0 + j * GSTEP
    row = []
    for i in range(NX):
        x = GX0 + i * GSTEP
        row.append(terrain_h(x, z))
    grid.append(row)


# ---------------- Buildings ----------------
# Landmarks we model by hand (OSM ids excluded from generic extrusions)
HAND_WAY_IDS = {
    99814435, 1584012239,          # Jingwen activity center
    99814425, 187971157, 187971155, 448965349,  # Fang Zhaozhou gym blocks
    188142630, 448907852,          # Zuodijiang observatory & overlapping cylindrical tower
    99814426,                      # History museum (Shen Xiaoping)
    350502475, 388029846,          # International conference center + art museum (Xingyun)
    99814434,                      # Students' 4th/5th/6th Canteen (四五六食堂)
    187956616,                     # Swimming Pool (游泳馆)
    187478946,                     # Yangzhou Building / Admin North (行政北楼)
    194504452, 194504460,          # South Gate flanking 1-story wings (误标缺层数，原被挤成5层)
}
HAND_REL_IDS = {14737621}          # Duxia Library

member_way_owner = {}
rel_buildings_raw = []
for r in rels:
    if "building" not in r.get("tags", {}):
        continue
    outer_ways = [ways[m["ref"]] for m in r.get("members", []) if m["type"] == "way" and m.get("role") in ("outer", "") and m["ref"] in ways]
    inner_ways = [ways[m["ref"]] for m in r.get("members", []) if m["type"] == "way" and m.get("role") == "inner" and m["ref"] in ways]
    outers = assemble_rings(outer_ways)
    inners = assemble_rings(inner_ways)
    if not outers:
        continue
    all_pts = [p for o in outers for p in o]
    cx, cz = centroid(all_pts)
    if not in_boundary(cx, cz):
        continue
    rel_buildings_raw.append((r, outers, inners))
    for m in r.get("members", []):
        if m["type"] == "way":
            member_way_owner[m["ref"]] = r["id"]

# Map inners to containing outer
def group_inners(outer, inners):
    oc = centroid(outer)
    return [inn for inn in inners if pip(oc[0], oc[1], outer) and pip(centroid(inn)[0], centroid(inn)[1], outer)]


def parse_levels(tags, default_area):
    raw = tags.get("building:levels")
    if raw:
        vals = []
        for part in str(raw).replace(";", " ").split():
            try:
                vals.append(float(part))
            except ValueError:
                pass
        if vals:
            return max(1.0, max(vals))
    btype = tags.get("building", "yes")
    if btype == "dormitory":
        return 6.0
    if btype == "university":
        return 5.0
    if btype in ("pavilion", "roof", "shed", "garage"):
        return 1.0
    if default_area > 2600:
        return 5.0
    if default_area > 1100:
        return 4.0
    return 3.0


SKIP_BTYPE = {"roof", "garage", "shed", "carport", "service", "construction"}

raw_buildings = []  # dicts: outer, inners, tags, id, source

for r, outers, inners in rel_buildings_raw:
    if r["id"] in HAND_REL_IDS:
        continue
    btype = r.get("tags", {}).get("building", "yes")
    for outer in outers:
        area = ring_area(outer)
        if area < 35:
            continue
        # check center in boundary
        cx, cz = centroid(outer)
        if not in_boundary(cx, cz):
            continue
        inns = [inn for inn in inners if pip(centroid(inn)[0], centroid(inn)[1], outer)]
        raw_buildings.append({"id": f"r{r['id']}", "outer": outer, "inners": inns, "tags": r["tags"]})

for w in ways.values():
    t = w.get("tags", {})
    if "building" not in t or w["id"] in member_way_owner or w["id"] in HAND_WAY_IDS:
        continue
    btype = t.get("building", "yes")
    if btype in SKIP_BTYPE:
        continue
    pts = clean_ring(way_pts(w))
    if len(pts) < 3:
        continue
    area = ring_area(pts)
    if area < 60:
        continue
    cx, cz = centroid(pts)
    if not in_boundary(cx, cz):
        continue
    nm = t.get("name", "")
    if any(k in nm for k in ["快递自提柜", "垃圾"]) or ("快递" in nm and area < 300):
        continue
    # Skip standalone ways already covered by a building relation outer footprint
    skip = False
    for r, outers, inners in rel_buildings_raw:
        for outer in outers:
            if pip(cx, cz, outer) and ring_area(outer) >= area * 0.55:
                skip = True
                break
        if skip:
            break
    if skip:
        continue
    raw_buildings.append({"id": f"w{w['id']}", "outer": pts, "inners": [], "tags": t})

# De-duplicate overlapping standalone ways: if center of smaller lies well inside larger, drop smaller
kept = []
# sort larger first
raw_buildings.sort(key=lambda b: -ring_area(b["outer"]))
for b in raw_buildings:
    cx, cz = centroid(b["outer"])
    area = ring_area(b["outer"])
    dup = False
    for k in kept:
        if ring_area(k["outer"]) < area:
            continue
        if pip(cx, cz, k["outer"]) and not b["tags"].get("name"):
            # overlapping unnamed part inside a bigger footprint
            dup = True
            break
    if not dup:
        kept.append(b)


def floor_height(tags):
    bt = tags.get("building", "yes")
    nm = tags.get("name", "")
    if bt == "dormitory" or "宿舍" in nm or "公寓" in nm:
        return 3.15
    if "餐厅" in nm or "食堂" in nm:
        return 4.1
    if bt == "university":
        return 3.85
    return 3.65


def height_for(b):
    t = b["tags"]
    area = ring_area(b["outer"])
    lv = parse_levels(t, area)
    fh = floor_height(t)
    h = lv * fh
    bt = t.get("building", "yes")
    if bt in ("pavilion",):
        h = min(h, 4.5)
    # gentle variation for unnamed teaching blocks only
    b["levels"] = lv
    return round(h, 2)


buildings_out = []
occupied_polys = []  # for tree avoidance
for b in kept:
    t = b["tags"]
    h = height_for(b)
    all_pts = [p for poly in [b["outer"]] + b["inners"] for p in poly]
    cx, cz = centroid(b["outer"])
    xs = [p[0] for p in b["outer"]]
    zs = [p[1] for p in b["outer"]]
    # base elevation = average of ground under perimeter, with foundation extending down
    perim_h = [terrain_h(x, z) for x, z in b["outer"]]
    ground_base = sum(perim_h) / len(perim_h)
    min_ground = min(perim_h)
    y_base = max(ground_base, min_ground + 0.3)
    y_bottom = min_ground - 1.5

    bt = t.get("building", "yes")
    nm = t.get("name", "")
    category = "teaching"
    if bt == "dormitory" or "宿舍" in nm or "公寓" in nm:
        category = "dorm"
    elif "餐厅" in nm or "食堂" in nm or bt in ("commercial", "retail"):
        category = "dining"
    elif t.get("amenity") == "library" or "图书馆" in nm:
        category = "landmark"
    elif "体育" in nm or "馆" in nm or "剧场" in nm or "会堂" in nm:
        category = "venue"
    elif bt in ("yes", "university"):
        category = "teaching"
    elif area_is_small := (ring_area(b["outer"]) < 260 and b["levels"] <= 2):
        category = "service"

    buildings_out.append({
        "id": b["id"],
        "name": nm,
        "levels": b["levels"],
        "height": h,
        "yBase": round(y_base, 2),
        "yBottom": round(y_bottom, 2),
        "category": category,
        "outer": [[round(x, 2), round(z, 2)] for x, z in b["outer"]],
        "inners": [[[round(x, 2), round(z, 2)] for x, z in inn] for inn in b["inners"]],
    })
    occupied_polys.append(b["outer"])


# ---------------- Roads ----------------
HW_WIDTH = {
    "motorway": 22, "motorway_link": 14, "primary": 26, "primary_link": 16,
    "secondary": 20, "tertiary": 14, "residential": 9.5, "living_street": 8,
    "unclassified": 9, "service": 6, "pedestrian": 7, "footway": 3.2,
    "path": 2.6, "cycleway": 3.5, "steps": 4.0, "track": 4.0, "proposed": 8,
}
roads_out = []
seen_road_keys = set()
for w in ways.values():
    t = w.get("tags", {})
    hw = t.get("highway")
    if not hw or hw in ("construction", "bus_stop", "platform"):
        continue
    if t.get("area") == "yes":
        continue
    if t.get("location") == "underground" or t.get("tunnel") == "yes":
        continue
    pts = clean_ring(way_pts(w))
    if len(pts) < 2:
        continue
    # Clip/filter: keep way if any point within campus expanded by 120m
    cx, cz = centroid(pts)
    bx0, bz0, bx1, bz1 = bbox_of([boundary_xz])
    near = (-40 < cx < 760) or (bx0 - 130 < cx < bx1 + 130 and bz0 - 130 < cz < bz1 + 130)
    # Better: check any point inside expanded bbox
    near = any(bx0 - 110 <= x <= bx1 + 110 and bz0 - 110 <= z <= bz1 + 110 for x, z in pts)
    if not near:
        continue
    w_m = HW_WIDTH.get(hw, 6.0)
    key = (w["id"],)
    roads_out.append({
        "id": w["id"],
        "type": hw,
        "width": w_m,
        "name": t.get("name", ""),
        "bridge": t.get("bridge") in ("yes", "viaduct"),
        "pts": [[round(x, 2), round(z, 2)] for x, z in pts],
    })


# ---------------- Areas: water, landuse, leisure, plazas, pitches, tracks ----------------
def collect_areas(pred):
    out = []
    used_way_ids = set()
    # relations multipolygon
    for r in rels:
        t = r.get("tags", {})
        if t.get("type") != "multipolygon" or not pred(t):
            continue
        ow = [ways[m["ref"]] for m in r.get("members", []) if m["type"] == "way" and m.get("role") in ("outer", "") and m["ref"] in ways]
        iw = [ways[m["ref"]] for m in r.get("members", []) if m["type"] == "way" and m.get("role") == "inner" and m["ref"] in ways]
        outers = assemble_rings(ow)
        inners = assemble_rings(iw)
        for m in r.get("members", []):
            if m["type"] == "way":
                used_way_ids.add(m["ref"])
        merged_t = dict(t)
        for m in r.get("members", []):
            if m["type"] == "way" and m.get("role") in ("outer", "") and m["ref"] in ways:
                for k, v in ways[m["ref"]].get("tags", {}).items():
                    merged_t.setdefault(k, v)
        for outer in outers:
            inns = [inn for inn in inners if pip(centroid(inn)[0], centroid(inn)[1], outer)]
            out.append((outer, inns, merged_t))
    for w in ways.values():
        if w["id"] in used_way_ids:
            continue
        t = w.get("tags", {})
        if not pred(t):
            continue
        ns = w.get("nodes", [])
        closed = len(ns) > 3 and ns[0] == ns[-1]
        if not closed and t.get("area") != "yes":
            continue
        pts = clean_ring(way_pts(w))
        if len(pts) < 3 or ring_area(pts) < 20:
            continue
        out.append((pts, [], t))
    return out


def near_campus(poly):
    cx, cz = centroid(poly)
    bx0, bz0, bx1, bz1 = bbox_of([boundary_xz])
    return (bx0 - 120 < cx < bx1 + 120) and (bz0 - 120 < cz < bz1 + 120)


waters = []
for outer, inns, t in collect_areas(lambda t: t.get("natural") == "water" and t.get("water") != "swimming_pool" or t.get("landuse") == "reservoir"):
    if not near_campus(outer):
        continue
    waters.append({
        "name": t.get("name", ""),
        "kind": t.get("water", "lake"),
        "outer": [[round(x, 2), round(z, 2)] for x, z in outer],
        "inners": [[[round(x, 2), round(z, 2)] for x, z in inn] for inn in inns],
    })

# Streams / waterways ribbons
waterways_out = []
for w in ways.values():
    t = w.get("tags", {})
    if t.get("waterway") in ("stream", "river", "canal", "ditch") and w.get("nodes"):
        pts = clean_ring(way_pts(w))
        if len(pts) >= 2 and near_campus(pts):
            waterways_out.append({
                "type": t.get("waterway"),
                "width": 5.0 if t.get("waterway") in ("river", "canal") else 3.2,
                "pts": [[round(x, 2), round(z, 2)] for x, z in pts],
            })

greens = []
for outer, inns, t in collect_areas(lambda t: t.get("landuse") in ("grass", "forest", "meadow", "recreation_ground", "flowerbed") or t.get("natural") == "wood" or t.get("leisure") in ("park", "garden", "common")):
    if not near_campus(outer):
        continue
    kind = t.get("landuse") or t.get("leisure")
    greens.append({
        "kind": ("forest" if kind == "wood" else kind),
        "name": t.get("name", ""),
        "outer": [[round(x, 2), round(z, 2)] for x, z in outer],
        "inners": [[[round(x, 2), round(z, 2)] for x, z in inn] for inn in inns],
    })

pitches = []
for outer, inns, t in collect_areas(lambda t: t.get("leisure") in ("pitch", "track") or (t.get("leisure") == "sports_centre" and t.get("area") == "yes")):
    if not near_campus(outer):
        continue
    pitches.append({
        "kind": t.get("leisure"),
        "sport": t.get("sport", ""),
        "name": t.get("name", ""),
        "outer": [[round(x, 2), round(z, 2)] for x, z in outer],
        "inners": [[[round(x, 2), round(z, 2)] for x, z in inn] for inn in inns],
    })

plazas = []
for outer, inns, t in collect_areas(lambda t: (t.get("highway") == "pedestrian" and (t.get("area") == "yes" or (t.get("nodes") and t["nodes"][0] == t["nodes"][-1] and t.get("area") != "no"))) or t.get("area:highway") == "pedestrian" or t.get("place") == "square"):
    if not near_campus(outer):
        continue
    plazas.append({
        "name": t.get("name", ""),
        "outer": [[round(x, 2), round(z, 2)] for x, z in outer],
    })

# Track closed ways (rings for running tracks)
track_ways = []
for w in ways.values():
    t = w.get("tags", {})
    if t.get("leisure") == "track" and t.get("area") != "yes" and w.get("nodes"):
        pts = clean_ring(way_pts(w))
        if len(pts) >= 4 and near_campus(pts):
            track_ways.append([[round(x, 2), round(z, 2)] for x, z in pts])

# POIs & labels (curated inside campus)
pois = []
for e in els:
    t = e.get("tags", {})
    if e["type"] != "node" or not t.get("name"):
        continue
    x, z = to_xz(e["lon"], e["lat"])
    if not in_boundary(x, z):
        continue
    pois.append({
        "name": t["name"],
        "x": round(x, 1),
        "z": round(z, 1),
        "kind": t.get("natural") or t.get("entrance") or t.get("leisure") or t.get("amenity") or "",
    })

bx0, bz0, bx1, bz1 = bbox_of([boundary_xz])

campus_data = {
    "meta": {
        "title": "南京大学 · 仙林校区",
        "origin": {"lon": LON0, "lat": LAT0},
        "projection": "local meters: +x east, +z south, +y up",
        "attribution": "建筑与道路轮廓数据 © OpenStreetMap contributors (ODbL)；校园边界参考南大资产处2025导示图；地标模型为程序化原创建模",
        "bbox": [round(bx0, 1), round(bz0, 1), round(bx1, 1), round(bz1, 1)],
        "buildingCount": len(buildings_out),
    },
    "boundary": [[round(x, 2), round(z, 2)] for x, z in boundary_xz],
    "terrain": {
        "x0": GX0, "z0": GZ0, "step": GSTEP, "nx": NX, "nz": NZ,
        "heights": [int(round(h * 10)) for row in grid for h in row],  # decimeters
        "scale": 0.1,
    },
    "buildings": buildings_out,
    "roads": roads_out,
    "waters": waters,
    "waterways": waterways_out,
    "greens": greens,
    "pitches": pitches,
    "plazas": plazas,
    "trackWays": track_ways,
    "pois": pois,
}


# ---------------- Landmark local frames ----------------
def make_obb(pts, rot_hint=None):
    # Principal axis orientation, tested over candidate angles to minimize area
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
    cx, cz = sum(xs)/len(xs), sum(zs)/len(zs)
    best = None
    candidates = [math.radians(a) for a in range(0, 180, 1)]
    for th in candidates:
        c, s = math.cos(th), math.sin(th)
        # local: lx = dx*c - dz*s? define local +x along (c, s), local +z along (s, -c)? Keep consistent with Three rotation.y
        # Three rotation.y = th maps local (lx, lz) -> world (lx*cos + lz*sin, -lx*sin + lz*cos)
        # inverse: dx = lx*cos - lz*sin? World dx = lx*cos + lz*sin, dz = -lx*sin + lz*cos
        # => lx = dx*cos - dz*sin, lz = dx*sin + dz*cos
        lxs = [ (x-cx)*c - (z-cz)*s for x,z in pts ]
        lzs = [ (x-cx)*s + (z-cz)*c for x,z in pts ]
        w = max(lxs) - min(lxs); d = max(lzs) - min(lzs)
        area = w*d
        if best is None or area < best[0]:
            best = (area, th, w, d, min(lxs), max(lxs), min(lzs), max(lzs))
    area, th, w, d, lx0, lx1, lz0, lz1 = best
    # refine around best
    for da in [x*0.05 for x in range(-20, 21)]:
        t2 = th + math.radians(da)
        c, s = math.cos(t2), math.sin(t2)
        lxs = [ (x-cx)*c - (z-cz)*s for x,z in pts ]
        lzs = [ (x-cx)*s + (z-cz)*c for x,z in pts ]
        ww = max(lxs)-min(lxs); dd = max(lzs)-min(lzs)
        if ww*dd < w*d:
            w, d, th = ww, dd, t2
            lx0, lx1, lz0, lz1 = min(lxs), max(lxs), min(lzs), max(lzs)
    # recompute center of obb in world
    c, s = math.cos(th), math.sin(th)
    mx, mz = (lx0+lx1)/2, (lz0+lz1)/2
    # world = (lx*cos + lz*sin, -lx*sin + lz*cos)
    ocx = cx + mx*c + mz*s
    ocz = cz - mx*s + mz*c
    def to_local(x, z):
        dx, dz = x-ocx, z-ocz
        return [round(dx*c - dz*s, 2), round(dx*s + dz*c, 2)]
    return {
        "cx": round(ocx, 2), "cz": round(ocz, 2), "rotY": round(th, 5),
        "w": round(w, 2), "d": round(d, 2),
        "outerLocal": [to_local(x, z) for x, z in pts],
    }

def explicit_frame(outer, inner_list, cx, cz, rotY):
    c, s = math.cos(rotY), math.sin(rotY)
    def loc(x, z):
        dx, dz = x-cx, z-cz
        # inverse of x' = lx*cos + lz*sin, z' = -lx*sin + lz*cos
        lx = dx*c - dz*s
        lz = dx*s + dz*c
        return [round(lx, 2), round(lz, 2)]
    lxs = [loc(x,z)[0] for x,z in outer]
    lzs = [loc(x,z)[1] for x,z in outer]
    return {
        "cx": round(cx, 2), "cz": round(cz, 2), "rotY": round(rotY, 5),
        "w": round(max(lxs)-min(lxs), 2), "d": round(max(lzs)-min(lzs), 2),
        "minX": round(min(lxs), 2), "maxX": round(max(lxs), 2),
        "minZ": round(min(lzs), 2), "maxZ": round(max(lzs), 2),
        "outerLocal": [loc(x, z) for x, z in outer],
        "innersLocal": [[loc(x, z) for x, z in inn] for inn in inner_list],
    }

duxia_outer = clean_ring(way_pts(ways[1107356755]))
duxia_inner = clean_ring(way_pts(ways[1107358368]))
duxia_obb = explicit_frame(duxia_outer, [duxia_inner], 171.0, 389.0, 0.095)

jw_pts = clean_ring(way_pts(ways[99814435]))
jw_obb = explicit_frame(jw_pts, [], -54.0, 415.4, -0.270)

# Fang gym exact footprints
fang_polys = {}
for wid in (99814425, 187971157, 187971155, 448965349):
    w = ways[wid]
    fang_polys[str(wid)] = clean_ring(way_pts(w))

landmarks_meta = {
    "duxia": duxia_obb,
    "jingwen": jw_obb,
    "fang": {"polys": fang_polys},
    "observatory": {"x": OBS_X, "z": OBS_Z, "y": terrain_h(OBS_X, OBS_Z)},
    "historyMuseum": {"x": -4.2, "z": 338.9, "pts": clean_ring(way_pts(ways[99814426]))},
    "xingyun": {"ptsA": clean_ring(way_pts(ways[388029846])), "ptsB": clean_ring(way_pts(ways[350502475]))},
    "canteen456": explicit_frame(clean_ring(way_pts(ways[99814434])), [], -297.2, 706.1, 1.9722),
    "swimmingPool": explicit_frame(clean_ring(way_pts(ways[187956616])), [], 5.5, 159.4, 2.5133),
    "adminNorth": explicit_frame(clean_ring(way_pts(ways[187478946])), [], 437.5, 534.3, 0.1571),
    "southGateWings": {
        "west": clean_ring(way_pts(ways[194504452])),
        "east": clean_ring(way_pts(ways[194504460])),
    },
}

# Water surface level per polygon: median bank height at outer vertices minus 0.45m
for wpoly in waters:
    hs = sorted(terrain_h(x, z) for x, z in wpoly["outer"])
    med = hs[len(hs)//2] if hs else 0.0
    wpoly["level"] = round(med - 0.35, 2)
stadiums_out = []
for w in ways.values():
    t = w.get("tags", {})
    if t.get("leisure") == "sports_centre" and t.get("sport") in ("multi", "soccer;athletics", None) and w.get("nodes"):
        pts = clean_ring(way_pts(w))
        if len(pts) >= 4 and near_campus(pts) and ring_area(pts) > 15000:
            stadiums_out.append({"name": t.get("name", ""), "outer": [[round(x,2), round(z,2)] for x,z in pts]})
campus_data["stadiums"] = stadiums_out
campus_data["landmarks"] = landmarks_meta

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(campus_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"Wrote {OUT} ({OUT.stat().st_size/1e6:.2f} MB)")
print(f"Buildings: {len(buildings_out)}, roads: {len(roads_out)}, waters: {len(waters)}, greens: {len(greens)}, pitches: {len(pitches)}, plazas: {len(plazas)}, trackWays: {len(track_ways)}")

# Print landmark heights/positions in Three coords for reference
for key, x, z in [
    ("Duxia center", 170.9, 394.1),
    ("Jingwen center", -54.3, 415.4),
    ("Fang main 99814425", -210, 567),
    ("Fang 187971157", -200, 526),
    ("Fang 187971155", -160, 566),
    ("Observatory", OBS_X, OBS_Z),
    ("Nanyong peak", 255, -471),
    ("Meiling peak", -92, -66),
    ("South gate OSM", 263, 842),
    ("West gate", -635, 27),
]:
    print(f"  {key}: ({x:.1f}, {z:.1f}) ground h={terrain_h(x,z):.1f}")
