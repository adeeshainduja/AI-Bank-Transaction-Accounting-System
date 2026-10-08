import os, glob, re, json

def scan_backend():
    routes = []
    prefix_map = {}
    
    # Check router prefixes
    with open('backend/app/api/v1/router.py', 'r', encoding='utf-8') as f:
        r_content = f.read()
    
    for py in glob.glob('backend/app/api/v1/*.py'):
        name = os.path.basename(py)
        if name in ('__init__.py', 'router.py'):
            continue
        with open(py, 'r', encoding='utf-8') as f:
            content = f.read()
        
        # find prefix
        prefix_match = re.search(r'prefix\s*=\s*["\']([^"\']+)["\']', content)
        prefix = prefix_match.group(1) if prefix_match else ""
        
        # find endpoints
        matches = re.findall(r'@router\.(get|post|put|patch|delete)\(\s*["\']([^"\']*)["\']', content)
        for method, path in matches:
            full_path = "/api/v1" + prefix + path
            routes.append({
                "file": name,
                "method": method.upper(),
                "path": full_path,
                "prefix": prefix
            })
    return routes

def scan_frontend():
    pages = []
    for js in glob.glob('frontend/assets/js/pages/*.js'):
        name = os.path.basename(js)
        page_id = name.replace('.js', '')
        html_file = f'frontend/views/{page_id}.html'
        
        with open(js, 'r', encoding='utf-8') as f:
            js_content = f.read()
        
        html_content = ""
        if os.path.exists(html_file):
            with open(html_file, 'r', encoding='utf-8') as f:
                html_content = f.read()
                
        # Find API calls in JS
        api_calls = re.findall(r'api(Get|Post|Put|Patch|Delete|Upload)\(\s*[`"\']([^`"\']+)[`"\']', js_content)
        
        # Find alerts/toasts/TODOs
        todos = re.findall(r'(TODO|FIXME|alert\(|coming soon|mock|demo)', js_content, re.IGNORECASE)
        
        # Find buttons/actions in HTML
        buttons = re.findall(r'<button[^>]*id=["\']([^"\']+)["\']', html_content)
        data_actions = re.findall(r'data-action=["\']([^"\']+)["\']', html_content)
        
        pages.append({
            "page": page_id,
            "js_file": name,
            "html_exists": os.path.exists(html_file),
            "api_calls": list(set([f"{m.upper()} {p}" for m, p in api_calls])),
            "button_ids": buttons,
            "data_actions": data_actions,
            "suspicious": list(set(todos))
        })
    return pages

backend_routes = scan_backend()
frontend_pages = scan_frontend()

print(f"Total Backend Endpoints Found: {len(backend_routes)}")
print(f"Total Frontend Pages Found: {len(frontend_pages)}")

with open("scan_results.json", "w", encoding="utf-8") as f:
    json.dump({"backend": backend_routes, "frontend": frontend_pages}, f, indent=2)

print("Scan results saved to scan_results.json")
