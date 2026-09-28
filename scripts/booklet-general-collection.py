"""Package the rendered general booklets and check their PDF text and page counts."""

import html
import json
from pathlib import Path

from pypdf import PdfReader, PdfWriter


def build_collection(output_dir):
    folder = Path(output_dir).resolve()
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    if len(manifest) != 7:
        raise ValueError("All seven booklets must be rendered before packaging")
    writer = PdfWriter()
    entries = []
    checks = []
    for item in manifest:
        source = Path(item["pdf"])
        reader = PdfReader(source)
        if len(reader.pages) != 6 or not all(run["check"]["ok"] for run in item["runs"]):
            raise ValueError(f"Booklet is not ready: {item['card_id']}")
        texts = [page.extract_text() for page in reader.pages]
        for text in texts:
            if not text.strip() or any(hole in text for hole in ("[발신 회사명]", "[연락처]", "[QR 코드 자리]", "[기능 설명 링크]")):
                raise ValueError(f"Missing text or visible placeholder: {source.name}")
        offset = len(writer.pages)
        writer.append(reader, import_outline=False)
        writer.add_outline_item(item["label"], offset)
        pdf = html.escape(source.name, quote=True)
        image = html.escape(Path(item["overview"]).name, quote=True)
        title = html.escape(item["label"])
        status = "내부 운영 검토용" if item["review_only"] else "운영자용 공통본"
        entries.append(f'<article><a href="{pdf}"><img src="{image}" alt="{title} 6쪽 미리보기" width="1176" height="1032"></a><div class="caption"><h2>{title}</h2><span>{status} · 6쪽</span><a href="{pdf}">PDF 열기</a></div></article>')
        checks.append({"industry_id": item["industry_id"], "pages": 6, "text_chars": [len(text) for text in texts], "render_errors": 0})
    writer.add_metadata({"/Title": "마이파이소 SMB 업종별 6쪽 책자", "/Author": "마이파이소", "/Subject": "업종 공통 운영 안내 7종"})
    target = folder / "SMB-general-booklets-42p.pdf"
    with target.open("wb") as stream:
        writer.write(stream)
    page = f'''<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>마이파이소 | 업종별 책자</title><style>
*{{box-sizing:border-box}}body{{margin:0;background:#f4f5f6;color:#20242a;font-family:"Segoe UI","Malgun Gothic",sans-serif;letter-spacing:0}}header{{background:#fff;border-bottom:1px solid #d9dfe2;padding:28px 32px}}header .inner,main{{max-width:1240px;margin:auto}}header .inner{{display:flex;justify-content:space-between;align-items:center;gap:24px;flex-wrap:wrap}}.brand{{font-size:15px;font-weight:700;color:#bc573f}}h1{{font-size:28px;line-height:1.4;margin:8px 0}}.meta{{color:#56616b;font-size:14px}}a{{color:#285f65;text-underline-offset:4px}}.all{{font-size:15px;font-weight:700}}main{{padding:28px 24px 56px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}}article{{background:#fff;border:1px solid #d9dfe2;border-radius:6px;overflow:hidden}}article img{{display:block;width:100%;height:auto;aspect-ratio:1176/1032;object-fit:contain}}.caption{{padding:18px 20px;display:grid;grid-template-columns:1fr auto;gap:8px 12px;align-items:center}}h2{{font-size:19px;line-height:1.5;margin:0;grid-column:1/-1}}.caption span{{font-size:13px;color:#66717a}}.caption a{{font-size:14px;font-weight:600}}@media(max-width:700px){{header{{padding:20px}}h1{{font-size:24px}}main{{grid-template-columns:1fr;padding:20px 14px 40px}}.caption{{padding:16px}}}}
</style></head><body><header><div class="inner"><div><div class="brand">마이파이소</div><h1>SMB 업종별 운영 책자</h1><div class="meta">7개 업종 · 각 6쪽 · 2026.09</div></div><a class="all" href="{target.name}">42쪽 합본 PDF 열기</a></div></header><main>{''.join(entries)}</main></body></html>'''
    (folder / "index.html").write_text(page, encoding="utf-8")
    (folder / "pdf-check.json").write_text(json.dumps(checks, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"pdf": str(target), "pages": len(writer.pages), "booklets": len(checks), "index": str(folder / "index.html")}, ensure_ascii=False))


if __name__ == "__main__":
    import sys

    build_collection(sys.argv[1] if len(sys.argv) > 1 else "output/pdf/smb-general")
