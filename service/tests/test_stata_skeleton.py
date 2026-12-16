"""The Stata skeleton must stay a valid .do file whatever the protocol text contains.

Each line Stata reads is either a `*` comment or one of the commands this generator writes. Protocol text (any editor on the project can
change it) must never end a comment early, start a new line, or expand a macro when the file is run.
"""

import re

from app.generate.models import GenerateRequest
from app.generate.stata_skeleton import build_stata_skeleton, comment_text, stata_name, stata_string

COMMANDS = ("clear all", "set more off", "label variable ", "label define ", "label values ", "summarize ", "tabulate ")


def build(**overrides):
    body = {"study_title": "Malaria in pregnancy", "version_number": 3, "variables": []}
    body.update(overrides)
    return build_stata_skeleton(GenerateRequest.model_validate(body))


def var(name, slug, vtype="continuous", labels=None):
    return {"variable_name": name, "variable_slug": slug, "variable_type": vtype, "role": "outcome", "value_labels": labels}


def code_lines(do_file):
    return [line for line in do_file.splitlines() if line.strip() and not line.startswith("*")]


def test_every_line_is_a_comment_or_a_generated_command():
    hostile = "Line one\nshell rm -rf ~\n!del *.*\r\n/* hide\n*/ // more ///"
    out = build(
        study_title=hostile,
        primary_analysis=hostile,
        statistical_methods=hostile,
        variables=[var(hostile, "age", "categorical", {"1": hostile, "2": 'say "no"'})],
    )
    for line in code_lines(out):
        assert line.startswith(COMMANDS), line
    assert "shell" not in "\n".join(code_lines(out)).split("label")[0]
    # No comment can open a block comment or continue onto the next line.
    for line in out.splitlines():
        if line.startswith("*"):
            assert "/*" not in line and "*/" not in line and "//" not in line, line


def test_multi_line_plans_stay_in_their_comment():
    out = build(primary_analysis="Logistic regression.\nAdjusted for age and sex.", statistical_methods="Chi-square\n\nand t-tests")
    assert "* Logistic regression. Adjusted for age and sex." in out
    assert "* Statistical methods: Chi-square and t-tests" in out
    assert "\nAdjusted for age" not in out


def test_quotes_and_macros_in_labels_are_literal():
    out = build(variables=[var('Age "years" $HOME `x\'', "age", "binary", {"0": 'No "never"', "1": "Yes $5"})])
    assert 'label variable age `"Age "years" \\$HOME \\`x\'"\'' in out
    assert 'label define age_lbl 0 `"No "never""\' 1 `"Yes \\$5"\'' in out
    assert "label values age age_lbl" in out


def test_names_are_valid_and_unique_stata_names():
    taken = set()
    assert stata_name("1st_visit", taken) == "v_1st_visit"
    long = "a" * 40
    first = stata_name(long, taken, reserve=4)
    second = stata_name(long, taken, reserve=4)
    assert len(first) == 28 and len(second) == 28 and first != second
    assert stata_name("weight kg;drop _all", taken) == "weight_kg_drop__all"
    for name in taken:
        assert re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,31}", name)


def test_value_labels_need_whole_number_codes():
    out = build(variables=[var("Sex", "sex", "categorical", {"1": "Male", "2": "Female", "M": "Male"})])
    assert 'label define sex_lbl 1 `"Male"\' 2 `"Female"\'' in out
    assert "recode these before labelling sex: M" in out


def test_ordinary_protocol_is_unchanged_in_meaning():
    out = build(variables=[var("Age", "age"), var("Sex", "sex", "binary", {"0": "Female", "1": "Male"})], significance_level=0.05)
    assert out.startswith("* Malaria in pregnancy\n* Protocol version 3\n")
    assert "summarize age sex" in out
    assert "tabulate sex" in out
    assert "tabulate age" not in out
    assert "* Significance level: 0.05" in out


def test_helpers():
    assert comment_text("a\n\tb   c") == "a b c"
    assert comment_text("x ///") == "x / / /"
    assert stata_string("a" * 100, 80) == '`"' + "a" * 80 + "\"'"
