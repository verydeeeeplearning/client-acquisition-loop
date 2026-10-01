"""Check the 10-page customer brochure's PDF text and physical page size."""
import json
import re
import sys
import unicodedata
from pathlib import Path

from pypdf import PdfReader


def compact(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def main():
    output = Path(sys.argv[1]).resolve()
    manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
    reader = PdfReader(output / "product-brochure.pdf")
    if len(reader.pages) != 10:
        raise ValueError("Expected 10 PDF pages")
    runs = manifest["document"]["visible_text"]
    if len(runs) != 10:
        raise ValueError("Expected visible-text evidence for all 10 pages")
    problems = []
    counts = []
    status = re.compile(r"개발\s*중|일부\s*구현|미구현|구현\s*(?:완료|예정)|현재\s*구현|개발\s*완료|로드맵|roadmap|planned|partially\s*implemented", re.I)
    for index, page in enumerate(reader.pages):
        number = index + 1
        width, height = float(page.mediabox.width), float(page.mediabox.height)
        if abs(width - 595.28) > 1 or abs(height - 841.89) > 1:
            problems.append({"page": number, "issue": "not_a4_portrait"})
        text = page.extract_text()
        normalized = compact(text)
        if "마이파이소" not in normalized:
            problems.append({"page": number, "issue": "missing_searchable_korean"})
        if any(0xE000 <= ord(char) <= 0xF8FF or char == "\ufffd" for char in text):
            problems.append({"page": number, "issue": "invalid_extracted_character"})
        for run in runs[index]:
            if compact(run) not in normalized:
                problems.append({"page": number, "issue": "missing_visible_text", "text": run})
        if status.search(text) or re.search(r"\b(?:F\d{2}|APR|AST|TSK|ONB|SUP)\b", text):
            problems.append({"page": number, "issue": "internal_status_or_feature_code"})
        counts.append(len(text))
    result = {"pages": len(reader.pages), "text_characters": counts, "visible_text_preserved": not any(problem["issue"] == "missing_visible_text" for problem in problems), "passed": not problems, "problems": problems}
    (output / "pdf-check.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))
    if problems:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
