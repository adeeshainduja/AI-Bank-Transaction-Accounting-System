import os, glob, re, json

with open("scan_results.json", "r", encoding="utf-8") as f:
    d = json.load(f)

print("="*60)
print("FRONTEND PAGES OVERVIEW:")
print("="*60)
for p in d["frontend"]:
    print(f"Page: {p['page']:<28} | APIs: {len(p['api_calls']):<2} | Buttons: {len(p['button_ids']):<2} | Suspicious: {p['suspicious']}")
    if p['api_calls']:
        for call in p['api_calls'][:3]:
            print(f"    -> {call}")
        if len(p['api_calls']) > 3:
            print(f"    ... and {len(p['api_calls']) - 3} more")

print("\n" + "="*60)
print("BACKEND ROUTE MODULES:")
print("="*60)
by_file = {}
for r in d["backend"]:
    by_file.setdefault(r["file"], []).append(f"{r['method']} {r['path']}")
for f, routes in by_file.items():
    print(f"{f:<25} ({len(routes)} routes)")
    for route in routes[:3]:
        print(f"    -> {route}")
    if len(routes) > 3:
        print(f"    ... and {len(routes) - 3} more")
