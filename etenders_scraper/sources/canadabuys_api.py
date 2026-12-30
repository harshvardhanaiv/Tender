"""CanadaBuys: the open data file of every open federal tender (about 1,000, 7 MB), filtered here.
https://open.canada.ca/data/en/dataset/6abd20d4-7a1c-4b38-baa2-9525d0bb2fd2"""
from __future__ import annotations

import csv
import html
import io
import re
import threading
import time
from typing import Any

import requests

from .nepo_open import _matches, _terms
from .world_portals import HEADERS, Answer, changed_page, checked, day, row, says_why, when

LABEL = "CanadaBuys"
SITE = "https://canadabuys.canada.ca"
URL = f"{SITE}/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv"
# the file is written a few times a day, so one download serves every search for an hour
KEEP_SEC = 3600
_KINDS = {"*SRV": "Services", "*GD": "Goods", "*CNST": "Construction", "*SRVTGD": "Services related to goods"}
_held: tuple[float, list[dict[str, Any]]] = (0.0, [])
_lock = threading.Lock()


@says_why(LABEL)
def search_canadabuys_api(keyword: str, timeout: int = 25, notes: dict[str, Any] | None = None) -> Answer:
    global _held
    with _lock:  # two searches at once share one download
        if time.time() - _held[0] > KEEP_SEC or not _held[1]:
            resp = checked(requests.get(URL, headers=HEADERS, timeout=timeout))
            _held = (time.time(), _read(resp.content.decode("utf-8-sig", errors="replace")))
        rows = _held[1]
    terms = _terms(keyword)
    return [dict(r) for r in rows if _matches(r, terms)], None


def _text(value: str) -> str:
    return " ".join(re.sub(r"<[^>]+>", " ", html.unescape(value or "")).split())


def _read(text: str) -> list[dict[str, Any]]:
    reader = csv.DictReader(io.StringIO(text))
    if "title-titre-eng" not in (reader.fieldnames or []) or "referenceNumber-numeroReference" not in (reader.fieldnames or []):
        raise changed_page()
    return [r for r in map(_row, reader) if r]


def _row(n: dict[str, str]) -> dict[str, Any] | None:
    def get(name: str) -> str:
        return (n.get(name) or "").strip()

    ref, title = get("referenceNumber-numeroReference"), _text(get("title-titre-eng"))
    if not ref or not title:
        return None
    # what is being bought, in the catalogue's words, is part of what a search looks through
    kind = _text(" ".join((get("unspscDescription-eng"), get("gsinDescription-nibsDescription-eng"))).replace("*", " "))
    about = _text(get("tenderDescription-descriptionAppelOffres-eng"))[:1500]
    return row(
        "canadabuys", LABEL,
        resource_id=ref,
        title=title,
        description=(f"{kind}. {about}" if kind else about).strip(),
        contracting_authority=_text(get("contractingEntityName-nomEntitContractante-eng")) or "Government of Canada",
        location=", ".join(x for x in (_text(get("contractingEntityAddressCity-entiteContractanteAdresseVille-eng")),
                                       _text(get("contractingEntityAddressProvince-entiteContractanteAdresseProvince-eng"))) if x),
        reference=get("solicitationNumber-numeroSollicitation"),
        procedure=_text(get("noticeType-avisType-eng")) or _text(get("procurementMethod-methodeApprovisionnement-eng")),
        procurement_type=", ".join(_KINDS[k] for k in get("procurementCategory-categorieApprovisionnement").split() if k in _KINDS),
        submission_deadline=day(when(get("tenderClosingDate-appelOffresDateCloture"), "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"), with_time=True),
        date_published=day(when(get("publicationDate-datePublication"), "%Y-%m-%d")),
        # a notice taken from another federal site links there; the page of its own is named by the reference ("SSC-26-00035853:T")
        detail_url=get("noticeURL-URLavis-eng") or f"{SITE}/en/tender-opportunities/tender-notice/{re.sub(r'[^a-z0-9-]', '', ref.lower())}",
    )
