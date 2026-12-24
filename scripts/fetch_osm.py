import json, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "raw" / "osm_xianlin.json"
MIRRORS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

query = r"""
[out:json][timeout:120][maxsize:1073741824];
(
  way["building"](32.104,118.938,32.136,118.972);
  relation["building"](32.104,118.938,32.136,118.972);
  way["highway"](32.104,118.938,32.136,118.972);
  way["waterway"](32.104,118.938,32.136,118.972);
  way["natural"="water"](32.104,118.938,32.136,118.972);
  relation["natural"="water"](32.104,118.938,32.136,118.972);
  way["landuse"](32.104,118.938,32.136,118.972);
  relation["landuse"](32.104,118.938,32.136,118.972);
  way["leisure"](32.104,118.938,32.136,118.972);
  relation["leisure"](32.104,118.938,32.136,118.972);
  way["amenity"](32.104,118.938,32.136,118.972);
  node["name"](32.104,118.938,32.136,118.972);
  way["barrier"](32.104,118.938,32.136,118.972);
  way["boundary"](32.104,118.938,32.136,118.972);
  relation["boundary"](32.104,118.938,32.136,118.972);
  relation["amenity"="university"](32.104,118.938,32.136,118.972);
  relation["name"~"南京大学"](32.090,118.930,32.145,118.985);
);
out body;
>;
out skel qt;
"""

for m in MIRRORS:
    print(f"Trying {m} ...", flush=True)
    p = subprocess.run(
        ["curl", "-sS", "-m", "180", "-A", "Campus3DModel/1.0 (educational)", "-X", "POST", "--data-urlencode", f"data={query}", m, "-o", str(OUT), "-w", "%{http_code}"],
        capture_output=True, text=True
    )
    code = p.stdout.strip()
    print("HTTP", code, "stderr:", p.stderr[:200])
    if code == "200" and OUT.exists():
        try:
            data = json.loads(OUT.read_text(encoding="utf-8"))
            els = data.get("elements", [])
            if els:
                print(f"Saved {len(els)} elements, {OUT.stat().st_size/1e6:.2f} MB")
                sys.exit(0)
        except Exception as e:
            print("Parse failed:", e)

sys.exit("All mirrors failed")
