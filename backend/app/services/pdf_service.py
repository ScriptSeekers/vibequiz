import io
import re
from typing import List, Tuple
from pypdf import PdfReader


def _extract_topic_hints(text: str, max_topics: int = 6) -> List[str]:
    candidates: List[str] = []
    for raw_line in text.splitlines():
        line = re.sub(r"\s+", " ", raw_line).strip(" .:-•\t")
        if 4 <= len(line) <= 64 and not line.isdigit():
            # Prefer concise heading-like lines
            if line[0].isupper() and len(line.split()) <= 8 and line not in candidates:
                candidates.append(line)
        if len(candidates) >= max_topics:
            break
    return candidates or ["Core Concepts", "Key Principles", "Applied Examples"]


def extract_pdf_content(pdf_bytes: bytes) -> Tuple[int, str, List[str]]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    page_count = len(reader.pages)
    chunks: List[str] = []

    for page in reader.pages[:50]:
        try:
            page_text = page.extract_text() or ""
            if page_text.strip():
                chunks.append(page_text.strip())
        except Exception:
            continue

    combined = "\n\n".join(chunks)
    combined = re.sub(r"[ \t]+", " ", combined)
    combined = re.sub(r"\n{3,}", "\n\n", combined).strip()
    if len(combined) < 30:
        raise ValueError(
            "Could not extract readable text from this PDF. Please upload a text-based PDF (scanned image-only PDFs are not supported)."
        )
    topics = _extract_topic_hints(combined)
    return page_count, combined[:15000], topics
