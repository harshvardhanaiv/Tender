"""Clarification questions, batch C3 of the developer specification (7 Dec 2026).

* Sector question packs chosen from the CPV codes and the documents (stage 4), instead of the generic specialist
  "agents". Each pack is a list of checks against the documents under the 12 coverage headings.
* The contradiction and gap scan (stage 3): the fact sheet's disagreements become questions at once; the documents are
  scanned for the other rules (missing documents, "by others" vs "the Contractor shall", named product vs alternatives...).
* After the "already answered?" check (batch C2): questions with no source, or on topics outside the chosen packs, are
  dropped; questions on the same topic are merged; the rest are ranked, numbered by group (P1, E1, T1 ...) and the top
  ten are marked "Send first". No cap on the number.

The packs are the first version for the client's review (spec 4, "We will review the first version of each pack").
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

# ---------------------------------------------------------------------------
# The coverage checklist: 12 headings, each with the letter its questions are numbered by
# ---------------------------------------------------------------------------

HEADINGS: list[tuple[str, str]] = [
    ("Process and deadlines", "P"),
    ("Eligibility and evaluation", "E"),
    ("Scope and specification", "T"),
    ("Technical and design", "T"),
    ("Site, access and safety", "S"),
    ("Commercial and pricing", "C"),
    ("Contract, liability and insurance", "L"),
    ("Funding or grant conditions", "L"),
    ("Programme and third-party dependencies", "T"),
    ("Handover, warranty and maintenance", "H"),
    ("Social value", "C"),
    ("Staff transfer (TUPE)", "C"),
]
LETTER = dict(HEADINGS)
GROUP_TITLE = {"P": "Tender process and deadlines", "E": "Eligibility and evaluation", "T": "Scope and technical",
               "S": "Site, safety and safeguarding", "C": "Commercial", "L": "Contract, risk and funding",
               "H": "Handover, warranty and maintenance"}
GROUP_ORDER = "PETSCLH"

COMMON = {
    "Process and deadlines": [
        "Do the notice and the ITT give the same tender deadline, time and submission address or portal?",
        "Do they give the same clarification deadline and channel; who is the only permitted contact?",
        "Is every document listed in the ITT's document register actually published?",
        "Is the procedure (open, competitive flexible, framework call-off, below threshold) stated consistently?",
        "If it is a framework call-off or further competition: which framework and lot must bidders be on?",
        "Are site visits, interviews or presentations required, when, and are they scored?",
        "Are the submission format, file types, size limits and naming rules stated?",
        "Are tender validity period and the award and contract start dates stated?",
    ],
    "Eligibility and evaluation": [
        "Are pass/fail tests (turnover, ratios, credit scores, accreditations) stated so that they can be met as written?",
        "Is it clear what evidence is accepted for a company without audited accounts or a credit score?",
        "Are the price/quality split, section weightings and sub-weightings stated, and do the numbers add up?",
        "Is it clear how item scores (e.g. 0-5) convert to section points and weightings?",
        "Are word or page limits, and whether appendices are allowed, stated for each scored question?",
        "Are variant or alternative bids allowed, and how are they evaluated against the base bid?",
        "Is it clear how abnormally low tenders and price ties are handled?",
        "Are consortium, subcontracting and parent-company-guarantee rules stated?",
    ],
}

PACKS: dict[str, dict[str, Any]] = {
    "works": {
        "label": "Construction and building services (works)",
        "prompts": {
            "Scope and specification": [
                "Are condition, asbestos and utility surveys provided, and are they current?",
                "Where the documents say 'by others', is it clear who the others are and when they do it?",
                "Does any 'by others' item appear elsewhere as 'the Contractor shall'?",
                "Must named products or manufacturers be used, or are alternatives allowed (and where)?",
                "Are quantities, plant sizes and duties stated, and consistent between the specification and drawings?",
                "Are making good, builder's work, decoration and removal of redundant plant in scope?",
                "Are provisional sums and daywork rates stated?",
            ],
            "Technical and design": [
                "Who designs what, and who carries design liability (including sizing done by the client's consultant)?",
                "Are design standards, temperatures, noise limits and performance figures stated?",
                "Are planning or listed-building consents in place, with conditions the Contractor must meet?",
                "Are controls, metering and remote monitoring connections defined (who provides the network point)?",
                "Are electrical supply capacity and any upgrade defined?",
            ],
            "Site, access and safety": [
                "Who are the CDM Principal Designer and Principal Contractor? Are other contractors on site at the same time?",
                "What working hours, access, deliveries and crane-lift rules apply in an occupied building?",
                "Which areas stay in use during the works, and what segregation is required?",
                "What DBS or safeguarding checks apply to operatives on a school or care site?",
                "Is asbestos known, is a refurbishment survey available before tender, and who pays for removal?",
                "Are compound, welfare, parking and storage areas provided?",
            ],
            "Commercial and pricing": [
                "Is the pricing schedule complete; how are missing items to be raised and priced?",
                "Is VAT treatment stated, and is the value given excluding or including VAT?",
                "Are payment terms, valuations and retention stated?",
                "Is price fixed for the contract period, or is there fluctuation or indexation?",
            ],
            "Contract, liability and insurance": [
                "Which form of contract and special conditions apply, and are the amendments published?",
                "Are liquidated damages stated (rate, cap, start date)?",
                "Is the liability cap stated, and is indirect loss excluded?",
                "Must the Contractor insure the works, and to what value; are the insurance levels stated?",
                "Is a performance bond or parent company guarantee required?",
            ],
            "Funding or grant conditions": [
                "Are grant conditions and deadlines given (for example PSDS), and what happens if completion slips past them?",
                "What evidence (metering, photographs, certificates) must the Contractor supply for the grant?",
            ],
            "Programme and third-party dependencies": [
                "Do third-party works (DNO, gas, water, telecoms) sit on the critical path, and what happens if they are late?",
                "Are start, completion and sectional completion dates consistent between the notice and the ITT?",
                "Are school holidays or other fixed windows required for disruptive work?",
                "Are long-lead items (heat pumps, switchgear) expected to be ordered before contract?",
            ],
            "Handover, warranty and maintenance": [
                "Are testing, commissioning, training and handover documents (O&M, as-builts) defined?",
                "Are the defects period and retention release stated?",
                "Are servicing visits and their number defined, and do any overlap?",
                "Are minimum workmanship and equipment warranty periods stated?",
            ],
            "Social value": [
                "Is social value scored, with which themes, measures and reporting?",
            ],
        },
        "off_topic": r"\btupe\b|staff transfer|\bkpis?\b|key performance indicator|service credit|first[- ]time[- ]fix|"
                     r"governance (board|model|structure)|project board|steering (group|committee)|\bapis?\b|"
                     r"data quality|data standard|data (owner|ownership|retention)|sprint|agile|user stor",
    },
    "fm": {
        "label": "Facilities management and maintenance services",
        "prompts": {
            "Scope and specification": [
                "Are the sites, asset lists, floor areas and frequencies stated?",
                "Are historic volumes (call-outs, reactive jobs, hours) provided?",
                "Which items are in the fixed price and which are reactive or ad hoc?",
                "Are consumables, materials and parts included, and up to what value?",
                "Are statutory compliance tasks (gas, fire, legionella, lifts) in scope?",
            ],
            "Technical and design": [
                "Are response and rectification times defined for each priority?",
                "Is a CAFM or helpdesk system required, and whose?",
                "Are specialist accreditations (Gas Safe, NICEIC, SafeContractor, BICSc) required?",
            ],
            "Site, access and safety": [
                "What access hours, key holding, permits and security vetting apply?",
                "What DBS or safeguarding checks apply to staff on site?",
            ],
            "Commercial and pricing": [
                "Is the pricing basis (fixed, schedule of rates, cost-plus) and indexation stated?",
                "Are payment terms and invoicing frequency stated?",
                "Are service credits and their caps stated?",
                "Is VAT treatment stated?",
            ],
            "Contract, liability and insurance": [
                "Are the contract term, extensions and break options stated?",
                "Are the liability cap and insurance levels stated?",
                "Is the performance regime (KPIs, service credits, termination triggers) stated?",
            ],
            "Programme and third-party dependencies": [
                "Is the mobilisation period and the start date stated?",
                "What dependencies are there on the incumbent or other contractors during mobilisation?",
            ],
            "Handover, warranty and maintenance": [
                "What must be handed back at exit (asset data, records, keys)?",
            ],
            "Social value": [
                "Is social value scored, with which themes, measures and reporting?",
                "Is the Real Living Wage required?",
            ],
            "Staff transfer (TUPE)": [
                "Does TUPE apply, and is anonymised employee liability information provided?",
                "Are incumbent staff costs, pensions (including any public sector scheme) and terms provided?",
            ],
        },
        "off_topic": r"\bapis?\b|data quality|sprint|agile|user stor",
    },
    "lease": {
        "label": "Lease, concession and community asset",
        "prompts": {
            "Scope and specification": [
                "Is the demise defined (rooms, exclusive and shared areas, car park, external areas)?",
                "Is an inventory of furniture, kitchen and AV equipment provided, and who owns it?",
                "Are permitted uses, opening hours and community-use targets stated?",
                "Must the centre be staffed during all opening hours?",
                "What existing bookings and service contracts (broadband, waste, cleaning) pass to the operator?",
            ],
            "Technical and design": [
                "Are condition surveys, a schedule of condition and the defects history provided?",
                "Are planning use class, any Community Use Scheme and premises licence conditions stated?",
                "Who is the fire-safety responsible person, and what are the evacuation arrangements?",
            ],
            "Site, access and safety": [
                "How is shared use with other occupiers (exclusive rooms, damage, opening and locking) managed?",
                "What restrictions and safeguarding rules apply on a shared school site?",
                "Who is responsible for landscaping, gritting and external lighting?",
            ],
            "Commercial and pricing": [
                "Is the rent model stated (peppercorn, stepped, rent-free period, turnover rent)?",
                "Is a breakdown of running costs (utilities, rates, insurance, cleaning) provided?",
                "Do the documents agree on who pays utilities and cleaning?",
                "Is historic booking income and usage provided?",
                "How are hire rates approved, and can they rise each year?",
                "How are business rates and any relief handled?",
                "Is VAT charged on rent; has the landlord opted to tax?",
                "How is any solar PV output and the utilities recharge handled?",
            ],
            "Contract, liability and insurance": [
                "Are the Heads of Terms complete (term, breaks, rent review, renewal rights, yielding up)?",
                "Is the lease contracted out of the Landlord and Tenant Act 1954?",
                "Who insures the building and contents, with what excess and tenant's cover levels?",
                "Is there a sinking fund; are statements provided; what may it be spent on and who covers a shortfall?",
                "Who repairs what (full repairing, internal only, landlord's structure)?",
            ],
            "Eligibility and evaluation": [
                "What financial evidence is accepted instead of three years of audited accounts?",
            ],
            "Programme and third-party dependencies": [
                "What is the timetable to preferred operator, lease completion and opening?",
            ],
            "Social value": [
                "How are community benefit and social value measured and reported?",
            ],
        },
        "off_topic": r"\bapis?\b|data quality|sprint|agile|liquidated damages|retention (sum|release)|practical completion",
    },
    "professional": {
        "label": "Professional services and consultancy",
        "prompts": {
            "Scope and specification": [
                "Are the deliverables, their format and acceptance criteria stated?",
                "Are the volume of work, number of sites, reports or meetings stated?",
                "What data, documents and people will the buyer make available, and when?",
            ],
            "Technical and design": [
                "Are the standards, methods or professional bodies the work must follow stated?",
                "Are key personnel named roles, and may they be substituted?",
            ],
            "Commercial and pricing": [
                "Is the pricing basis (fixed fee, day rates, milestones) stated, and are expenses included?",
                "Are payment milestones and terms stated?",
                "Is VAT treatment stated?",
            ],
            "Contract, liability and insurance": [
                "Who owns the intellectual property in the deliverables?",
                "Are professional indemnity and other insurance levels stated?",
                "Is the liability cap stated?",
            ],
            "Programme and third-party dependencies": [
                "Are the start date, milestones and end date stated and achievable with the buyer's inputs?",
            ],
            "Social value": [
                "Is social value scored, with which themes and measures?",
            ],
        },
        "off_topic": r"\btupe\b|first[- ]time[- ]fix|\bbms\b",
    },
    "it": {
        "label": "IT and digital",
        "prompts": {
            "Scope and specification": [
                "Are the users, volumes, environments and integrations in scope stated?",
                "Is the current system and its data to be migrated described?",
            ],
            "Technical and design": [
                "Which systems must be integrated with, and are their interfaces documented?",
                "Are hosting, security accreditation (Cyber Essentials, ISO 27001) and data location stated?",
                "Are UK GDPR controller and processor roles stated?",
                "Are availability, support hours and service levels stated?",
            ],
            "Commercial and pricing": [
                "Is the licensing model and who pays for third-party licences stated?",
                "Is the pricing basis (fixed, day rates, subscription) stated, with VAT?",
            ],
            "Contract, liability and insurance": [
                "Which contract terms apply, and who owns the IP and data?",
                "Is the liability cap stated?",
            ],
            "Handover, warranty and maintenance": [
                "Are exit, data return and transition requirements stated?",
                "Is warranty and post-go-live support defined?",
            ],
            "Programme and third-party dependencies": [
                "Are the milestones and the buyer's dependencies (access, data, testers) stated?",
            ],
            "Social value": [
                "Is social value scored, with which themes and measures?",
            ],
        },
        "off_topic": r"\bcdm\b|liquidated damages|asbestos|\bdno\b",
    },
    "health": {
        "label": "Health and social care",
        "prompts": {
            "Scope and specification": [
                "Are the service users, volumes, hours and referral routes stated?",
                "Are staffing ratios, qualifications and supervision requirements stated?",
            ],
            "Technical and design": [
                "Is CQC registration (and for which regulated activity) required by contract start?",
                "Are the case-management system and data-sharing arrangements stated?",
            ],
            "Site, access and safety": [
                "What safeguarding, DBS and incident-reporting rules apply?",
            ],
            "Commercial and pricing": [
                "Is the price basis (block, cost per case, hourly rate) stated, with any uplift?",
                "Are payment terms stated?",
            ],
            "Contract, liability and insurance": [
                "Are the contract term, extensions and the performance regime stated?",
                "Are insurance levels (including medical malpractice) stated?",
            ],
            "Programme and third-party dependencies": [
                "Is the mobilisation period and start date stated?",
            ],
            "Social value": [
                "Is social value scored, with which themes and measures?",
            ],
            "Staff transfer (TUPE)": [
                "Does TUPE apply, and is employee liability information (with pensions) provided?",
            ],
        },
        "off_topic": r"\bcdm\b|liquidated damages|asbestos|\bdno\b|\bapis?\b",
    },
}

_LEASE_WORDS = re.compile(r"heads of terms|\blease\b|\blandlord\b|\btenant'?s? (repair|covenant)|rent review", re.I)


def _cpvs(cpv: str) -> list[str]:
    return re.findall(r"\b\d{8}\b", str(cpv or ""))


def choose_packs(cpv: str, title: str = "", description: str = "", doc_text: str = "") -> list[str]:
    """The packs for a tender (spec stage 4). A tender can use more than one."""
    codes = _cpvs(cpv)
    heads = {c[:2] for c in codes}
    packs: list[str] = []

    def add(p):
        if p not in packs:
            packs.append(p)
    for c in codes:
        two = c[:2]
        if two == "45" or (two == "51" and "45" in heads):
            add("works")
        elif two in ("50", "77", "90") or c.startswith(("7971", "7970", "7972")):  # 797x: security services
            add("fm")
        elif two == "70":
            add("lease")
        elif two in ("71", "73", "79"):
            add("professional")
        elif two in ("48", "72"):
            add("it")
        elif two == "85":
            add("health")
    text = f"{title} {description} {(doc_text or '')[:80000]}"
    if len(set(m.group(0).lower() for m in _LEASE_WORDS.finditer(text))) >= 2 or _LEASE_WORDS.search(f"{title} {description}"):
        add("lease")
    if not packs:  # no usable CPV: from the words
        low = f"{title} {description}".lower()
        if re.search(r"\b(works|refurbish|install|construction|roof|heat pump|\bashp|\bpsds|boiler|heating|solar|\bev charg|retrofit|decarboni[sz])", low):
            add("works")
        elif re.search(r"\b(cleaning|maintenance|security guard|facilities|grounds)", low):
            add("fm")
        elif re.search(r"\b(software|digital|system|platform|it services|cloud)", low):
            add("it")
        elif re.search(r"\b(care|health|clinical|nursing)", low):
            add("health")
        else:
            add("professional")
    return packs


def pack_prompts(packs: list[str]) -> dict[str, list[str]]:
    """Heading -> prompts, the common ones first, then each chosen pack's (staff transfer only for services packs)."""
    out: dict[str, list[str]] = {h: list(COMMON.get(h, [])) for h, _ in HEADINGS}
    for p in packs:
        for h, items in PACKS[p]["prompts"].items():
            out[h] += [x for x in items if x not in out[h]]
    if not any(p in packs for p in ("fm", "health")):
        out["Staff transfer (TUPE)"] = []
    return out


# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------

GENERATOR = """You are a UK public-sector bid manager reviewing a tender pack before the clarification deadline. Using only
the documents provided, list every question a careful bidder should ask the buyer. For each question you must:
1. cite the document and section it arises from;
2. quote the words that create the uncertainty (max 30 words);
3. ask one clear, neutral question that the buyer can answer definitively;
4. state why the answer changes eligibility, price, programme, score or risk.
Do not ask for information the documents already give. Do not reveal the bidder's price, solution or strategy; the
answer will be shared with all bidders. Use the buyer's own terms. Only ask about staff transfer, KPIs, IT integration
or data protection if the documents make them relevant. Return JSON matching the schema."""

SCHEMA = """{"questions": [{"heading": "<one of the headings below>", "priority": "Critical|High|Medium|Low",
  "source": [{"doc": "ITT", "section": "1.4.2", "page": 3}], "quote": "words from the document (max 30)",
  "issue": "what is unclear, in one line", "question": "the question to send",
  "why_it_matters": "eligibility, price, programme, score or risk", "assumption_if_unanswered": "We assume ..."}],
 "nothing_to_ask": ["<headings checked where the pack is clear>"]}"""

PRIORITY_RULES = """Priority: Critical = affects eligibility or compliance, or more than about 5% of the price, or any
contradiction on deadlines or addresses. High = affects price, programme or score. Medium = useful to know. Low = housekeeping."""

CONTRADICTION_RULES = """Find, in the documents below, every place where:
1. the same fact has different values in different places (dates, times, email addresses, values, durations);
2. a document is listed in the pack (a document register or list of annexes) but is not among the documents received;
3. responsibility conflicts: "by others" in one place, "the Contractor shall" in another;
4. a named product is required, but alternatives are permitted elsewhere;
5. a cost is covered by one party in one document and charged to the other in another;
6. a formula or test cannot work as written (e.g. "Tender Price / Turnover >= 2");
7. "may" or "will be confirmed" is used on a cost or risk item with no figure (damages, surveys, provisional sums);
8. a role clashes with another party on site (e.g. Principal Contractor while another project runs concurrently);
9. the procedure wording conflicts with the procedure type (e.g. "further competition" vs "open competition");
10. numbering jumps or pages are missing;
11. the notice's coded data conflicts with the documents (e.g. "Concession" or "not electronic" vs email submission).
Each finding becomes ONE question that quotes BOTH sources (put both quotes in "quote", separated by " | ") and asks which
applies or what is meant. Use the JSON schema below, with "rule": <number>. Return {"questions": []} if there are none."""


def _parse(raw: str) -> dict:
    text = re.sub(r"^```(?:json)?|```$", "", (raw or "").strip(), flags=re.M).strip()
    try:
        data = json.loads(text)
    except Exception:
        m = re.search(r"\{.*\}", text, re.S)
        try:
            data = json.loads(m.group(0)) if m else {}
        except Exception:
            data = {}
    return data if isinstance(data, dict) else {}


def _batches(headings: dict[str, list[str]], n: int = 3) -> list[list[str]]:
    """The headings in n groups of about the same number of prompts (one model call each)."""
    live = [h for h, items in headings.items() if items]
    groups: list[list[str]] = [[] for _ in range(n)]
    sizes = [0] * n
    for h in sorted(live, key=lambda x: -len(headings[x])):
        i = sizes.index(min(sizes))
        groups[i].append(h)
        sizes[i] += len(headings[h])
    return [g for g in groups if g]


def fact_conflict_questions(sheet: dict[str, Any]) -> list[dict]:
    """The fact sheet's own disagreements (stage 3, rule 1), as questions quoting both sources."""
    out = []
    asks = {"clarification_deadline": "Please confirm which clarification deadline applies.",
            "tender_deadline": "Please confirm the tender deadline and the address or portal tenders must be sent to.",
            "submission_method": "Please confirm how and where tenders must be submitted.",
            "clarification_channel": "Please confirm where clarification questions must be sent.",
            "value_ex_vat": "Please confirm the estimated value and whether it includes VAT."}
    for key, ask in asks.items():
        f = sheet.get(key)
        if not f or not f.get("conflict"):
            continue
        vals = f["values"]
        said = "; ".join(f"{v['source']} gives {v.get('shown') or v['value']}" for v in vals)
        out.append({
            "heading": "Process and deadlines" if key != "value_ex_vat" else "Commercial and pricing",
            "priority": "Critical" if key != "value_ex_vat" else "High",
            "source": [{"doc": v["source"]} for v in vals],
            "quote": " | ".join(str(v.get("shown") or v["value"]) for v in vals),
            "issue": f"The {f['label'].lower()} differs between the sources",
            "question": f"({'; '.join(v['source'] for v in vals)}) The {f['label'].lower()} is not the same in every "
                        f"document: {said}. {ask}",
            "why_it_matters": "Missing the real deadline or address can disqualify the tender." if key != "value_ex_vat"
            else "The price is judged against the stated value.",
            "origin": "contradiction",
        })
    return out


def generate(ask: Callable[[str], str], *, tender_context: str, known_facts: str, packs: list[str],
             documents_received: list[str], sheet: dict[str, Any], lang_instruction: str = "",
             extra_rules: str = "") -> dict[str, Any]:
    """Run the contradiction scan and the pack-guided generation in parallel. Returns
    {"questions": [...], "nothing_to_ask": [...], "headings": {heading: prompts}, "failed": n}."""
    headings = pack_prompts(packs)
    calls: list[tuple[str, str]] = []
    received = "\n".join(f"- {n}" for n in documents_received) or "- (none: the notice only)"
    calls.append(("contradiction", f"""{CONTRADICTION_RULES}

DOCUMENTS RECEIVED:
{received}

{known_facts}

SCHEMA: {SCHEMA}
Use "heading" from: {", ".join(h for h, _ in HEADINGS)}.
{PRIORITY_RULES}
Return ONLY JSON.{lang_instruction}

{tender_context}"""))
    for group in _batches(headings):
        checks = "\n".join(f"## {h}\n" + "\n".join(f"- {p}" for p in headings[h]) for h in group)
        calls.append(("pack", f"""{GENERATOR}

Work through each heading below. For every check, look in the documents: ask a question only where the documents leave
it open, unclear or contradictory. List a heading under "nothing_to_ask" when the documents settle every check in it.
Ask as many questions as the documents need: there is no limit.

{checks}

{known_facts}

{PRIORITY_RULES}
{extra_rules}
SCHEMA: {SCHEMA}
Use "heading" from: {", ".join(group)}.
Return ONLY JSON.{lang_instruction}

{tender_context}"""))

    def run(call):
        kind, prompt = call
        try:
            data = _parse(ask(prompt))
        except Exception as exc:  # noqa: BLE001
            print(f"[clarify] {kind} call failed: {exc}")
            errors.append(exc)
            return kind, None
        return kind, data

    errors: list[BaseException] = []
    questions: list[dict] = fact_conflict_questions(sheet)
    nothing: list[str] = []
    failed = 0
    with ThreadPoolExecutor(max_workers=len(calls)) as pool:
        for kind, data in pool.map(run, calls):
            if data is None:
                failed += 1
                continue
            for q in data.get("questions") or []:
                if isinstance(q, dict) and str(q.get("question") or "").strip():
                    q["origin"] = "contradiction" if kind == "contradiction" else q.get("origin") or "pack_prompt"
                    questions.append(q)
            nothing += [h for h in data.get("nothing_to_ask") or [] if isinstance(h, str)]
    return {"questions": questions, "nothing_to_ask": nothing, "headings": headings, "failed": failed, "calls": len(calls),
            "error": errors[0] if errors else None}


# ---------------------------------------------------------------------------
# After the "already answered?" check: filter, merge, rank, number
# ---------------------------------------------------------------------------

def reference_of(q: dict) -> str:
    """'ITT 1.4.2, p 3; Annex A 10' from the source list (or the old free-text reference)."""
    parts = []
    for s in q.get("source") or []:
        if isinstance(s, dict) and s.get("doc"):
            bit = str(s["doc"]).strip()
            if s.get("section"):
                bit += f" {s['section']}"
            if s.get("page"):
                bit += f", p {s['page']}"
            parts.append(bit)
        elif isinstance(s, str) and s.strip():
            parts.append(s.strip())
    ref = "; ".join(dict.fromkeys(parts))
    return ref or str(q.get("reference") or "").strip()


_NO_SOURCE = re.compile(r"^(|n/?a|none|not (mentioned|stated|specified)( in (the )?documents)?|general|unknown)$", re.I)


def has_source(q: dict) -> bool:
    return not _NO_SOURCE.match(reference_of(q).strip().rstrip("."))


def off_topic(q: dict, packs: list[str], doc_text: str = "") -> bool:
    """A question on a topic outside every chosen pack (TUPE on a one-off installation): dropped (spec stage 5.4).
    For the works pack the listed topics are dropped whatever the documents say (spec C3.5)."""
    text = f"{q.get('question') or ''} {q.get('issue') or ''}"
    hits = []
    for p in packs:
        rule = PACKS.get(p, {}).get("off_topic")
        hits.append(bool(rule and re.search(rule, text, re.I)))
    if not hits or not all(hits):  # allowed by at least one chosen pack
        return False
    if "works" in packs:
        return True
    m = re.search(PACKS[packs[0]]["off_topic"], text, re.I)
    return not (m and re.search(re.escape(m.group(0)), doc_text or "", re.I))


def _key_words(q: dict) -> set[str]:
    stop = set("please confirm whether the and for are with that this from will which what when where who how does "
               "there their they any all can may must should would could have has been being into also than then".split())
    return {w for w in re.findall(r"[a-z0-9]{3,}", f"{q.get('question', '')} {q.get('issue', '')}".lower()) if w not in stop}


_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3}


def _better(a: dict, b: dict) -> dict:
    """Of two questions on one topic, keep the clearer (contradiction first, then priority, then the more specific);
    the sources are combined."""
    def score(q):
        return (q.get("origin") != "contradiction", _RANK.get(str(q.get("priority", "")).lower(), 2), -len(reference_of(q)))
    keep, other = (a, b) if score(a) <= score(b) else (b, a)
    srcs = list(keep.get("source") or [])
    for s in other.get("source") or []:
        if s not in srcs:
            srcs.append(s)
    keep["source"] = srcs
    keep.setdefault("merged", []).append(other.get("question", ""))
    return keep


def merge_duplicates(questions: list[dict], threshold: float = 0.6) -> list[dict]:
    out: list[dict] = []
    words: list[set[str]] = []
    for q in questions:
        w = _key_words(q)
        for i, other in enumerate(words):
            if w and other and len(w & other) / len(w | other) >= threshold:
                out[i] = _better(out[i], q)
                words[i] = _key_words(out[i]) | other
                break
        else:
            out.append(q)
            words.append(w)
    return out


def _letter(q: dict) -> str:
    h = str(q.get("heading") or "").strip()
    if h in LETTER:
        return LETTER[h]
    low = h.lower()
    for name, letter in HEADINGS:
        if name.split()[0].lower() in low:
            return letter
    return "T"


def screen(questions: list[dict], packs: list[str], doc_text: str = "") -> tuple[list[dict], list[dict]]:
    """Questions with no source in the documents, or outside every chosen pack, are dropped (spec stage 5).
    Run before the "already answered?" check so that it is not spent on them."""
    kept, dropped = [], []
    for q in questions:
        if not has_source(q):
            dropped.append({"question": q.get("question", ""), "reason": "no source in the documents"})
        elif off_topic(q, packs, doc_text):
            dropped.append({"question": q.get("question", ""), "reason": "outside this tender's sector"})
        else:
            kept.append(q)
    return kept, dropped


def finalise(questions: list[dict], packs: list[str], doc_text: str = "") -> dict[str, Any]:
    """Drop unsourced and off-pack questions, merge duplicates, rank, number by group and mark the top ten.
    Returns {"questions": [...], "dropped": [{"question", "reason"}]}."""
    kept, dropped = screen(questions, packs, doc_text)
    kept = merge_duplicates(kept)
    for q in kept:
        p = str(q.get("priority") or "Medium").capitalize()
        q["priority"] = p if p in ("Critical", "High", "Medium", "Low") else "Medium"
        if q.get("origin") == "contradiction" and _letter(q) == "P":
            q["priority"] = "Critical"  # any contradiction on deadlines or addresses (spec stage 6)
        q["group"] = _letter(q)
        q["group_title"] = GROUP_TITLE[q["group"]]
        q["reference"] = reference_of(q)
        q["bid_impact"] = q.get("why_it_matters") or q.get("bid_impact") or ""
        q["category"] = q.get("heading") or q["group_title"]

    def order(q):
        return (_RANK[q["priority"].lower()], q.get("origin") != "contradiction")
    # numbering: by group, in priority order inside the group
    counters: dict[str, int] = {}
    for q in sorted(kept, key=lambda q: (GROUP_ORDER.index(q["group"]), order(q))):
        counters[q["group"]] = counters.get(q["group"], 0) + 1
        q["ref"] = f"{q['group']}{counters[q['group']]}"
    ranked = sorted(kept, key=lambda q: (order(q), GROUP_ORDER.index(q["group"]), int(q["ref"][1:])))
    for i, q in enumerate(ranked):
        q["send_first"] = i < 10
    # the list itself: in group order, as the email will be
    final = sorted(kept, key=lambda q: (GROUP_ORDER.index(q["group"]), int(q["ref"][1:])))
    for i, q in enumerate(final, 1):
        q["no"] = i
    return {"questions": final, "dropped": dropped}


def coverage(questions: list[dict], nothing_to_ask: list[str], headings: dict[str, list[str]]) -> list[dict]:
    """Each heading of the checklist: how many questions, or that it was checked and nothing needed asking."""
    out = []
    for h, letter in HEADINGS:
        if not headings.get(h):
            continue
        n = sum(1 for q in questions if (q.get("heading") or "") == h)
        status = "questions" if n else ("nothing to ask" if h in nothing_to_ask else "no questions")
        out.append({"heading": h, "letter": letter, "count": n, "status": status})
    return out


def summary_text(questions: list[dict], cov: list[dict], packs: list[str], notice_only: bool) -> str:
    n = len(questions)
    contra = sum(1 for q in questions if q.get("origin") == "contradiction")
    crit = sum(1 for q in questions if q.get("priority") == "Critical")
    groups = len({q.get("group") for q in questions})
    labels = " and ".join(PACKS[p]["label"] for p in packs)
    text = (f"{n} question{'s' if n != 1 else ''} across {groups} group{'s' if groups != 1 else ''}, "
            f"checked against the {labels} pack{'s' if len(packs) > 1 else ''}. "
            f"{contra} come{'s' if contra == 1 else ''} from contradictions between documents; {crit} "
            f"{'is' if crit == 1 else 'are'} critical. The ten marked \"Send first\" matter most.")
    if notice_only:
        text += (" Only the notice could be read, so there are fewer questions than the full tender pack would give: "
                 "upload the pack for a full analysis.")
    return text


_COUNT = re.compile(r"\b(\d+|(?:twenty|thirty|forty|fifty)(?:-[a-z]+)?|one|two|three|four|five|six|seven|eight|nine|ten|"
                    r"eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)"
                    r"(\s+(?:[A-Za-z-]+\s+){0,2})(questions?)\b", re.I)


def align_count(text: str, n: int) -> str:
    """The executive summary says how many questions there are; the number must be the number listed (spec C5.5).
    The first count of questions is corrected; a summary with no count gets one."""
    text = str(text or "").strip()
    word = "question" if n == 1 else "questions"
    if _COUNT.search(text):
        return _COUNT.sub(lambda m: f"{n}{m.group(2)}{word}", text, count=1)
    return (f"{n} {word} listed. " + text).strip()


def letter_body(questions: list[dict]) -> list[str]:
    """The questions for the email: under group headings, numbered by ref, the source in brackets first (spec section 6)."""
    lines: list[str] = []
    n = 0
    for g in GROUP_ORDER:
        group = [q for q in questions if q.get("group") == g]
        if not group:
            continue
        n += 1
        lines.append(f"{n}. {GROUP_TITLE[g]}")
        for q in group:
            src = q.get("reference") or ""
            text = q.get("question", "")
            lines.append(f"{q['ref']}. {f'({src}) ' if src and not text.startswith('(') else ''}{text}")
        lines.append("")
    return lines
