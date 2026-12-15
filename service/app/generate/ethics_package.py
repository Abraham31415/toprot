from datetime import date
from io import BytesIO
from typing import Optional

from docx import Document
from docx.enum.text import WD_BREAK
from docx.shared import Pt, RGBColor

from .models import GenerateRequest, QuestionnaireAppendix

BOX = "\u2610"


def add_field(doc: Document, label: str, value: Optional[str]):
    if value:
        p = doc.add_paragraph()
        p.add_run(f"{label}: ").bold = True
        p.add_run(value)


def build_ethics_package_docx(req: GenerateRequest) -> bytes:
    doc = Document()

    title = doc.add_heading(req.study_title, level=1)
    title.runs[0].font.size = Pt(16)
    doc.add_paragraph(f"Ethics submission summary — Protocol v{req.version_number}")
    doc.add_paragraph(f"Generated {date.today().isoformat()}")

    doc.add_heading("Study identity", level=2)
    add_field(doc, "Principal investigator", req.principal_investigator_name)
    add_field(doc, "Site", req.site)
    add_field(doc, "Study design", req.study_design)

    doc.add_heading("Population and eligibility", level=2)
    add_field(doc, "Target population", req.target_population)
    add_field(doc, "Setting", req.setting)
    if req.inclusion_criteria:
        doc.add_paragraph("Inclusion criteria:")
        for c in req.inclusion_criteria:
            doc.add_paragraph(c, style="List Bullet")
    if req.exclusion_criteria:
        doc.add_paragraph("Exclusion criteria:")
        for c in req.exclusion_criteria:
            doc.add_paragraph(c, style="List Bullet")

    doc.add_heading("Sample size", level=2)
    add_field(doc, "Calculated sample size", str(req.calculated_sample_size) if req.calculated_sample_size else None)
    add_field(doc, "Method", req.sample_size_method)

    doc.add_heading("Data collection and management", level=2)
    add_field(doc, "Data collection methods", req.data_collection_methods)
    add_field(doc, "Data management plan", req.data_management_plan)

    doc.add_heading("Ethical considerations", level=2)
    add_field(doc, "Ethical approval body", req.ethical_approval_body)
    add_field(doc, "Consent process", req.consent_process)
    add_field(doc, "Risks and benefits", req.risks_and_benefits)
    add_field(doc, "Confidentiality plan", req.confidentiality_plan)

    for i, q in enumerate(req.questionnaires):
        add_questionnaire(doc, q, i + 1)

    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def add_questionnaire(doc: Document, q: QuestionnaireAppendix, number: int):
    """A saved questionnaire as an appendix: the lines come ready from the app, in one or two languages side by side."""
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
    doc.add_heading(f"Appendix {number}: {q.title} (questionnaire version {q.version})", level=2)
    head = doc.add_paragraph()
    head.add_run("Interviewer ID: ________________    Date: __ __ / __ __ / __ __ __ __").bold = True
    two = bool(q.language) and any(it.text2 for it in q.items)
    table = None
    if two:
        table = doc.add_table(rows=1, cols=2)
        table.rows[0].cells[0].text = "English (en)"
        table.rows[0].cells[1].text = q.language
        for c in table.rows[0].cells:
            for r in c.paragraphs[0].runs:
                r.bold = True

    def write(p, it, text):
        if it.kind == "option":
            text = f"{BOX} {text}"
        run = p.add_run(text)
        if it.kind in ("question", "section"):
            run.bold = True
        if it.kind in ("instruction", "note"):
            run.italic = True
            run.font.color.rgb = RGBColor(0x55, 0x55, 0x55)
        if it.kind in ("option", "answer", "instruction"):
            p.paragraph_format.left_indent = Pt(18)

    for it in q.items:
        if it.kind == "section":
            if table is not None:
                cells = table.add_row().cells
                write(cells[0].paragraphs[0], it, it.text.upper())
            else:
                doc.add_heading(it.text, level=3)
            continue
        if table is not None:
            cells = table.add_row().cells
            write(cells[0].paragraphs[0], it, it.text)
            if it.text2:
                write(cells[1].paragraphs[0], it, it.text2)
        else:
            write(doc.add_paragraph(), it, it.text)
