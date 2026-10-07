import glob

files = [f for f in glob.glob("frontend/*.html") if "login.html" not in f and "403.html" not in f]
updated_count = 0

for filepath in files:
    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()

    if "assets/js/auth.js" in content:
        continue

    if '<script src="assets/js/api.js"></script>' in content:
        content = content.replace(
            '<script src="assets/js/api.js"></script>',
            '<script src="assets/js/api.js"></script>\n  <script src="assets/js/auth.js"></script>'
        )
    elif '<script src="assets/js/app-shell.js"></script>' in content:
        content = content.replace(
            '<script src="assets/js/app-shell.js"></script>',
            '<script src="assets/js/api.js"></script>\n  <script src="assets/js/auth.js"></script>\n  <script src="assets/js/app-shell.js"></script>'
        )
    elif "</body>" in content:
        content = content.replace(
            "</body>",
            '  <script src="assets/js/api.js"></script>\n  <script src="assets/js/auth.js"></script>\n  <script src="assets/js/app-shell.js"></script>\n</body>'
        )

    with open(filepath, "w", encoding="utf-8") as f:
        f.write(content)
    updated_count += 1

print(f"Updated {updated_count} HTML files with auth.js!")
