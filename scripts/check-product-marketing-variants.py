"""Validate three A4 proofs and assemble an interleaved comparison PDF."""
import json
import sys
from pathlib import Path

from pypdf import PdfReader, PdfWriter


def main():
    output = Path(sys.argv[1]).resolve()
    profile = sys.argv[2] if len(sys.argv) > 2 else "variants"
    if profile not in {"variants", "perspectives"}:
        raise ValueError("Unknown PDF collection")
    perspectives = profile == "perspectives"
    variants = [("story", "D - 운영의 하루"), ("map", "E - 운영의 지도"), ("dialogue", "F - 도입 전 대화")] if perspectives else [("editorial", "A - 에디토리얼"), ("typography", "B - 타이포그래피"), ("infographic", "C - 인포그래픽")]
    prefix = "perspective" if perspectives else "marketing"
    headings = ["01 - 첫인상", "02 - 작동 방식", "03 - 운영 개선"] if perspectives else ["01 - 표지", "02 - 상세 기능", "03 - 플라이휠"]
    readers = []
    report = []
    for slug, label in variants:
        reader = PdfReader(output / slug / f"{prefix}-{slug}.pdf")
        if len(reader.pages) != 3:
            raise ValueError(f"{slug}: expected three pages")
        counts = []
        for page in reader.pages:
            width, height = float(page.mediabox.width), float(page.mediabox.height)
            if abs(width - 841.89) > 1 or abs(height - 595.28) > 1:
                raise ValueError(f"{slug}: expected A4 landscape")
            text = page.extract_text()
            if len(text) < 150 or "마이파이소" not in text:
                raise ValueError(f"{slug}: missing searchable Korean copy")
            if any(0xE000 <= ord(char) <= 0xF8FF for char in text):
                raise ValueError(f"{slug}: private-use text extraction")
            counts.append(len(text))
        readers.append(reader)
        report.append({"variant": slug, "pages": 3, "text_characters": counts})

    writer = PdfWriter()
    for page_index, title in enumerate(headings):
        for reader in readers:
            writer.add_page(reader.pages[page_index])
        parent = writer.add_outline_item(title, page_index * 3)
        for variant_index, (_, label) in enumerate(variants):
            writer.add_outline_item(label, page_index * 3 + variant_index, parent=parent)
    writer.add_metadata({"/Title": "마이파이소 - 마케팅 디자인 3종 비교", "/Author": "마이파이소", "/Subject": "동일한 대표 3쪽의 디자인 비교 시안"})
    destination = output / f"marketing-{profile}.pdf"
    with destination.open("wb") as stream:
        writer.write(stream)
    combined = PdfReader(destination)
    if len(combined.pages) != 9:
        raise ValueError("Expected nine comparison pages")
    expected = [reader.pages[index].extract_text() for index in range(3) for reader in readers]
    actual = [page.extract_text() for page in combined.pages]
    if actual != expected:
        raise ValueError("Comparison page order or extracted text changed")
    result = {"variants": report, "comparison_pages": 9, "comparison_order": "cover D/E/F, workflow D/E/F, improvement D/E/F" if perspectives else "cover A/B/C, decision A/B/C, flywheel A/B/C", "comparison_text_preserved": True, "private_use_characters": 0}
    (output / "pdf-check.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
