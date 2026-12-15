from io import BytesIO

from docx import Document

from app.generate.ethics_package import build_ethics_package_docx
from app.generate.models import GenerateRequest

ITEMS = [
    {"kind": "section", "text": "About you"},
    {"kind": "question", "text": "1. What is your age?", "text2": "1. Emyaka gyo?"},
    {"kind": "answer", "text": "__________ years (0 to 120)"},
    {"kind": "question", "text": "2. Do you smoke?"},
    {"kind": "option", "text": "Yes (1)", "text2": "Yee"},
    {"kind": "option", "text": "No (0)  → Go to Q4", "text2": "Nedda"},
    {"kind": "instruction", "text": "Ask only if Q2 is \"Yes\"."},
    {"kind": "note", "text": "Thank the respondent."},
]


def text_of(data: bytes) -> str:
    doc = Document(BytesIO(data))
    parts = [p.text for p in doc.paragraphs]
    for t in doc.tables:
        for row in t.rows:
            parts.extend(c.text for c in row.cells)
    return "\n".join(parts)


def test_ethics_package_without_questionnaires_is_unchanged():
    out = text_of(build_ethics_package_docx(GenerateRequest(study_title="T", version_number=1)))
    assert "Appendix" not in out


def test_ethics_package_appends_questionnaire_in_one_language():
    req = GenerateRequest(study_title="T", version_number=1, questionnaires=[{"title": "Baseline", "version": 3, "items": ITEMS}])
    out = text_of(build_ethics_package_docx(req))
    assert "Appendix 1: Baseline (questionnaire version 3)" in out
    assert "Interviewer ID" in out
    assert "☐ No (0)  → Go to Q4" in out
    assert "1. What is your age?" in out


def test_ethics_package_puts_two_languages_side_by_side():
    req = GenerateRequest(study_title="T", version_number=1, questionnaires=[{"title": "Baseline", "version": 1, "language": "Luganda (lg)", "items": ITEMS}])
    doc = Document(BytesIO(build_ethics_package_docx(req)))
    table = doc.tables[-1]
    assert [c.text for c in table.rows[0].cells] == ["English (en)", "Luganda (lg)"]
    rows = [[c.text for c in r.cells] for r in table.rows]
    assert ["1. What is your age?", "1. Emyaka gyo?"] in rows
    assert ["☐ Yes (1)", "☐ Yee"] in rows


def test_old_requests_without_the_field_still_work():
    assert GenerateRequest(study_title="T", version_number=1).questionnaires == []
