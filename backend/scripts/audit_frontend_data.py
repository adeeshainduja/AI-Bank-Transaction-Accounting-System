import glob
import os
import re

files = sorted(glob.glob("frontend/*.html") + glob.glob("frontend/assets/js/*.js"))
print(f"Total files: {len(files)}")
for f in files:
    content = open(f, "r", encoding="utf-8", errors="ignore").read()
    has_api = "api.js" in content
    has_auth = "auth.js" in content
    inline_arrays = re.findall(r"(?:const|let|var)\s+([a-zA-Z0-9_]+)\s*=\s*\[\s*\{", content)
    mock_terms = [k for k in ["Apex Technologies", "DKS Techno", "SDK Techno", "Reshanthi", "ERM1279007695", "Commercial_Bank_Oct2026", "AWS Cloud Services", "PayHere Settlement", "japan loan", "Uber Sri Lanka"] if k in content]
    api_calls = re.findall(r"Api\.([a-zA-Z0-9_]+)", content)
    fetch_calls = re.findall(r"fetch\([\"']([^\"']+)[\"']", content)
    print(f"[{os.path.basename(f)}]")
    if inline_arrays:
        print(f"   Inline array declarations: {inline_arrays}")
    if mock_terms:
        print(f"   Mock terms: {mock_terms}")
    if api_calls:
        print(f"   Api.* calls: {list(set(api_calls))}")
    if fetch_calls:
        print(f"   fetch calls: {list(set(fetch_calls))}")
    print()
