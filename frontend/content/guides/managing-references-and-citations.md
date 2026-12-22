---
title: Managing references and citations
description: "How to collect, clean and cite references for a thesis or paper: reference managers, DOIs, duplicates, citation styles such as Vancouver and APA, and checks."
summary: A tidy reference library saves hours at submission. Collect references from reliable records, clean them early, cite what you read and let software format the citations.
category: data-management
status: in_review
author: ToProt editorial team (AI-assisted draft, not yet reviewed)
updatedOn: 2026-12-22
featured: false
keywords: [reference manager, citations, bibliography, Vancouver style, APA style, DOI, duplicate references, thesis references]
tools: [reference-manager, citation-formatter, literature-explorer, academic-editor]
related: [how-to-conduct-a-literature-review, how-to-structure-a-scientific-paper]
sources:
  - citation: "International Committee of Medical Journal Editors. Recommendations for the Conduct, Reporting, Editing and Publication of Scholarly Work in Medical Journals. Updated January 2026."
    url: https://www.icmje.org/recommendations/
    verified: false
    note: Checked by Claude (AI assistant) on 2026-12-08 against the ICMJE page, which titles the document this way (no comma after Editing) and says it was updated in January 2026. The earlier draft added ": References", which is not part of the title; point to the section on references in the text if needed. Not yet checked by a person.
  - citation: Citation Style Language. An open XML-based language for describing citation and bibliography formatting.
    url: https://citationstyles.org/
    verified: false
    note: Checked by Claude (AI assistant) on 2026-12-08; the site exists and describes itself as the home of the Citation Style Language, used to describe the formatting of citations and bibliographies. Not yet checked by a person.
  - citation: DOI Foundation. Digital Object Identifier system.
    url: https://www.doi.org/
    verified: false
    note: Checked by Claude (AI assistant) on 2026-12-08; the address is the DOI Foundation's site. Not yet checked by a person.
  - citation: "Bramer WM, Giustini D, de Jonge GB, Holland L, Bekhuis T. De-duplication of database search results for systematic reviews in EndNote. J Med Libr Assoc. 2016;104(3):240-243."
    doi: 10.5195/jmla.2016.24
    verified: false
    note: Added 2026-12-10; the same citation is verified in the literature review guide (Crossref record found on 2026-11-12). Cited for removing duplicates. Not yet checked by a person for this guide.
  - citation: "Jergas H, Baethge C. Quotation accuracy in medical journal articles: a systematic review and meta-analysis. PeerJ. 2015;3:e1364."
    doi: 10.7717/peerj.1364
    verified: false
    note: Added 2026-12-10. Cited for how often citations do not support the statement they are attached to. Checked by Claude (AI assistant) on 2026-12-10 with verify-dois: the Crossref record's title, journal, year and first author match. The published title separates the two parts with a dash; a colon is used here because the guides avoid long dashes. Not yet checked by a person.
---

## Why manage references properly

A thesis can cite well over a hundred sources, and a paper thirty or more. Typed by hand, they drift into different styles, lose details and fall out of order whenever a paragraph moves. A reference manager stores each source once, inserts the citations as you write and builds the reference list in whatever style the journal or university requires. If the journal rejects the paper and you submit elsewhere, changing the style takes a minute instead of a day.

Accuracy matters as much as tidiness. Reviews of medical journals have found that a substantial share of citations do not fully support the statement they are attached to [5]. Good habits when collecting and citing sources prevent most of these errors.

## Choose a reference manager

Any of the common tools will do the job. Free options include Zotero, Mendeley and JabRef; EndNote is a widely used paid option that many universities license. What matters is that the tool:

- imports records directly from databases, DOIs and PDFs;
- works with your word processor, so citations update as you edit;
- offers the citation styles you need;
- lets you share a library with co-authors and your supervisor;
- exports to a standard format, so you are never locked in.

Pick one early, agree on it with your co-authors, and keep every source for the project in it from the first day.

## Collect references from reliable records

- Import from a database export or a DOI lookup rather than retyping. Typed records are where most errors start.
- Prefer records that carry the DOI (see below). It identifies the work uniquely and lets you check every other field.
- Attach the PDF to its record, so you can return to the passage you cited.
- Add a note or tag saying why you saved the source and which section of your work it supports. Months later you will not remember.

## What a DOI is

A Digital Object Identifier (DOI) is a permanent identifier for a published item, such as 10.5195/jmla.2016.24. Adding it to https://doi.org/ takes you to the item wherever it is now hosted, even if the publisher's website has moved [3]. Most reference managers can fetch a complete, correct record from a DOI alone, which is the fastest way to add a journal article. Many styles now ask for the DOI in the reference list.

## Clean the library early

Clean the library as you go, not the week before submission.

- **Remove duplicates.** The same article often arrives twice from different databases, with small differences in capitalisation, punctuation or journal abbreviation. Built-in duplicate finders miss some of these. Comparing DOIs and titles catches most, and for a systematic review a stepwise method is worth following [4].
- **Check the fields.** Authors, year, title, journal, volume, issue, pages and DOI. Imported records can contain errors, especially for older articles and books.
- **Be consistent.** Use the same form of journal names (full or abbreviated, as your style requires) and the same capitalisation of titles.
- **Check for corrections and retractions.** Before you rely on a key study, check the journal page for a correction or retraction notice, and update the record.

## Citation styles

A citation style sets two things: how a source is cited in the text, and how it appears in the reference list. The common styles fall into two families.

| Style | In the text | Reference list order | Commonly used in |
|---|---|---|---|
| Vancouver | Numbers, such as [1] or a superscript | Order of first citation | Medicine and health sciences |
| IEEE | Numbers in square brackets | Order of first citation | Engineering and computing |
| APA | Author and year, such as (Bramer et al., 2016) | Alphabetical by author | Psychology, nursing, social sciences |
| Harvard | Author and year | Alphabetical by author | Many universities and disciplines |
| Chicago | Notes, or author and year | Alphabetical by author | History and humanities |

Medical journals that follow the ICMJE recommendations usually ask for numbered references in order of first citation [1]. Always use the style in the journal's instructions for authors or your university's thesis rules, including its small details such as how many authors to list before "et al.".

Most reference managers describe styles in the open Citation Style Language, so the same style definitions are shared across many tools and thousands of journal styles are available [2].

> **Worked example: one reference in two styles**
>
> Vancouver, cited in the text as [4]:
>
> Bramer WM, Giustini D, de Jonge GB, Holland L, Bekhuis T. De-duplication of database search results for systematic reviews in EndNote. J Med Libr Assoc. 2016;104(3):240-3.
>
> APA 7th edition, cited in the text as (Bramer et al., 2016):
>
> Bramer, W. M., Giustini, D., de Jonge, G. B., Holland, L., & Bekhuis, T. (2016). De-duplication of database search results for systematic reviews in EndNote. *Journal of the Medical Library Association, 104*(3), 240–243. https://doi.org/10.5195/jmla.2016.24
>
> The information is the same; only the order, punctuation and abbreviations differ. That is why a reference manager, which stores the information once, can produce either.

## Moving references between tools

Common exchange formats are RIS, BibTeX and CSL JSON. Export from one tool and import into another, then check a sample of records, because tools map some fields differently: book chapters, reports and web pages are the usual problems.

## Cite accurately

- Cite the source you actually read. If you learned of a study from a review, read the study before citing it, or cite the review.
- Do not cite a paper from its abstract alone when the claim depends on the full text.
- Check that the source says what you say it says. Misquoted or overstated citations are common [5], and reviewers do check.
- Prefer the final published version to a preprint, unless the preprint is what you mean.
- Give page numbers when you quote directly, if your style requires them.

## Organise a thesis library

Group references into collections by chapter or topic, and use tags for things such as study design or "key paper". A reference can sit in several collections without being saved twice. Back up the library, or use a tool that keeps it in an online account, and keep it until the thesis is examined and any papers from it are published.

## Working with co-authors

Agree on one tool and one shared library at the start. Citations pasted in as plain text by one author and inserted by a reference manager by another cannot be updated together, and they cause most last-minute numbering errors. If co-authors use different tools, exchange the library as an RIS or CSL JSON file rather than as formatted text.

## Before you submit

- Every in-text citation has an entry in the reference list, and every entry is cited.
- Numbered references are in order of first citation, with no gaps or repeats.
- The style matches the journal's instructions exactly.
- DOIs are present where the style asks for them, and each one opens the right article.
- No cited study has been retracted.

## Common mistakes

- Retyping references instead of importing them.
- Leaving duplicates in the library, which can give one article two numbers.
- Mixing pasted and managed citations in one document.
- Citing a review's description of a study instead of the study itself.
- Formatting the reference list by hand after the reference manager has built it, so that the next update undoes the changes.

## Use it in ToProt

ToProt's [citation formatter](/citations) formats in-text citations and reference lists in Vancouver, APA and more than 10,000 other Citation Style Language styles, and imports RIS, BibTeX, EndNote XML and EndNote tagged (.enw) files from your reference manager. A project's references can also sync with your Zotero library in both directions. The [literature search](/literature) finds studies in OpenAlex, PubMed and Crossref and saves them to your study, where the reference manager imports, tags, de-duplicates and annotates your sources and keeps their PDFs.
