"""Before a paid clarification run: which documents the uploaded pack refers to that were not uploaded
(Colchester review, test 6.2: "6 referenced documents missing - run anyway?" before any credit is spent).

No AI: the files are read as text and searched for the documents the pack lists (its document register, "the tender
documents comprise ...", "see the Pricing Document"). Annex codes ("Annex I-03") use the same check the paid run uses
(clarify_facts.missing_document_questions). The run itself still asks the AI for the full list, so this is a warning,
not the final word.
"""
from __future__ import annotations

import re
from typing import Any

# A document named by its kind: "Pricing Document 2026", "NWAD2026 External Replacements Specification",
# "Master Compliance Matrix", "Pre-Construction Information", "Design Risk Assessment", "Preliminaries"
_KIND = (r"Pricing Document|Pricing Schedule|Price Schedule|Schedule of Rates|Bill of Quantities|Specification|"
         r"Preliminaries|Prelims|Compliance Matrix|Pre-?Construction Information|Design Risk Assessment|"
         r"Form of Tender|Drawings?|Asbestos (?:Register|Survey)|Property List|Employer'?s Requirements|"
         r"Contract Particulars|Activity Schedule|Method Statement Template|Response Template")
_NAMED = re.compile(r"((?:[A-Z0-9][\w&'’-]*[ \t]+){0,4}(?:" + _KIND + r")(?:[ \t]+20\d\d)?)", re.I)
# Where a pack lists its own documents
_LIST_CUE = re.compile(r"tender documents|procurement documents|document register|list of documents|documents (?:comprise|"
                       r"include|are)|following documents|this (?:itt|pack) (?:comprises|includes)|appendices|"
                       r"\bsee (?:the )?(?:attached|separate)|provided separately|issued (?:separately|with this)", re.I)
_STOP = {"the", "and", "of", "for", "a", "an", "to", "in", "this", "with", "our", "your", "tender", "document",
         "documents", "issued", "v1", "v2", "nov", "dec", "2026", "2025", "docx", "pdf", "xlsx"}


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", str(text).lower()) if w not in _STOP and len(w) > 1}


def _received(name: str, files: list[str]) -> bool:
    """A referenced name counts as uploaded when a file's name carries its distinctive words."""
    want = _words(name)
    if not want:
        return True
    for f in files:
        have = _words(f)
        if len(want & have) >= max(1, (len(want) + 1) // 2):
            return True
    return False


def _tidy(name: str) -> str:
    name = " ".join(str(name).split()).strip(" -–:,.;()")
    name = re.sub(r"^(?:the|a|an|our|your|this|each|any|all|see|in|from|per|to|and|with|on|of)\s+", "", name, flags=re.I)
    name = re.sub(r"^(?:the|a|an)\s+", "", name, flags=re.I)
    return name[:1].upper() + name[1:]


def referenced_missing(documents: list[dict[str, Any]], file_names: list[str] | None = None) -> list[dict[str, str]]:
    """[{"name", "cited_in"}] for each document the pack lists that is not among the files."""
    files = list(file_names or []) + [str(d.get("name") or "") for d in documents or []]
    found: dict[str, dict[str, str]] = {}

    def add(name: str, where: str):
        name = _tidy(name)
        key = " ".join(sorted(_words(name)))
        if not key or key in found or _received(name, files):
            return
        found[key] = {"name": name, "cited_in": where}

    from tender_app.clarify_facts import missing_document_questions
    for q in missing_document_questions(documents):
        src = (q.get("source") or [{}])[0]
        add(q.get("quote") or q.get("issue", ""), f"{src.get('doc', '')} {src.get('section', '')}".strip())
    for d in documents or []:
        for page, section, text in d.get("chunks") or []:
            body = f"{section or ''}\n{text or ''}"
            for cue in _LIST_CUE.finditer(body):
                window = body[cue.start(): cue.start() + 1500]
                for m in _NAMED.finditer(window):
                    where = f"{d.get('name', '')}{f' {section}' if section else ''}".strip()
                    add(m.group(1), where)
    return list(found.values())
