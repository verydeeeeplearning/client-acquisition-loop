"""Inspect the exported PDF; rendering and visual review remain separate checks."""
import json
import re
import sys
from pathlib import Path
from pypdf import PdfReader

folder = Path(sys.argv[1] if len(sys.argv) > 1 else "output/pdf/product-detail").resolve()
reader = PdfReader(folder / "product-detail.pdf")
assert len(reader.pages) == 10, "Expected ten pages"
texts = [page.extract_text() for page in reader.pages]
assert all(len(text.strip()) > 150 for text in texts), "Missing PDF text"
expected = [f"F{i:02}" for i in range(1, 11)] + ["APR", "AST", "HQ", "TSK", "ONB", "SUP"] + [f"N{i:02}" for i in range(1, 14)]
assert not any(re.search(r"[\ue000-\uf8ff]", text) for text in texts), "PDF has private-use glyphs instead of searchable text"
# PDF extraction can join adjacent columns (for example N07POS); IDs start each row.
assert all(re.search(r"^" + feature + r"(?![0-9])", texts[8], re.MULTILINE) for feature in expected), "Status table misses a feature"
sizes = [[float(page.mediabox.width), float(page.mediabox.height)] for page in reader.pages]
assert all(abs(width - 841.89) < 1 and abs(height - 595.28) < 1 for width, height in sizes), "Not A4 landscape"
report = {"pages": 10, "page_sizes_pt": sizes, "text_characters": [len(text) for text in texts], "status_feature_ids": len(expected), "visual_review_required": True}
(folder / "pdf-check.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report, ensure_ascii=False))
