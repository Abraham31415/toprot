import re
from datetime import date
from pathlib import Path
from typing import Optional

from jinja2 import Environment, FileSystemLoader

from .models import GenerateRequest, VariablePayload

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"
_env = Environment(loader=FileSystemLoader(TEMPLATES_DIR), trim_blocks=True, lstrip_blocks=True)

# Everything written into the .do file comes from the protocol, which any editor on the project can change. Stata runs the file line by
# line, so text must never be able to end a comment early, start a new command, or expand a macro. Every value below goes through one of
# these helpers before it reaches the template.

NAME_MAX = 32  # Stata's limit for variable and value-label names
VAR_LABEL_MAX = 80  # Stata's limit for a variable label
_COMMENT_MARKERS = ("/*", "*/", "//")


def one_line(text: object) -> str:
    """Collapse all whitespace (including line breaks) to single spaces."""
    return " ".join(str(text).split())


def comment_text(text: object) -> str:
    """Text safe after `* `: one line, and no /* */ or // that would comment out (or un-comment) other lines."""
    out = one_line(text)
    while any(m in out for m in _COMMENT_MARKERS):
        out = out.replace("/*", "/ *").replace("*/", "* /").replace("//", "/ /")
    return out


def stata_string(text: object, max_len: Optional[int] = None) -> str:
    """A quoted Stata string literal. Compound quotes `"..."' allow double quotes inside; a backslash stops ` and $ macro expansion."""
    out = one_line(text)
    if max_len is not None:
        out = out[:max_len]
    out = out.replace("\\", "/").replace("`", "\\`").replace("$", "\\$")
    return f'`"{out}"\''


def stata_name(slug: str, taken: set[str], reserve: int = 0) -> str:
    """A valid, unique Stata name: letters, digits and _, not starting with a digit, at most 32 characters (less `reserve`)."""
    base = re.sub(r"[^A-Za-z0-9_]", "_", slug.strip()) or "variable"
    if base[0].isdigit():
        base = "v_" + base
    limit = NAME_MAX - reserve
    name = base[:limit]
    n = 2
    while name in taken:
        suffix = f"_{n}"
        name = base[: limit - len(suffix)] + suffix
        n += 1
    taken.add(name)
    return name


def label_define_clause(v: VariablePayload) -> tuple[str, list[str]]:
    """The `label define` pairs (integer codes only, as Stata requires) and any codes left out because they are not integers."""
    if not v.value_labels:
        return "", []
    pairs, skipped = [], []
    for code, text in v.value_labels.items():
        code_s = str(code).strip()
        if re.fullmatch(r"-?\d+", code_s):
            pairs.append(f"{int(code_s)} {stata_string(text)}")
        else:
            skipped.append(comment_text(code_s))
    return " ".join(pairs), skipped


def build_stata_skeleton(req: GenerateRequest) -> str:
    template = _env.get_template("stata_skeleton.do.jinja")
    taken: set[str] = set()
    variables = []
    for v in req.variables:
        name = stata_name(v.variable_slug, taken, reserve=len("_lbl"))
        label_define, skipped = label_define_clause(v)
        variables.append({
            "name": name,
            "type": v.variable_type,
            "label": stata_string(v.variable_name, VAR_LABEL_MAX),
            "label_define": label_define,
            "skipped_codes": ", ".join(skipped),
        })
    return template.render(
        study_title=comment_text(req.study_title),
        version_number=int(req.version_number),
        generated_date=date.today().isoformat(),
        variables=variables,
        statistical_methods=comment_text(req.statistical_methods) if req.statistical_methods else None,
        primary_analysis=comment_text(req.primary_analysis) if req.primary_analysis else None,
        significance_level=req.significance_level,
    )
