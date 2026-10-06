import os

for root, _, files in os.walk('backend/app'):
    for f in files:
        if f.endswith('.py'):
            p = os.path.join(root, f)
            with open(p, encoding='utf-8', errors='ignore') as fh:
                txt = fh.read()
            for kw in ['rule_engine', 'confidence_engine', 'ai_classifier', 'classification_engine', 'classify']:
                if kw in txt and f != 'ai_classifier.py':
                    print(f"{kw:22} in {p}")
