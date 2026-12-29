"""Clarification questions, batch C3 of the developer specification (7 Dec 2026).

* Sector question packs chosen from the CPV codes and the documents (stage 4), instead of the generic specialist
  "agents". Each pack is a list of checks against the documents under the 12 coverage headings.
* The contradiction and gap scan (stage 3): the fact sheet's disagreements become questions at once; the documents are
  scanned for the other rules (missing documents, "by others" vs "the Contractor shall", named product vs alternatives...).
* After the "already answered?" check (batch C2): questions with no source, or on topics outside the chosen packs, are
  dropped; questions on the same topic are merged; the rest are ranked, numbered by group (P1, E1, T1 ...) and the top
  ten are marked "Send first".
* One AI request returns at most a handful of questions, the ones that matter most (29 Dec): asked for "as many as needed",
  six of seven replies on Tessa's documents ran into the length limit and were lost.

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

# 8 Dec (Colchester review, rule 3): the questions sit in eleven sections, A to K, numbered within each (A1, A2 ... K5).
SECTIONS: list[tuple[str, str]] = [
    ("A", "Tender process and documents"),
    ("B", "Eligibility (PSQ)"),
    ("C", "Evaluation"),
    ("D", "Scope and specification"),
    ("E", "Quantities and pricing"),
    ("F", "Contract and risk"),
    ("G", "Residents, users and access"),
    ("H", "Health, safety and CDM"),
    ("I", "Programme and mobilisation"),
    ("J", "Handover, warranty and compliance"),
    ("K", "Payment and social value"),
]
HEADINGS: list[tuple[str, str]] = [(name, letter) for letter, name in SECTIONS]
LETTER = dict(HEADINGS)
GROUP_TITLE = {letter: name for letter, name in SECTIONS}
GROUP_ORDER = "".join(letter for letter, _ in SECTIONS)
# Analyses saved before 8 Dec were grouped P, E, T, S, C, L, H: their outputs keep those titles
LEGACY_GROUP_TITLE = {"P": "Tender process and deadlines", "E": "Eligibility and evaluation", "T": "Scope and technical",
                      "S": "Site, safety and safeguarding", "C": "Commercial", "L": "Contract, risk and funding",
                      "H": "Handover, warranty and maintenance"}
LEGACY_GROUP_ORDER = "PETSCLH"

# The packs were first written under twelve headings; each check is filed under its A-K section here, by its words.
_OLD_TO_SECTION: dict[str, tuple[str, list[tuple[str, str]]]] = {
    "Process and deadlines": ("A", []),
    "Eligibility and evaluation": ("B", [(r"weight|scor|word or page|page limit|variant|abnormally low|tie|price/quality", "C")]),
    "Scope and specification": ("D", [(r"quantit|volume|historic|provisional sum|daywork|pricing schedule|in the fixed price", "E")]),
    "Technical and design": ("D", [(r"accreditation|registration", "B")]),
    "Site, access and safety": ("H", [(r"\bcdm\b|asbestos|principal (designer|contractor)|fire", "H"),
                                      (r"access|hours|occupied|in use|shared|key holding|parking|welfare|storage|deliver|"
                                       r"dbs|safeguard|segregat|vetting|landscap|gritting", "G")]),
    "Commercial and pricing": ("E", [(r"payment|invoic|valuation|retention", "K")]),
    "Contract, liability and insurance": ("F", []),
    "Funding or grant conditions": ("K", []),
    "Programme and third-party dependencies": ("I", []),
    "Handover, warranty and maintenance": ("J", []),
    "Social value": ("K", []),
    "Staff transfer (TUPE)": ("F", []),
}


def section_of(old_heading: str, prompt: str = "") -> str:
    """The A-K section for a check written under one of the old headings (or a heading the AI returned)."""
    h = str(old_heading or "").strip()
    if h in LETTER:
        return LETTER[h]
    default, rules = _OLD_TO_SECTION.get(h, ("", []))
    for pattern, letter in rules:
        if re.search(pattern, prompt or "", re.I):
            return letter
    if default:
        return default
    low = h.lower()
    for letter, name in SECTIONS:  # "Eligibility" / "Payment" ... from the AI's own wording
        if low and (low in name.lower() or name.split()[0].lower().strip(",") in low):
            return letter
    return "D"


def _to_sections(prompts: dict[str, list[str]]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for old, items in prompts.items():
        for item in items:
            name = GROUP_TITLE[section_of(old, item)]
            if item not in out.setdefault(name, []):
                out[name].append(item)
    return out


COMMON = {
    "Tender process and documents": [
        "Do the notice, the ITT and the custom tender details give the same tender deadline, time and submission portal?",
        "Is the clarification deadline stated, and the only channel and named contact for questions?",
        "Are site visits or sample properties offered, when, and must they be booked? Does the Form of Tender or "
        "ITT say the bidder has visited the site when no visit is arranged?",
        "Is the procedure (open, competitive flexible, framework call-off, below threshold) stated consistently?",
        "If it is a framework call-off or further competition: which framework and lot must bidders be on?",
        "Are the submission format, file types, size limits and naming rules stated?",
        "Are tender validity period and the award and contract start dates stated?",
    ],
    "Eligibility (PSQ)": [
        "Are the insurance levels required (employer's, public, product liability, professional indemnity for design) "
        "stated in the PSQ, and must they be held at tender or only at award?",
        "Are the financial tests (turnover, ratios, credit score) stated so that they can be met as written, and what "
        "happens if one is not met (parent guarantee, other evidence)?",
        "Is it clear what evidence is accepted for a company without audited accounts or a credit score?",
        "Which accreditations are mandatory (e.g. CHAS/SafeContractor, ISO 9001/14001/45001, trade schemes), and are "
        "equivalents accepted?",
        "Are subcontracting, consortium and supply-chain evidence rules stated?",
        "Are the Procurement Act 2023 exclusion and debarment grounds, and self-cleaning evidence, explained?",
    ],
    "Evaluation": [
        "Are the price/quality split, question weightings and sub-weightings stated, and do the numbers add up?",
        "Is it clear how item scores (e.g. 0-5) convert to section points, and is there a minimum quality threshold?",
        "Is it clear how price is scored (lowest price, formula), how abnormally low tenders are handled and how ties are broken?",
        "Are word or page limits, and whether appendices are allowed, stated for each scored question?",
        "Is social value scored, with what weighting and which measures (e.g. TOMs)?",
        "Are variant or alternative bids allowed, and how are they evaluated against the base bid?",
    ],
}

PACKS: dict[str, dict[str, Any]] = {
    "works": {
        "label": "Construction and building works",
        "prompts": {
            "Scope and specification": [
                "Are the materials, products and finishes specified, and are named products mandatory or may equivalents be offered?",
                "Who surveys and measures, and who carries the risk if a measurement is wrong?",
                "Are making good, builder's work, decoration and removal and disposal of redundant items in scope?",
                "Where the documents say 'by others', is it clear who the others are and when they do it?",
                "Does any 'by others' item appear elsewhere as 'the Contractor shall'?",
                "Are planning, conservation-area or listed-building consents in place, and who obtains any still needed?",
                "Are waste, recycling and site-clearance requirements stated?",
            ],
            "Quantities and pricing": [
                "Are the quantities, property or unit numbers stated, and consistent between the documents?",
                "Is the pricing basis (lump sum, schedule of rates) stated, and how are items missing from the schedule priced?",
                "Are daywork, variation and provisional-sum rates stated?",
                "Is price fixed for the whole term, or is there indexation for extension years?",
                "Is the stated value annual or for the whole term, and does it include VAT and any fees?",
            ],
            "Contract and risk": [
                "Which form of contract applies, are the buyer's amendments published, and does it suit the way the work is called off?",
                "Are liquidated damages stated (rate, cap, start)?",
                "Are retention and the defects period stated?",
                "Is a performance bond, parent company guarantee or collateral warranty required, at what value and in what form?",
                "Is the estimated contract value stated (per year and for the whole term)? Fees, bonds and insurance "
                "levels that depend on it cannot be priced without it.",
                "Where a single-project contract form (e.g. JCT Minor Works) is used for a term with extension years, "
                "which form governs the extension years, and how are individual works instructed (orders, call-offs)?",
                "Are the insurance levels (employer's, public, professional indemnity) proportionate, and is professional "
                "indemnity needed when the contractor carries no design responsibility?",
                "Who carries design liability, and is design-and-build or professional indemnity cover needed?",
                "Are the term, extension mechanism and break options stated?",
            ],
            "Health, safety and CDM": [
                "Who are the CDM client, Principal Designer and Principal Contractor?",
                "Is pre-construction information provided, including asbestos registers and refurbishment/demolition surveys?",
                "Who pays for asbestos removal or unforeseen conditions found during the works?",
                "Are scaffolding, access equipment and working-at-height requirements stated?",
                "Is a design risk assessment provided?",
            ],
            "Residents, users and access": [
                "What working hours, deliveries, storage and welfare arrangements apply?",
                "Which areas stay in use during the works, and what segregation is required?",
                "What DBS or safeguarding checks apply to operatives?",
            ],
            "Programme and mobilisation": [
                "Are the start date, annual programme volumes and completion dates stated?",
                "Does the Form of Tender ask for a start date or completion period (weeks) that the documents fix "
                "elsewhere (e.g. a stated contract start date), and which applies?",
                "Are manufacturing lead times allowed for, and how and when are orders released?",
                "Are KPIs and progress reporting required, and how often?",
                "Do third-party works (DNO, gas, water) sit on the critical path, and what happens if they are late?",
            ],
            "Handover, warranty and compliance": [
                "Which Building Regulations sign-offs and certificates must be supplied, and by whom?",
                "Are product guarantees and workmanship warranties (length, backing, insurance) stated?",
                "What goes in the handover pack, and is customer-satisfaction evidence required?",
                "Are defects response times stated?",
            ],
            "Payment and social value": [
                "How are payment applications and valuations made, and what evidence is needed for each property or stage?",
                "Are payment terms and retention release stated?",
                "Is registration or reporting through a social value platform required, and who pays its fee?",
                "Are local labour, apprentices or other social value commitments required?",
                "Where social value is returned through a separate portal, does a nil or late social value return still "
                "allow a compliant bid, or is the bid excluded?",
            ],
        },
        "off_topic": r"\btupe\b|staff transfer|service credit|first[- ]time[- ]fix|"
                     r"governance (board|model|structure)|project board|steering (group|committee)|\bapis?\b|"
                     r"data quality|data standard|data (owner|ownership|retention)|sprint|agile|user stor|"
                     r"iso ?27001|cyber essentials|encryption|penetration test",
    },
    "housing": {
        "label": "Planned works in occupied homes (social housing)",
        "prompts": {
            "Residents, users and access": [
                "What resident liaison is expected (named liaison officer, letters, notice periods before a visit)?",
                "What is the no-access procedure, how many attempts are required, and who pays for aborted visits?",
                "How are vulnerable residents identified and supported, and will the landlord share that information?",
                "Are leaseholders included, and has any Section 20 consultation been done (or must the contractor support it)?",
                "Are working hours in occupied homes, protection of furniture and daily clean-up stated?",
            ],
            "Quantities and pricing": [
                "Is a property list with addresses and archetypes (house, flat, block, storeys) provided?",
                "How many properties or units are expected in each year of the term, and is any volume guaranteed?",
            ],
            "Health, safety and CDM": [
                "Are asbestos surveys provided for each property, and who arranges them for properties without one?",
                "In blocks, which Building Safety Act duties apply and who is the Accountable Person?",
            ],
            "Handover, warranty and compliance": [
                "Is resident satisfaction measured, and does it affect payment or KPIs?",
            ],
        },
        "off_topic": r"\btupe\b|\bapis?\b|sprint|agile|iso ?27001|cyber essentials",
    },
    "windows": {
        "label": "Windows and doors",
        "prompts": {
            "Scope and specification": [
                "Which window and door types, materials (uPVC, aluminium, timber) and colours are required?",
                "Which U-values and Part L standard must be met?",
                "Is PAS 24 or Secured by Design security required for windows and doors?",
                "Are trickle vents required to meet Part F, and where?",
                "Are fire-rated flat entrance doors (FD30S) in scope, with what certification and third-party installation scheme?",
                "Are cills, cavity closers, internal and external making good and redecoration included?",
                "Who removes and disposes of the old frames and glass, and are waste transfer notes or recycling "
                "evidence required?",
            ],
            "Health, safety and CDM": [
                "Must every opening be made safe, weathertight and secure on the day the old window or door is removed?",
                "Are asbestos surveys provided for the window and door surrounds (e.g. boards, mastics, soffits), and "
                "what happens if asbestos is found mid-installation?",
            ],
            "Handover, warranty and compliance": [
                "Must installations be certified through FENSA or Certass (or an equivalent competent person scheme)?",
                "What product guarantee is required (e.g. 10 years), and must it be insurance-backed?",
            ],
            "Eligibility (PSQ)": [
                "Is FENSA/Certass membership, or another competent person scheme, a pass/fail requirement?",
            ],
        },
        "off_topic": r"\btupe\b|\bapis?\b|sprint|agile|iso ?27001|cyber essentials",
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

COMMON = _to_sections(COMMON)
for _p in PACKS.values():
    _p["prompts"] = _to_sections(_p["prompts"])

_WINDOWS_WORDS = re.compile(r"\bwindows?\b[^.]{0,40}\bdoors?\b|\bdoors?\b[^.]{0,40}\bwindows?\b|\bglazing\b|\bfenestration\b|"
                            r"\b(fire|entrance|front) doors?\b", re.I)
_HOUSING_WORDS = re.compile(r"housing stock|social housing|council (homes|housing|properties|dwellings)|housing association|"
                            r"\btenanted\b|\bresidents?'? homes|\bleaseholders?\b|\bdwellings\b|occupied (homes|properties|dwellings)|"
                            r"\bhousing (repairs|maintenance|improvement|programme)|decent homes", re.I)
_WORKS_WORDS = re.compile(r"\b(works|replacement|refurbish|install|construction|roof|retrofit|repairs?)\b", re.I)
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
    if any(c.startswith(("45421", "44221", "4542113", "4542114")) for c in codes) or _WINDOWS_WORDS.search(f"{title} {description}"):
        add("works")
        add("windows")
    if len(set(m.group(0).lower() for m in _LEASE_WORDS.finditer(text))) >= 2 or _LEASE_WORDS.search(f"{title} {description}"):
        add("lease")
    if ("works" in packs or _WORKS_WORDS.search(f"{title} {description}")) and _HOUSING_WORDS.search(text):
        add("works")
        add("housing")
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
    # 9 Dec (A6): a lease or concession alone does not get the general procurement checklist (tender validity,
    # CHAS/ISO, exclusion grounds, abnormally low tenders, tie-breaks)
    from tender_app.clarify_accuracy import lease_only, _GENERIC_PROCUREMENT
    if lease_only(packs):
        out = {h: [x for x in items if not _GENERIC_PROCUREMENT.search(x)] for h, items in out.items()}
    for p in packs:
        for h, items in PACKS[p]["prompts"].items():
            out[h] += [x for x in items if x not in out[h]]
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
answer will be shared with all bidders. Use the buyer's own terms. Never ask the buyer to provide, issue or publish a
document the pack refers to (the bidder downloads it from the portal); never assume a contract term, value or date the
documents do not state (say what they state, e.g. "1 year + 1 + 1"). Only ask about staff transfer, KPIs, IT integration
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
2. (not a question) a document is listed or referred to in the pack (a document register, a list of annexes, "see the
   Pricing Document") but is not among the documents received: add it to "missing_documents" as
   {"name": "its name as the pack gives it", "cited_in": "document and section"} and do NOT write a question about it:
   the bidder downloads it from the portal;
3. responsibility conflicts: "by others" in one place, "the Contractor shall" in another;
4. a named product is required, but alternatives are permitted elsewhere;
5. a cost is covered by one party in one document and charged to the other in another;
6. a formula or test cannot work as written (e.g. "Tender Price / Turnover >= 2");
7. "may" or "will be confirmed" is used on a cost or risk item with no figure (damages, surveys, provisional sums);
8. a role clashes with another party on site (e.g. Principal Contractor while another project runs concurrently);
9. the procedure wording conflicts with the procedure type (e.g. "further competition" vs "open competition");
10. pages or whole sections are missing;
11. the notice's coded data conflicts with the documents (e.g. "Concession" or "not electronic" vs email submission).
Each other finding becomes ONE question that quotes BOTH sources (put both quotes in "quote", separated by " | ") and asks which
applies or what is meant. Report only a real disagreement that changes what a bidder must do or price. Work totals out yourself:
weightings that add up are not a finding, nor is the same thing under a slightly different heading, a wrong cross-reference, or a
figure that is split in one place and given as a total in another. Report at most {limit} findings, the most serious first.
Use the JSON schema below, with "rule": <number>, plus "missing_documents": [...].
Return {"questions": [], "missing_documents": []} if there are none."""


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


# 29 Dec: every AI reply of a run was blank or cut off, _parse read each as {} ("nothing to ask"), and the bidder got the
# built-in checks alone with no warning and the full charge. A reply that cannot be used is now told from "no questions".
ASK_TRIES = 3
_AGAIN = {
    "cut off": ("Your previous reply was too long and was cut off. Reply again with the complete JSON: only the questions that "
                "matter most, each quote under 20 words and every other text one short sentence."),
    "": "Your previous reply could not be read. Reply again with ONLY the complete JSON, no other text.",
}


MAX_FINDINGS = 6   # contradictions in one run


def per_reply(calls: int) -> int:
    """How many questions one request may return: about 36 over the whole pack, between 3 and 8 each. A question takes about
    300 tokens, so the reply stays well inside the limit of 6,000."""
    return max(3, min(8, round(36 / max(1, calls))))


def most_important(questions: list[dict], n: int) -> list[dict]:
    """The first n by priority, in the order given: a reply that ignores the limit does not swamp the list."""
    rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    keep = sorted(range(len(questions)),
                  key=lambda i: (rank.get(str(questions[i].get("priority") or "").lower(), 2), i))[:n]
    return [questions[i] for i in sorted(keep)]


def read_reply(raw: Any, kind: str = "pack") -> tuple[dict, str]:
    """(the reply as a dict, "") when it can be used; else (what could be saved of it, why it cannot be used)."""
    from tender_app.llm_json import parse_llm_json_checked
    if not str(raw or "").strip():
        return {}, "blank"
    try:
        data, cut = parse_llm_json_checked(str(raw))
    except (ValueError, RecursionError):
        return {}, "not JSON"
    if isinstance(data, list):
        data = {"questions": data}
    if not isinstance(data, dict):
        return {}, "not JSON"
    if cut:
        # the last question may stop half way: only whole ones are kept
        qs = data.get("questions")
        data["questions"] = [q for q in (qs[:-1] if isinstance(qs, list) else [])]
        data["nothing_to_ask"] = []
        return data, "cut off"
    if not isinstance(data.get("questions"), list) and not data.get("nothing_to_ask") and not data.get("missing_documents"):
        return {}, "no question list"
    if kind == "pack" and not data.get("questions") and not data.get("nothing_to_ask"):
        return data, "empty"  # neither a question nor a heading that is settled
    return data, ""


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
    what = {"clarification_deadline": "clarification deadline", "tender_deadline": "tender deadline",
            "submission_method": "submission method", "clarification_channel": "address for questions",
            "value_ex_vat": "estimated value"}

    def short_value(v: dict) -> str:
        """Whole clauses only: text sent to the buyer is never cut mid-sentence ("for …;" in the 8 Dec re-test)."""
        text = " ".join(str(v.get("shown") or v["value"]).split()).rstrip(" ;,")
        if len(text) <= 240:
            return text
        head = text[:240]
        cut = max(head.rfind("; "), head.rfind(". "), head.rfind(", "))
        return (head[:cut] if cut > 60 else head.rsplit(" ", 1)[0]).rstrip(" ;,.") + " (and more)"

    def who(v: dict) -> str:
        names = []
        for part in str(v["source"]).split(";"):
            doc, secs = _split_where(part.strip())
            name = short_doc(doc) + (f" {' and '.join(secs)}" if secs else "")
            if name not in names:
                names.append(name)
        return " and ".join(names)
    for key, ask in asks.items():
        f = sheet.get(key)
        if not f or not f.get("conflict"):
            continue
        vals = f["values"]
        said = "; ".join(f"{who(v)} gives {short_value(v)}" for v in vals)
        out.append({
            "heading": "Process and deadlines" if key != "value_ex_vat" else "Commercial and pricing",
            "priority": "Critical" if key != "value_ex_vat" else "High",
            "source": [{"doc": v["source"]} for v in vals],
            "from_facts": True,  # both values were read and compared: not checked again
            "quote": " | ".join(str(v.get("shown") or v["value"]) for v in vals),
            "issue": f"The {f['label'].lower()} differs between the sources",
            "question": f"The sources give different values for the {what[key]}: {said}. {ask}",
            "why_it_matters": "Missing the real deadline or address can disqualify the tender." if key != "value_ex_vat"
            else "The price is judged against the stated value.",
            "origin": "contradiction",
            "from_facts": True,  # its quotes are the fact sheet's values, not passages (9 Dec evening citation check)
        })
    return out


NOTICE_ONLY_RULES = """THE TENDER PACK HAS NOT BEEN READ: it is on the buyer's portal behind a login, and only the notice is
below. Ask ONLY about what the notice itself states and leaves contradictory or unclear (procedure and eligibility,
deadlines, the channel, a right reserved by the buyer, dates that do not agree). Do NOT ask for anything the tender pack
normally contains (specification, drawings, surveys, pricing schedule, contract terms, insurance, payment, warranties,
evaluation sub-criteria, word limits, file formats): those are answered by the pack, so list those headings under
"nothing_to_ask". Never ask about the value, VAT or the price/quality weighting the notice states."""


class UnusableReply(RuntimeError):
    """The AI answered, but with nothing that can be read. 503: the run says "try again" and the charge goes back."""
    status_code = 503


def generate(ask: Callable[[str], str], *, tender_context: str, known_facts: str, packs: list[str],
             documents_received: list[str], sheet: dict[str, Any], lang_instruction: str = "",
             extra_rules: str = "", slice_contexts: list[str] | None = None, notice_only_portal: bool = False,
             max_workers: int = 10) -> dict[str, Any]:
    """Run the contradiction scan and the pack-guided generation in parallel. ``tender_context`` holds the core of the
    pack (for comparing documents); ``slice_contexts`` the whole pack in parts that the AI service accepts, each worked
    through against every heading. Returns
    {"questions": [...], "nothing_to_ask": [...], "headings": {heading: prompts}, "failed": n, "incomplete": n}.
    ``failed`` counts the calls that gave nothing usable after ASK_TRIES tries; ``incomplete`` adds those cut off each time
    (their whole questions are kept)."""
    headings = pack_prompts(packs)
    slice_contexts = slice_contexts or [tender_context]
    if notice_only_portal:
        extra_rules = f"{extra_rules}\n{NOTICE_ONLY_RULES}".strip()
        slice_contexts = slice_contexts[:1]
    calls: list[tuple[str, str]] = []
    received = "\n".join(f"- {n}" for n in documents_received) or "- (none: the notice only)"
    calls.append(("contradiction", f"""{CONTRADICTION_RULES.replace("{limit}", str(MAX_FINDINGS))}

DOCUMENTS RECEIVED:
{received}

{known_facts}

SCHEMA: {SCHEMA}
Use "heading" from: {", ".join(h for h, _ in HEADINGS)}.
{PRIORITY_RULES}
Return ONLY JSON.{lang_instruction}

{tender_context}"""))
    many = len(slice_contexts) > 1
    groups = _batches(headings, 2 if many else 3)
    limit = per_reply(len(groups) * len(slice_contexts))
    for part, context in enumerate(slice_contexts):
        part_rule = (f"These documents are PART {part + 1} OF {len(slice_contexts)} of the pack; the other parts are checked "
                     "separately. Ask about what THIS part leaves open, unclear or contradictory; only list a heading under "
                     "\"nothing_to_ask\" if this part settles every check in it.") if many else ""
        for group in groups:
            checks = "\n".join(f"## {h}\n" + "\n".join(f"- {p}" for p in headings[h]) for h in group)
            calls.append(("pack", f"""{GENERATOR}

Work through each heading below. For every check, look in the documents: ask a question only where the documents leave
it open, unclear or contradictory. List a heading under "nothing_to_ask" when the documents settle every check in it.
Return at most {limit} questions, the ones whose answers most affect eligibility, price, programme, score or risk; one question
per subject. Fewer is fine. Never ask whether something the documents state is the only one, is final or still applies. {part_rule}

{checks}

{known_facts}

{PRIORITY_RULES}
{extra_rules}
SCHEMA: {SCHEMA}
Use "heading" from: {", ".join(group)}.
Return ONLY JSON.{lang_instruction}

{context}"""))

    def run(call):
        kind, prompt = call
        best: dict = {}
        why = ""
        for attempt in range(ASK_TRIES):
            try:
                # the note goes last, so the long part of the prompt stays the same as in the first try
                raw = ask(prompt if not attempt else f"{prompt}\n\n{_AGAIN.get(why, _AGAIN[''])}")
            except Exception as exc:  # noqa: BLE001
                print(f"[clarify] {kind} call failed: {exc}")
                errors.append(exc)
                return kind, (best if best.get("questions") else None), "failed"
            data, why = read_reply(raw, kind)
            if not why:
                return kind, data, ""
            if len(data.get("questions") or []) >= len(best.get("questions") or []):
                best = data
            text = str(raw or "")
            print(f"[clarify] {kind} reply not usable: {why}, {len(text)} characters, ends {text[-60:]!r} "
                  f"(try {attempt + 1}/{ASK_TRIES})")
            if why == "empty" and attempt:
                return kind, data, "empty"  # said twice: this part has nothing to ask
        if best.get("questions"):
            return kind, best, "cut off"
        errors.append(UnusableReply(f"The AI service did not answer properly ({why})."))
        return kind, None, "failed"

    errors: list[BaseException] = []
    from tender_app.clarify_facts import without_form
    questions: list[dict] = fact_conflict_questions(without_form(sheet or {}))
    nothing: list[str] = []
    missing: list = []
    failed = cut = empty = answered = 0
    asked_in: dict[str, int] = {}
    nothing_votes: dict[str, int] = {}
    with ThreadPoolExecutor(max_workers=max(1, min(max_workers, len(calls)))) as pool:
        for kind, data, state in pool.map(run, calls):
            if data is None:
                failed += 1
                continue
            cut += state in ("cut off", "failed")
            empty += state == "empty"
            answered += kind == "pack" and state != "empty"
            got = [q for q in data.get("questions") or [] if isinstance(q, dict) and str(q.get("question") or "").strip()]
            for q in most_important(got, MAX_FINDINGS if kind == "contradiction" else limit):
                q["origin"] = "contradiction" if kind == "contradiction" else q.get("origin") or "pack_prompt"
                questions.append(q)
                asked_in[str(q.get("heading") or "")] = 1
            for d in data.get("missing_documents") or []:
                if isinstance(d, (dict, str)):
                    missing.append(d)
            for h in data.get("nothing_to_ask") or []:
                if isinstance(h, str):
                    nothing_votes[h] = nothing_votes.get(h, 0) + 1
    # With the pack read in parts, a heading is "nothing to ask" only when no part raised a question under it
    nothing = [h for h in nothing_votes if h not in asked_in] if many else list(nothing_votes)
    # One part with nothing to ask is believed; every part saying so is not an answer
    if empty and not answered:
        failed += empty
        errors.append(UnusableReply("The AI service did not answer properly (every reply was empty)."))
    return {"questions": questions, "nothing_to_ask": nothing, "headings": headings, "failed": failed, "calls": len(calls),
            "incomplete": failed + cut, "answered": answered,  # answered: the parts of the pack that were worked through
            "missing_documents": missing,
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


_DOC_PREFIX = re.compile(r"^((?:Annex|Appendix|Schedule|Attachment|Document|Doc|Lot)\s*(?:No\.?\s*)?[A-Z]?[\w]*(?:[-.][\w]+)?)\b", re.I)
_CLAUSE = re.compile(r"^(?:section|clause|para(?:graph)?|cl\.?)?\s*(\d+(?:\.\d+)*[a-z]?|schedule \d+|[A-Z]\d+(?:\.\d+)*)$", re.I)


def short_doc(name: str) -> str:
    """A document's name as a bidder cites it in an email: 'ITT - Sir Roger Manwood's School PSDS4.pdf' -> 'ITT',
    'Annex C-01 Draft Contract.docx' -> 'Annex C-01', 'Find a Tender notice data (published fields)' -> 'Find a Tender
    notice'."""
    n = re.sub(r"\.(pdf|docx?|xlsx?|xlsm|txt|csv|rtf|odt)\b", "", " ".join(str(name or "").split()), flags=re.I).strip()
    n = " ".join(n.replace("_", " ").split())  # "PA_-_..._-_Bidder_Response_-_SVP" as saved by some portals and browsers
    low = n.lower()
    if low.startswith("not covered in") or low.startswith("not stated in"):
        return n  # the documents are silent: said as such, not shortened to "ITT" (8 Dec re-test)
    if low.startswith("find a tender") or low.startswith("contracts finder"):
        return "Find a Tender notice" if low.startswith("find") else "Contracts Finder notice"
    if low == "notice" or low.startswith("notice "):
        return "Notice"
    if re.match(r"^(itt|invitation to tender)\b", low):
        return "ITT"
    m = _DOC_PREFIX.match(n)
    if m and re.search(r"\d", m.group(1)):
        return m.group(1)
    # "0509-PA Colchester ... ITT & Bidder Guidance - SVP - PA23 v2" -> "ITT"; "... PSQ - PA23 ..." -> "PSQ"
    for token in ("ITT", "PSQ", "SQ"):
        if re.search(rf"(?<![A-Za-z]){token}(?![A-Za-z])", n):
            return token
    m = re.search(r"\b(Bidder Response|Form of Tender|Pricing (?:Document|Schedule)|Specification|Preliminaries|Prelims|"
                  r"Compliance Matrix|Pre-?Construction Information|Design Risk Assessment)\b", n, re.I)
    if m:
        return m.group(1)
    head = n.split(" - ")[0].strip()
    return head if len(head) <= 40 else head[:40].rsplit(" ", 1)[0]


def _split_where(doc: str) -> tuple[str, list[str]]:
    """'ITT.pdf | page 4 | section 2.2' or 'ITT.pdf, page 4, section 2.2' -> ('ITT.pdf', ['2.2'])."""
    parts = re.split(r"\s*\|\s*|,\s*(?=(?:page|p|section|clause|sections?)\b)", str(doc))
    sections = []
    for p in parts[1:]:
        m = re.match(r"^(?:section|clause|sections?)\s+(.+)$", p.strip(), re.I)
        if m:
            sections += [x for x in re.split(r"\s+and\s+|,\s*", m.group(1)) if x]
    return parts[0], sections


def short_cite(q: dict, max_docs: int = 4) -> str:
    """'(ITT 2.2 and 2.4; Annex A-01 10)': each document once, by its short name, with its clause numbers. Pages and
    field names are left out (spec section 6, rule 6: cite the document and section)."""
    order: dict[str, list[str]] = {}
    for s in q.get("source") or []:
        if isinstance(s, dict) and s.get("doc"):
            doc, secs = _split_where(s["doc"])
            if s.get("section"):
                secs = secs + [x for x in re.split(r"\s+and\s+|,\s*", str(s["section"])) if x]
        elif isinstance(s, str) and s.strip():
            doc, secs = _split_where(s)
        else:
            continue
        for d in [x for x in str(doc).split(";") if x.strip()]:
            short = short_doc(d)
            got = order.setdefault(short, [])
            for sec in secs:
                m = _CLAUSE.match(sec.strip())
                if m and m.group(1) not in got:
                    got.append(m.group(1))
                elif not m and not got and not short.endswith("otice") and 3 <= len(sec.strip()) <= 40 and not re.search(r"(?i)cover page|^p(?:age)?\s*\d", sec):
                    got.append(sec.strip())  # a named section ("Procurement Timetable") when the pack has no number
    bits = [d + (" " + " and ".join(secs[:3]) if secs else "") for d, secs in list(order.items())[:max_docs]]
    return "; ".join(bits) or str(q.get("reference") or "").strip()


_NO_SOURCE = re.compile(r"^(|n/?a|none|not (mentioned|stated|specified)( in (the )?documents)?|general|unknown)$", re.I)


def has_source(q: dict) -> bool:
    return not _NO_SOURCE.match(reference_of(q).strip().rstrip("."))


_TUPE = re.compile(r"\btupe\b|transfer of undertakings|staff transfer", re.I)


def off_topic_reason(q: dict) -> str:
    text = f"{q.get('question') or ''} {q.get('issue') or ''}"
    if _TUPE.search(text):
        return "the documents do not raise TUPE or a staff transfer for this contract"
    return "not a topic this kind of contract raises, and the documents do not mention it"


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
    if _TUPE.search(text) and _TUPE.search(doc_text or ""):
        return False  # round 2: TUPE applies in any sector when the documents raise it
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


CONSOLIDATE_PROMPT = """These are draft clarification questions to one buyer, written by several readers of the same tender
pack, so many ask the buyer the same thing in other words. Group the questions that would get the SAME answer from the
buyer: the same clause, date, address, document or requirement (for example three questions about which email address
takes tenders, or four about the completion date). Questions on different points stay apart, even if they are on one
topic (the planning permission copy and the DSO programme are two questions). A question saying a date or address
differs between the sources and a question asking to confirm that same date or address are one group.

Return ONLY JSON: {"groups": [[ids], ...]} listing only groups of two or more ids. Every id at most once.

QUESTIONS:
"""


def consolidate(questions: list[dict], ask: Callable[[str], str] | None, batch: int = 120) -> list[dict]:
    """Merge questions that ask the buyer the same thing in other words (spec R3.3, N9). Word matching first; then,
    when an AI service is given and there is more than a handful, one call per batch groups the paraphrases, and each
    group keeps its clearest question with the sources combined (``_better``). A failed call keeps the list as it is."""
    questions = merge_duplicates(questions)
    if ask is None or len(questions) < 4:
        return questions
    # One batch per heading (split when very long), so the paraphrases of one point are always seen together;
    # small headings share a batch
    by_heading: dict[str, list[dict]] = {}
    for q in questions:
        by_heading.setdefault(str(q.get("heading") or ""), []).append(q)
    parts: list[list[dict]] = []
    small: list[dict] = []
    for items in by_heading.values():
        if len(items) < 4:
            small.extend(items)
            continue
        for start in range(0, len(items), batch):
            parts.append(items[start:start + batch])
    for start in range(0, len(small), batch):
        parts.append(small[start:start + batch])

    def run(part: list[dict]) -> list[dict]:
        if len(part) < 2:
            return part
        lines = "\n".join(f"{i}. [{q.get('heading') or ''}] {str(q.get('question') or '').strip()[:400]}"
                          for i, q in enumerate(part))
        try:
            groups = _parse(ask(CONSOLIDATE_PROMPT + lines)).get("groups") or []
        except Exception as exc:  # noqa: BLE001
            print(f"[clarify] consolidation call failed: {exc}")
            return part
        return _apply_groups(part, groups)

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(run, parts))
    out = [q for r in results for q in r]
    # One last look across the headings, when the list fits one call: the same deadline asked under "Process" and
    # under "Commercial" (Mathewsgreen P1 and C1), or the completion date under "Process" and "Contract" (R3.3)
    # (up to twice the batch: Manwood had 137 left after the first pass and kept "which address takes tenders" twice)
    if len(parts) > 1 and 4 <= len(out) <= 2 * batch:
        out = run(out)
    return out


# Words that every question to a buyer shares; they never show two questions are on the same point
_GENERIC = set("""please confirm provide whether which what will would does required requirement requirements details
detail apply applies applicable there their they this that these those with from into under over about including include
includes included such operator operators centre building council tender tenders bidder bidders supplier suppliers
contract contractor service services arrangements arrangement responsible responsibility information confirmation clarify
clarification understanding the for are any how who when where must shall should could have has been being also each
other than only full list cost costs charge charges amount current annual period time""".split())


def _point_terms(text: str) -> tuple[set[str], set[str]]:
    """The distinctive words and the numbers of a question (years left out: most dated questions share one). Words
    are cut to five letters, so "address" and "addresses", "insure" and "insurance" match."""
    low = str(text or "").lower()
    words = {w[:5] for w in re.findall(r"[a-z][a-z\-]{3,}", low) if w not in _GENERIC}
    nums = {n for n in re.findall(r"\d+(?:[.,:]\d+)*%?", low) if not re.fullmatch(r"(?:19|20)\d\d", n)}
    return words, nums


def _same_point_check(part: list[dict]) -> Callable[[int, int], bool]:
    """Whether two questions in ``part`` share a number or a word few others in the list use: the AI's groups are
    kept only where this holds, so a question on another point (fire safety put with staffing, business rates with
    insurance: Mathewsgreen) is not lost inside a merge."""
    terms = [_point_terms(q.get("question")) for q in part]
    df: dict[str, int] = {}
    for words, _ in terms:
        for w in words:
            df[w] = df.get(w, 0) + 1
    rare = max(3, len(part) * 0.2)

    def same(i: int, j: int) -> bool:
        (wa, na), (wb, nb) = terms[i], terms[j]
        return bool(na & nb) or any(df.get(w, 0) <= rare for w in wa & wb)
    return same


def _apply_groups(part: list[dict], groups: list) -> list[dict]:
    """Merge each group the AI returned (ids into ``part``); invalid or repeated ids are ignored, and so is a member
    that shares no point with the rest of its group (``_same_point_check``)."""
    out: list[dict] = []
    used: set[int] = set()
    merged_into: dict[int, dict] = {}
    same = _same_point_check(part)
    for g in groups:
        ids = []
        for x in g if isinstance(g, list) else []:
            try:
                i = int(x)
            except (TypeError, ValueError):
                continue
            if 0 <= i < len(part) and i not in used and i not in ids:
                ids.append(i)
        if len(ids) < 2:
            continue
        # Grow the group from its best-linked member; a member linked to none of it stays a question of its own
        links = {i: sum(same(i, j) for j in ids if j != i) for i in ids}
        anchor = max(ids, key=lambda i: links[i])
        kept_ids = [anchor]
        for i in ids:
            if i != anchor and any(same(i, j) for j in kept_ids):
                kept_ids.append(i)
        ids = sorted(kept_ids)
        if len(ids) < 2:
            continue
        keep = part[ids[0]]
        for i in ids[1:]:
            keep = _better(keep, part[i])
        used.update(ids)
        merged_into[ids[0]] = keep
    for i, q in enumerate(part):
        if i in merged_into:
            out.append(merged_into[i])
        elif i not in used:
            out.append(q)
    return out


def _letter(q: dict) -> str:
    return section_of(str(q.get("heading") or ""), f"{q.get('question') or ''} {q.get('issue') or ''}")


# 8 Dec (Colchester review, rule 1): a document the pack refers to is downloaded by the bidder from the portal, not
# asked for. A question asking the buyer to provide, issue or publish one is moved to "referenced but not uploaded".
_DOC_REQUEST = re.compile(
    r"\b(provide|issue|publish|share|send|supply|upload|make available|release|download|obtain|access|"
    r"confirm (?:where|when) .{0,40}(?:available|published|found|obtained|downloaded))\b"
    r"[^.?]{0,120}\b(document|schedule|specification|spec\b|pricing|prelim|preliminaries|matrix|drawings?|"
    r"pre-construction information|\bpci\b|risk assessment|survey report|register|appendix|annex|form of tender|contract)", re.I)
_DOC_NAME = re.compile(r"[\"'‘“]([^\"'’”]{4,90})[\"'’”]|\b((?:Annex|Appendix|Schedule|Document)\s*[A-Z0-9][\w.-]*)\b"
                       r"|\b(the )?((?:[A-Z][\w&-]*\s+){0,5}(?:Document|Specification|Preliminaries|Prelims|Matrix|Information|"
                       r"Assessment|Schedule|Drawings)(?:\s+20\d\d)?)\b")


_NOT_IN_PACK = re.compile(r"\b(?:is|are|was|were|has|have)\s+not\s+(?:been\s+)?(?:included|provided|issued|supplied|attached|"
                          r"uploaded|available)\b[^.?]{0,40}\b(?:pack|documents?|portal|tender)", re.I)


def document_request(q: dict) -> str:
    """The document a question asks the buyer to provide ('' when it asks something else). 8 Dec re-test (A3): "The ITT
    lists 'Windows and Doors Pricing Document 2026' ... not included in the pack. Please confirm where bidders can
    download it" is one."""
    text = f"{q.get('question') or ''}"
    if not (_DOC_REQUEST.search(text) or _NOT_IN_PACK.search(text)):
        return ""
    m = _DOC_NAME.search(text)
    if not m:
        return "a referenced document"
    return " ".join((m.group(1) or m.group(2) or m.group(4) or "").split()) or "a referenced document"


def split_document_requests(questions: list[dict], missing: list[dict] | None = None,
                            uploads_only: bool = False) -> tuple[list[dict], list[dict]]:
    """(questions, missing documents): requests for a document leave the question list (spec Block 1, test 1.2)."""
    out_docs: list[dict] = []
    seen: set[str] = set()
    from tender_app.doc_check import _words as _dwords

    def same(a: str, b: str) -> bool:
        """'Pricing Document 2026' (the AI) and 'Windows and Doors Pricing Document 2026' (the ITT's list) are one."""
        wa, wb = _dwords(a), _dwords(b)
        small, big = (wa, wb) if len(wa) <= len(wb) else (wb, wa)
        return bool(small) and small <= big

    from tender_app.doc_check import _tidy as _dtidy
    for d in missing or []:
        name = " ".join(str((d or {}).get("name") or "").split()) if isinstance(d, dict) else " ".join(str(d).split())
        name = _dtidy(name)  # "Pre-Construction Information (2) (2)" as the file was once saved
        if not name or name.lower() in seen:
            continue
        twin = next((o for o in out_docs if same(o["name"], name)), None)
        if twin:
            if len(name) > len(twin["name"]):  # the fuller name, as the buyer lists it
                twin["name"] = name
            seen.add(name.lower())
            continue
        seen.add(name.lower())
        out_docs.append({"name": name, "cited_in": str((d or {}).get("cited_in") or "") if isinstance(d, dict) else ""})
    kept = []
    for q in questions:
        # a document the buyer's own register lists but never published, from a pack read off the portal: asked
        name = "" if q.get("origin") == "missing_document" and not uploads_only else (
            document_request(q) or (str(q.get("quote") or q.get("issue") or "") if q.get("origin") == "missing_document" else ""))
        if not name:
            kept.append(q)
            continue
        if name.lower() not in seen and name != "a referenced document":
            seen.add(name.lower())
            out_docs.append({"name": name, "cited_in": reference_of(q)})
    return kept, out_docs


# ---------------------------------------------------------------------------
# 8 Dec re-test: citations a bidder would write ("ITT 5.2", "PSQ Q13.a"), never the user's own form
# ---------------------------------------------------------------------------
_OWN_SOURCE = re.compile(r"your custom tender|custom tender details|tender details \(notice data\)|\bform data\b", re.I)
_TEXT_CLAUSE = re.compile(r"\b(?:clause|section|paragraph|para\.?|part)\s+(\d+(?:\.\d+)*[a-z]?)\b"
                          r"|\b(Q\d+(?:\.[a-z0-9]+)?)\b|(?<![\d£.])(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)(?![\d%])", re.I)


def short_sources(text: str) -> str:
    """'0509-PA ... ITT & Bidder Guidance ... .docx | section 5.2; ...Bidder Response....docx' -> 'ITT 5.2; Bidder Response'."""
    out = []
    for part in [p for p in str(text or "").split(";") if p.strip()]:
        doc, secs = _split_where(part.strip())
        name = short_doc(doc) + (f" {' and '.join(secs)}" if secs else "")
        if name not in out:
            out.append(name)
    return "; ".join(out)


def _norm_text(t: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", str(t or "").lower()))


def locate_quote(quote: str, documents: list[dict] | None) -> tuple[str, str]:
    """(short document name, section) of the chunk the quoted words come from; ('', '') when not found."""
    words = _norm_text(str(quote or "").split("|")[0]).split()
    if len(words) < 4 or not documents:
        return "", ""
    probes = [" ".join(words[i:i + 6]) for i in range(0, max(1, len(words) - 5), 3)][:6]
    for d in documents:
        for chunk in d.get("chunks") or []:
            try:
                _page, section, text = chunk
            except (TypeError, ValueError):
                continue
            body = _norm_text(text)
            if any(p and p in body for p in probes):
                return short_doc(d.get("name", "")), str(section or "").strip()
    return "", ""


_GENERIC = set("""question questions please confirm stated state states provide provided provides required require requires
requirement requirements apply applies applied contract contracts contractor contractors council employer employers works
tender tenders bidder bidders document documents section sections clause clauses which where there their these those must
would should could shall will does what when whom whose with within from that this have been being into onto over under
about other others also only than then they them each every process processes procedure procedures policy policies include
included includes including expected needed needs need given give gives make made used using such same based basis term terms
period periods working work during done""".split())


def _stems(text: str) -> set[str]:
    out = set()
    for w in re.findall(r"[A-Za-z][A-Za-z'-]+", str(text or "")):
        lw = w.lower().strip("'-")
        if lw in _GENERIC or (len(lw) < 4 and not (w.isupper() and len(w) >= 3)):
            continue
        out.add(lw[:6])
    return out


def _section_text(doc: str, section: str, documents: list[dict]) -> str:
    """The text of one numbered section (and its sub-clauses) of the named document; '' when it cannot be found."""
    sec = str(section or "").strip().rstrip(".")
    if not re.fullmatch(r"\d+(?:\.\d+)*", sec):
        return ""
    lead = re.compile(rf"^\s*{re.escape(sec)}(?:\.\d+)*\.?(?:\s|$)")
    parts = []
    for d in documents or []:
        if short_doc(d.get("name", "")) != doc:
            continue
        for chunk in d.get("chunks") or []:
            try:
                _page, csec, text = chunk
            except (TypeError, ValueError):
                continue
            csec = str(csec or "").strip().rstrip(".")
            if csec == sec or csec.startswith(sec + "."):
                parts.append(str(text or ""))
            else:
                parts.extend(ln for ln in str(text or "").split("\n") if lead.match(ln))
    return "\n".join(parts)


def section_fits(q: dict, doc: str, section: str, documents: list[dict] | None) -> bool:
    """Whether the cited section is about what the question asks. Unknown sections are trusted; a broad section
    ("12.2", all its sub-clauses) has to share two topic words with the question, a single clause ("12.2.7") one."""
    text = _section_text(doc, section, documents or [])
    if not text:
        return True
    shared = _stems(f"{q.get('question') or ''} {q.get('issue') or ''}") & _stems(text)
    return len(shared) >= (1 if section.count(".") >= 2 else 2)


def tidy_citations(questions: list[dict], received: list[str] | None = None,
                   documents: list[dict] | None = None) -> None:
    """Every question cites a document by its short name and, where the pack has one, the section (8 Dec re-test: about
    half cited only "(ITT)", A1 cited "Your custom tender details", and the Excel log carried the full file names).
    A checklist question the documents are silent on cites "Not stated in: ITT, PSQ, Bidder Response"."""
    long_names = sorted({n for n in (received or []) if n}, key=len, reverse=True)
    silent = not_covered(received).replace("Not covered in:", "Not stated in:")
    for q in questions:
        srcs = []
        for src in q.get("source") or []:
            if isinstance(src, str):
                if _OWN_SOURCE.search(src) or src.startswith("Not covered in:") or src.startswith("Not stated in:"):
                    if not _OWN_SOURCE.search(src):
                        srcs.append(src)
                    continue
                src = {"doc": src}
            if not isinstance(src, dict) or not src.get("doc"):
                continue
            for one in [x for x in str(src["doc"]).split(";") if x.strip()]:
                if _OWN_SOURCE.search(one):
                    continue
                doc, secs = _split_where(one.strip())
                sec = str(src.get("section") or "").strip() or (" and ".join(secs) if secs else "")
                item = {"doc": short_doc(doc)}
                if sec and not re.fullmatch(r"(?i)cover page|n/?a|none|general", sec):
                    item["section"] = re.sub(r"(?i)^(?:section|clause|para(?:graph)?)\s+", "", sec)
                if src.get("page"):
                    item["page"] = src["page"]
                if not any(x.get("doc") == item["doc"] and x.get("section") == item.get("section") for x in srcs if isinstance(x, dict)):
                    srcs.append(item)
        docs = [x for x in srcs if isinstance(x, dict)]
        if not srcs:
            # a question with no source yet (the checks raised on every run): where its quote is, else "Not stated in"
            found_doc, found_sec = locate_quote(q.get("quote") or "", documents)
            if found_doc:
                srcs = [{"doc": found_doc, **({"section": found_sec} if found_sec else {})}]
            elif silent and q.get("origin") == "pack_check":
                srcs = [silent]
                q["not_covered"] = True
        if documents and not str(q.get("quote") or "").strip():
            # a section the AI named that is about something else is not a citation (8 Dec re-test: G3-G8 on no-access
            # visits, liaison, working hours and leaseholders all cited the safeguarding clause ITT 12.2)
            for x in docs:
                if x.get("section"):
                    kept = [s for s in re.split(r"\s+and\s+", x["section"]) if section_fits(q, x["doc"], s, documents)]
                    if kept:
                        x["section"] = " and ".join(kept)
                    else:
                        x.pop("section")
        if docs and not any(x.get("section") for x in docs):
            # the clause the question itself names ("Q13.a", "clause 5.5.8"), else where the quoted words are
            m = _TEXT_CLAUSE.search(f"{q.get('question') or ''} {q.get('issue') or ''}")
            found_doc, found_sec = locate_quote(q.get("quote") or "", documents)
            named = (m.group(1) or m.group(2) or m.group(3)) if m else ""
            if named and documents and re.fullmatch(r"\d+(?:\.\d+)*", named) and any(
                    short_doc(d.get("name", "")) == docs[0]["doc"] for d in documents) \
                    and not _section_text(docs[0]["doc"], named, documents):
                named = ""  # "Section 20 consultation" is the Act's section, not a clause of this ITT
            if named:
                docs[0]["section"] = named
            elif found_sec:
                hit = next((x for x in docs if x["doc"] == found_doc), None)
                if hit is None:
                    hit = {"doc": found_doc}
                    srcs.insert(0, hit)
                hit["section"] = found_sec
            elif not str(q.get("quote") or "").strip() and silent and q.get("origin") != "contradiction":
                srcs = [silent]
                q["not_covered"] = True
        if srcs:
            q["source"] = srcs
        # the question's own text: short names, not file names ("(ITT & Bidder Guidance, Part 3)")
        for k in ("question", "issue"):
            t = str(q.get(k) or "")
            for n in long_names:
                for v in (n, re.sub(r"\.(pdf|docx?|xlsx?|xlsm|txt)$", "", n, flags=re.I)):
                    if len(v) > 12 and v in t:
                        t = t.replace(v, short_doc(n))
            t = re.sub(r"\bITT\s*(?:&|and)\s*Bidder Guidance\b", "ITT", t)
            t = re.sub(r"\s*;?\s*Your custom tender details", "", t)
            q[k] = t


# A question one of the missing documents normally answers waits for it (8 Dec re-test: E1 "lump sum or schedule of
# rates", E2 dayworks, E4 volumes and E5 the property list belong to the Pricing Document that was not uploaded).
# (missing document's name, the questions it answers, the sections it covers)
_ANSWERED_BY: list[tuple[str, str, str]] = [
    (r"pric(?:e|ing)|schedule of rates|bill of quantities|\bboq\b|rates",
     r"lump sum|schedule of rates|pricing (?:matrix|schedule|document)|day ?works?|provisional sums?|"
     r"how many (?:properties|units|homes)|volumes?\b|property list|archetypes?|items? (?:missing|not listed)|quantit", "E"),
    (r"specification|external replacements|employer'?s requirements|scope of works?", "", "D"),
    (r"pre-?construction information|\bpci\b|design risk assessment|safety alert|management of contractors", "", "H"),
    (r"prelim", "", "I"),
]


_GENERIC_DOC = {"the", "and", "of", "for", "a", "an", "to", "in", "on", "with", "document", "documents", "doc", "file",
                "windows", "doors", "window", "door", "housing", "stock", "replacement", "replacements", "external", "cbh",
                "council", "issued", "version", "final", "draft", "copy", "v", "nov", "dec"}
_DOC_ALIASES = [(r"prelim", r"\bprelim(?:inarie)?s?\b"), (r"specification|external replacements", r"\bspecification\b"),
                (r"pre-?construction information", r"\bpre-?construction information\b|\bPCI\b")]


def _doc_phrases(name: str) -> list[re.Pattern]:
    """Phrases that name a missing document in a question: each part of its name ('CBH - Windows and Doors -
    Pre-Construction Information' -> 'Pre-Construction Information') with years, versions and codes left out."""
    out = []
    for part in re.split(r"\s+[-–—|]\s+|_", str(name or "")):
        words = [w for w in re.findall(r"[A-Za-z][A-Za-z'&-]*", part)
                 if not re.search(r"\d", w)]
        core = [w for w in words if w.lower() not in _GENERIC_DOC]
        gap = r"\W+(?:\w+\W+){0,2}?"
        if len(core) >= 2:
            out.append(re.compile(rf"\b{gap.join(re.escape(w) for w in core)}\b", re.I))
            if len(core) >= 3:  # "Contractor Code of Conduct" is asked about as "the Code of Conduct"
                out.append(re.compile(rf"\b{gap.join(re.escape(w) for w in core[-2:])}\b", re.I))
        elif len(core) == 1 and core[0].lower() not in ("specification",):
            if re.search(r"\bdocument\b", part, re.I):  # "Pricing Document"
                out.append(re.compile(rf"\b{re.escape(core[0])}\s+document\b", re.I))
            elif len(core[0]) >= 9:
                out.append(re.compile(rf"\b{re.escape(core[0])}\b", re.I))
    for name_rule, pat in _DOC_ALIASES:
        if re.search(name_rule, str(name or ""), re.I):
            out.append(re.compile(pat, re.I))
    return out


def hold_for_missing(questions: list[dict], missing: list[dict] | None) -> tuple[list[dict], list[dict]]:
    """(questions to send, [{"question", "document"}] held until that document is read)."""
    names = [str((d or {}).get("name") or "") for d in missing or [] if isinstance(d, dict)]
    kept, held = [], []
    for q in questions:
        text = f"{q.get('question') or ''} {q.get('issue') or ''}"
        doc = ""
        if q.get("origin") != "contradiction":
            for name_rule, topic, letter in _ANSWERED_BY:
                if not topic or _letter(q) != letter:
                    continue
                hit = next((n for n in names if re.search(name_rule, n, re.I)), "")
                if hit and re.search(topic, text, re.I):
                    doc = hit
                    break
        if not doc and q.get("origin") != "contradiction":
            # round 2: D1-D7 asked what the Compliance Matrix, the specification, the prelims, the Pre-Construction
            # Information, the Design Risk Assessment, the Pricing Document and the Code of Conduct say. Each is a
            # document the bidder has not uploaded yet: uploading it answers the question.
            doc = next((n for n in names if any(p.search(text) for p in _doc_phrases(n))), "")
        if doc:
            held.append({"question": q.get("question", ""), "document": doc, "section": _letter(q)})
        else:
            kept.append(q)
    return kept, held


def sections_waiting(missing: list[dict] | None) -> dict[str, str]:
    """{section letter: missing document} for the sections a missing document covers."""
    out: dict[str, str] = {}
    for d in missing or []:
        n = str((d or {}).get("name") or "") if isinstance(d, dict) else str(d)
        for name_rule, _topic, letter in _ANSWERED_BY:
            if re.search(name_rule, n, re.I) and letter not in out:
                out[letter] = n
    return out


def not_covered(received: list[str] | None) -> str:
    names = []
    for n in received or []:
        short = short_doc(n)
        if short and short not in names:
            names.append(short)
    return "Not covered in: " + ", ".join(names[:8]) if names else ""


def screen(questions: list[dict], packs: list[str], doc_text: str = "",
           received: list[str] | None = None) -> tuple[list[dict], list[dict]]:
    """Questions outside every chosen pack are dropped (spec stage 5). A question on a checklist topic the pack is silent
    on is kept, cited "Not covered in: ITT, PSQ ..." (Colchester review, rule 4); with no list of the documents read, a
    question with no source is still dropped. Run before the "already answered?" check so that it is not spent on them."""
    kept, dropped = [], []
    silent = not_covered(received)
    for q in questions:
        if not has_source(q) and silent and str(q.get("heading") or "") in LETTER and q.get("origin") != "contradiction":
            q["source"] = [silent]
            q["not_covered"] = True
        if not has_source(q):
            dropped.append({"question": q.get("question", ""), "reason": "no source in the documents"})
        elif off_topic(q, packs, doc_text):
            dropped.append({"question": q.get("question", ""), "reason": off_topic_reason(q)})
        else:
            kept.append(q)
    return kept, dropped


# Round 2 (8 Dec): two runs on the same files gave 12 and 26 questions, and neither raised the site visit, the contract
# value, the contract form across the extension years, the nil social value return, same-day make-safe or asbestos in
# the surrounds. These checks run on the documents' text, not the AI, so they are raised on every run when the documents
# give the trigger and no question covers the point.
# (packs it applies to (empty: all), trigger in the documents, text that answers it, words that show a question covers
#  it, heading, priority, question, why it matters, quote pattern)
_TIED = (r"\btie[- ]?break|\btied (?:scores?|bids?|tenders?|bidders?|result|position|first)|\bties\b|\b(?:in the event of|there is|results? in) a tie\b|"
         r"\b(?:equal|same|identical) (?:overall |total |final |highest |combined |weighted |top )*(?:scores?|marks?|points|ranking)\b|"
         r"\bscor\w+ (?:are|is) (?:equal|identical|the same)\b")
_SAFE = (r"ma[dk]e[- ]safe|(?:opening|window|door)s?\b[^.?\n]{0,40}\b(?:made|left|kept) (?:safe|secure|weather-?tight)|board(?:ing)?[- ]up|"
         r"temporary (?:boarding|cover|glazing)")
_MUST_ASK: list[tuple] = [
    ((), r"(?:having|have|has) visited the site|visited the site", r"site visits? (?:will be|are|is) (?:held|arranged|available|offered)|"
     r"site visit (?:date|on \d)", r"site visit|visited the site|sample propert",
     "Tender process and documents", "High",
     "The Form of Tender says the bidder has visited the site, but no site visit is arranged. Will site visits or sample "
     "properties be offered, and if not, may bidders amend that statement?",
     "A statement the bidder cannot truthfully sign makes the Form of Tender non-compliant.",
     r"[^.\n]{0,80}visited the site[^.\n]{0,60}"),
    (("works", "housing", "windows"), r"social value portal|performance bond|parent company guarantee|insurance",
     r"(?:estimated|total|anticipated|contract|indicative)\s+(?:contract\s+)?value[^.\n]{0,40}£\s?\d|"
     r"value of (?:approximately |up to |circa |c\.\s?)?£\s?\d|£\s?\d[\d,.]*\s*(?:m|million|k)?\s+(?:per annum|per year|over the (?:term|contract))",
     r"contract value|estimated value|value of the contract|value per year",
     "Contract and risk", "High",
     "The documents do not state the estimated contract value, which sets the Social Value Portal fee, the bond and the "
     "insurance needed. What is the estimated value per year and for the whole term?",
     "The fee, bond and insurance costs cannot be priced without it.", ""),
    (("works", "housing", "windows"), r"JCT\s+Min\w*\s+Works", r"",
     r"(?:JCT|contract form|form of contract)[^?]{0,120}(?:extension|extend|year 2|years? 2)|(?:extension|extend)[^?]{0,120}(?:JCT|contract form)",
     "Contract and risk", "High",
     "The contract is JCT Minor Works, a single-project form, for a term with extension years. Which contract form "
     "governs the extension years, and how are individual works instructed (orders or call-offs)?",
     "It decides how work is ordered and paid, and the risk the price must carry in later years.",
     r"[^.\n]{0,60}JCT\s+Min\w*\s+Works[^.\n]{0,40}"),
    # 29 Dec 2026 (Tessa's Colchester tender): the question came and went with the AI's wording, and once was lost because
    # the passage it quoted was a paraphrase. Not for a lease, where a tie-break is general procurement talk (A8).
    (("works", "housing", "windows", "fm", "professional", "it", "health"),
     r"\bscor(?:e|ed|ing)\b[\s\S]{0,4000}?\bweight|\bweight(?:ed|ing)s?\b[\s\S]{0,4000}?\bscor(?:e|ed|ing)\b",
     _TIED, _TIED, "Evaluation", "Medium",
     "How will tied scores be broken, if two or more tenders finish with the same overall score?",
     "It shows which part of the bid decides a close result, so where extra effort is worth most.",
     r"[^.\n]{0,40}\bscored (?:0|out of|between|from)[^.\n]{0,40}"),
    ((), r"nil return", r"nil return (?:is|will be) (?:compliant|accepted)|will not (?:make|render) [^.]{0,30}non-?compliant",
     r"nil (?:social value )?return",
     "Payment and social value", "Medium",
     "A nil social value return scores 0 for that section. Is a tender with a nil return still compliant, or is it "
     "rejected?", "It decides whether social value is optional or a condition of a compliant bid.",
     r"[^.\n]{0,60}nil return[^.\n]{0,60}"),
    (("windows",), r"window|door", _SAFE, _SAFE,
     "Health, safety and CDM", "Medium",
     "If an opening cannot be completed the same day, is the contractor required to make it safe and weathertight "
     "the same day (temporary boarding or glazing), and is that priced separately?",
     "Residents stay in occupation, so overnight security and weather protection affect method and price.", ""),
    (("windows",), r"window|door", r"asbestos (?:register|survey)s? (?:is|are|will be) (?:provided|available|included)",
     r"asbestos", "Health, safety and CDM", "High",
     "Are asbestos surveys provided for the window and door surrounds (boards, mastics, soffits), and what happens "
     "if asbestos is found during installation?",
     "Asbestos found mid-installation stops work and changes the programme and price.", ""),
    # 9 Dec (A5): Manwood L1, raised only in part: the contractor is to be Principal Contractor while another project
    # runs on the same site. Raised on every run when the documents say both.
    (("works", "housing", "windows"),
     r"principal contractor[\s\S]{0,4000}?\b(?:another|separate|concurrent|adjacent|other|existing)\s+(?:construction\s+)?(?:project|contract|contractor|scheme|works)\b|"
     r"\b(?:another|separate|concurrent|adjacent|other|existing)\s+(?:construction\s+)?(?:project|contract|contractor|scheme|works)\b[\s\S]{0,4000}?principal contractor|"
     # 18 Dec (v1 re-test A5): Manwood says it in two documents far apart: the ITT appoints the Principal Contractor, and
     # Annex A-01 says "This project is to run concurrently with the wider Grange Refurbishment project"
     r"\A(?=[\s\S]*principal contractor)[\s\S]*?\bconcurrent(?:ly)?\s+with\b[^.\n]{0,80}\b(?:project|refurbishment|scheme|works|contract)\b",
     # "covered" only when a question is about the clash itself; a question that merely names the Principal Contractor
     # (segregation, sign-in records) does not cover it (Manwood runs asked those and still lacked L1)
     r"", r"(?:who is|which (?:party|contractor)|two|both|another|other|concurrent|separate|shared)\b[^.?]{0,80}principal contractor"
          r"|principal contractor[^.?]{0,140}\b(?:while|both|concurrent\w*|another|other project|grange|shared areas|coordinat\w*)\b",
     "Health, safety and CDM", "Critical",
     "The documents appoint the contractor as Principal Contractor, while another project or contractor is working on "
     "the same site. Who is Principal Contractor for the shared areas and access routes while both run, and how are the "
     "two construction phase plans and site rules coordinated?",
     "Two Principal Contractors on one site is a CDM 2015 breach; the role decides who carries site-wide safety duties and cost.",
     r"[^.\n]{0,80}principal contractor[^.\n]{0,80}"),
    # 9 Dec (A7): the core lease topics, asked when no question covers them (the answered check then drops any the
    # documents answer)
    (("lease",), r"lease|heads of terms|landlord", r"fire risk assessment (?:is|has been|will be) (?:provided|attached|enclosed|included)",
     r"fire (?:safety|risk)|responsible person",
     "Health, safety and CDM", "High",
     "Who is the responsible person for fire safety under the Regulatory Reform (Fire Safety) Order 2005 once the lease "
     "starts, and will the current fire risk assessment and the fire alarm and equipment test records be provided?",
     "Fire safety duties pass with occupation and carry cost and legal liability.", ""),
    (("lease",), r"lease|heads of terms|landlord",
     r"(?:tenant|operator|lessee) (?:shall|will|is to|must) (?:pay|be responsible for|meet)[^.]{0,40}\brates\b|\brates\b (?:are|will be|shall be) (?:payable|paid|met) by",
     r"business rates|rates relief|non-?domestic rates",
     "Quantities and pricing", "High",
     "Who pays the business rates for the premises, what is the current rateable value, and is any rates relief "
     "(charitable, small business, community) expected to apply?",
     "Business rates can be the largest running cost after rent.", ""),
    (("lease",), r"lease|heads of terms|landlord|\brent\b",
     r"(?:has|have) (?:not )?(?:elected|opted) to tax|option to tax (?:has|has not|is|was)|rent is (?:not )?(?:subject to|exclusive of|inclusive of) vat",
     r"option to tax|opted to tax|elect(?:ed|ion)? to tax",
     "Quantities and pricing", "High",
     "Has the landlord opted to tax the property, so that VAT is charged on the rent and service charges?",
     "VAT on rent is a 20% cost for an operator that cannot recover it.", ""),
    # 18 Dec (v1 re-test A7): a core lease topic, so asked for any lease pack whether or not the documents name a contract
    # (the Mathewsgreen run never mentioned broadband, waste or cleaning and so never asked)
    (("lease",), r"lease|heads of terms|landlord|existing contracts?|service contracts?", r"",
     r"existing (?:service |maintenance )?contracts|service contracts|contracts (?:that )?(?:pass|transfer)|novat",
     "Scope and specification", "Medium",
     "Which existing service and maintenance contracts (broadband, waste, cleaning, lift, alarms) pass to the operator, "
     "on what terms and end dates, and may the operator end or replace them?",
     "Contracts taken over fix costs and suppliers for their remaining term.", ""),
    (("lease",), r"lease|heads of terms", r"", r"break (?:clause|option|right|date)",
     "Contract and risk", "High",
     "What are the lease's break rights for each party, and on what notice?",
     "Break terms decide how long the operator can rely on the premises.", ""),
    # 9 Dec evening (A7): Mathewsgreen asked about the break clause, which used to count as covering rent review and renewal
    (("lease",), r"lease|heads of terms", r"", r"rent review|renew|1954|security of tenure|contracted out",
     "Contract and risk", "High",
     "How and when is the rent reviewed, and is the lease inside or contracted out of the Landlord and Tenant Act 1954 "
     "(does the tenant have a right to renew at the end of the term)?",
     "Rent review and renewal rights decide what the rent becomes and whether the operator can stay at the end of the term.", ""),
]


def _whole_words(m: re.Match, text: str) -> str:
    """The matched words without a word cut at either end ("cceptance of the proposed terms")."""
    q = m.group(0)
    if m.start() > 0 and text[m.start() - 1].isalnum():
        q = q.split(" ", 1)[-1]
    if m.end() < len(text) and text[m.end()].isalnum():
        q = q.rsplit(" ", 1)[0]
    return " ".join(q.split()).strip(" ,;:–-")


def absorb(questions: list[dict], checks: list[dict]) -> list[dict]:
    """``questions`` without those a check of the app already asks in full: three quarters of a question's own words are in
    it ("How will individual works be instructed under the JCT Minor Works Contract?" beside "Which contract form governs
    the extension years, and how are individual works instructed?", Tessa's Colchester tender, 29 Dec 2026). The check is
    worded the same on every run, so it is the one kept, with the sources of the other."""
    wanted = [(c, _point_terms(c.get("question"))) for c in checks]
    out = []
    for q in questions:
        words, nums = _point_terms(re.sub(r"\((?:for example|e\.?g\.?)[^)]*\)", "", str(q.get("question") or ""), flags=re.I))
        home = None
        if q.get("origin") not in ("contradiction", "missing_document") and len(words) >= 3:
            home = next((c for c, (has, figures) in wanted
                         if len(words & has) >= 0.75 * len(words) and nums <= figures), None)
        if home is None:
            out.append(q)
            continue
        home["source"] = list(home.get("source") or []) + [s for s in q.get("source") or [] if s not in (home.get("source") or [])]
        home.setdefault("merged", []).append(q.get("question", ""))
        home["assumption_if_unanswered"] = home.get("assumption_if_unanswered") or q.get("assumption_if_unanswered") or ""
    return out


def must_ask(questions: list[dict], packs: list[str], doc_text: str, also: list[dict] | None = None) -> list[dict]:
    """The checks above that apply, are triggered and are not covered by any question (or any held one)."""
    text = doc_text or ""
    asked = " ".join(f"{q.get('question') or ''} {q.get('issue') or ''}" for q in list(questions) + list(also or []))
    out = []
    for for_packs, trigger, answered, covered, heading, prio, question, why, quote_pat in _MUST_ASK:
        if for_packs and not set(for_packs) & set(packs or []):
            continue
        if not re.search(trigger, text, re.I) or (answered and re.search(answered, text, re.I)):
            continue
        if re.search(covered, asked, re.I):
            continue
        m = re.search(quote_pat, text, re.I) if quote_pat else None
        out.append({"heading": heading, "priority": prio, "question": question, "why_it_matters": why,
                    "quote": _whole_words(m, text) if m else "", "origin": "pack_check", "source": []})
    return out


# Round 2 (8 Dec), run 1 asked "Is EL insurance £10m or £5m?": the documents ask for £10m, and £5m is the legal
# minimum named in a footnote. A question that offers two amounts, one of them only ever a legal minimum in the
# documents, is answered by the documents.
_MONEY = re.compile(r"£\s?(\d+(?:[.,]\d+)?)\s*(m\b|million|k\b|thousand)?", re.I)
_LEGAL_MIN = re.compile(r"(?:legal|statutory|by law|law requires|legislation)[^.\n]{0,160}minimum|minimum[^.\n]{0,160}(?:legal|statutory|by law)", re.I)


def _amount(num: str, unit: str | None) -> float:
    v = float(num.replace(",", ""))
    u = (unit or "").lower()
    return v * 1_000_000 if u.startswith("m") else v * 1_000 if u.startswith(("k", "t")) else v


def _pounds(v: float) -> str:
    return f"£{v / 1_000_000:g}m" if v >= 1_000_000 else f"£{v:,.0f}"


_INSURANCE_KIND = re.compile(r"employer|public|product|professional|motor|contract works|contractor.?s all risk", re.I)


def drop_legal_minimum_misreads(questions: list[dict], doc_text: str) -> tuple[list[dict], list[dict]]:
    """(kept, answered). Answered items carry "answered_in" and "answer" for the "Already answered" list. The amounts
    are compared within one kind of cover: PI at £5m does not make £5m an Employer's Liability requirement."""
    lines = [" ".join(x.split()) for x in re.split(r"\n+|(?<=[.!?])\s+", doc_text or "") if _MONEY.search(x)]
    kept, answered = [], []
    for q in questions:
        qt = str(q.get("question") or "")
        kind = _INSURANCE_KIND.search(qt)
        amounts: list[float] = []
        for m in _MONEY.finditer(qt):
            a = _amount(m.group(1), m.group(2))
            if a not in amounts:
                amounts.append(a)
        if kind and len(amounts) == 2 and re.search(r"\bor\b|which", qt, re.I):
            word = kind.group(0).lower()[:8]
            minimums: set[float] = set()
            required: dict[float, str] = {}
            for line in lines:
                if word not in line.lower():
                    continue
                found = [_amount(m.group(1), m.group(2)) for m in _MONEY.finditer(line)]
                if _LEGAL_MIN.search(line):
                    minimums.update(found)
                else:
                    for a in found:
                        required.setdefault(a, line[:160])
            low = [a for a in amounts if a in minimums and a not in required]
            high = [a for a in amounts if a in required]
            if low and high:
                answered.append({**q, "answered_in": "the tender documents",
                                 "answer": f"The documents require {_pounds(high[0])} ({required[high[0]]}). "
                                           f"{_pounds(low[0])} is only the legal minimum named in a footnote."})
                continue
        kept.append(q)
    return kept, answered


# Round 2 (8 Dec): the timetable gives the PSQ/ITT issue date (19 Dec) after the deadline for returns (18 Dec), and the
# question asked was only "Please confirm the correct issue date of the PSQ/ITT", without saying why.
_MONTHS = {m: i for i, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1)}
_TT_DATE = re.compile(r"(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4}|\d{2})\b", re.I)


def _tt_date(s: str):
    m = _TT_DATE.search(s or "")
    if not m:
        return None
    y = int(m.group(3))
    y = y + 2000 if y < 100 else y
    try:
        import datetime as _dt
        return _dt.date(y, _MONTHS[m.group(2).lower()[:3]], int(m.group(1)))
    except ValueError:
        return None


def _nice(d) -> str:
    return f"{d.day} {d.strftime('%B %Y')}"


def timetable_clash(doc_text: str) -> dict | None:
    """The documents' timetable with the issue of the tender after the deadline for returns, or None."""
    issue = ret = clar = None
    for line in (doc_text or "").splitlines():
        if "|" not in line:
            continue
        label, _, rest = line.partition("|")
        d = _tt_date(rest)
        if not d:
            continue
        lab = label.lower()
        if re.search(r"clarification", lab):
            clar = clar or (label.strip(), d, line.strip())
        elif re.search(r"\bissue of\b|\bpublication of\b|(?:itt|tender|psq) (?:issued|published)", lab) and not re.search(r"accept|award|contract|notif", lab):
            issue = issue or (label.strip(), d, line.strip())
        elif re.search(r"deadline for (?:receipt|return|submission)|tender return|return of|submission (?:deadline|of (?:bids|tenders))", lab):
            ret = ret or (label.strip(), d, line.strip())
    if not (issue and ret and issue[1] > ret[1]):
        return None
    extra = f" and after the {_nice(clar[1])} deadline for clarification questions" if clar and issue[1] > clar[1] else ""
    question = (f"The procurement timetable gives the issue of the PSQ/ITT as {_nice(issue[1])}, after the "
                f"{_nice(ret[1])} deadline for returns{extra}. Please confirm the correct dates for the issue, the "
                f"clarification deadline and the return deadline.")
    return {"question": question, "quote": issue[2].replace(" | ", ": "),
            "why_it_matters": "If the deadline is earlier than the documents' own issue date, bidders cannot tell how long "
                              "they have to prepare and ask questions, or which date the buyer will enforce."}


_TT_COVERED = re.compile(r"issue date|date of issue|issue of (?:the )?(?:PSQ|ITT|tender)|timetable|(?:PSQ|ITT)[^?]{0,40}issued", re.I)


def ask_timetable_clash(questions: list[dict], doc_text: str, also: list[dict] | None = None) -> list[dict]:
    """Rewrites a vague question on the clash so it says why; adds one when none covers it. Returns what to add."""
    clash = timetable_clash(doc_text)
    if not clash:
        return []
    for q in list(questions) + list(also or []):
        if _TT_COVERED.search(f"{q.get('question') or ''} {q.get('issue') or ''}"):
            q["question"] = clash["question"]
            q["why_it_matters"] = clash["why_it_matters"]
            if not q.get("quote"):
                q["quote"] = clash["quote"]
            return []
    return [{"heading": "Tender process and documents", "priority": "High", "question": clash["question"],
             "why_it_matters": clash["why_it_matters"], "quote": clash["quote"], "origin": "pack_check", "source": []}]


def finalise(questions: list[dict], packs: list[str], doc_text: str = "", received: list[str] | None = None,
             missing: list[dict] | None = None, documents: list[dict] | None = None,
             uploads_only: bool = False) -> dict[str, Any]:
    """Drop unsourced and off-pack questions, move document requests to "missing documents", hold the questions a
    missing document answers, merge duplicates, tidy the citations, rank, number by section (A1 ... K5) and mark the
    top ten. Returns {"questions": [...], "dropped": [{"question", "reason"}], "missing_documents": [...],
    "held_for_documents": [...], "priority_note": str}."""
    kept, dropped = screen(questions, packs, doc_text, received)
    kept, missing_docs = split_document_requests(kept, missing, uploads_only)
    kept, held = hold_for_missing(kept, missing_docs)
    kept = merge_duplicates(kept)
    checks = must_ask(kept, packs, doc_text, held)
    kept = absorb(kept, checks) + checks
    kept += ask_timetable_clash(kept, doc_text, held)
    # B1 (v1 re-test): one question per point and a fixed budget, so the list does not swing with the model's wording
    from tender_app import clarify_stable
    kept, held_back = clarify_stable.stabilise(kept)
    dropped = list(dropped) + held_back
    tidy_citations(kept, received, documents)
    for q in kept:
        p = str(q.get("priority") or "Medium").capitalize()
        q["priority"] = p if p in ("Critical", "High", "Medium", "Low") else "Medium"
        if q.get("origin") == "contradiction" and _letter(q) == "A":
            q["priority"] = "Critical"  # any contradiction on deadlines or addresses (spec stage 6)
        q["group"] = _letter(q)
        q["group_title"] = GROUP_TITLE[q["group"]]
        q["reference"] = reference_of(q)
        q["bid_impact"] = q.get("why_it_matters") or q.get("bid_impact") or ""
        q["category"] = q.get("heading") or q["group_title"]

    priority_note = balance_priorities(kept)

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
    return {"questions": final, "dropped": dropped, "missing_documents": missing_docs, "held_for_documents": held,
            "priority_note": priority_note}


def balance_priorities(questions: list[dict]) -> str:
    """Critical means "can't price, or a pass/fail risk" (Colchester review, rule 7). When more than a third are Critical,
    the ones that are neither a contradiction nor about eligibility, the deadline or evaluation become High, the most
    specific (cited) first kept. Returns a note when it had to do so."""
    n = len(questions)
    crit = [q for q in questions if q["priority"] == "Critical"]
    limit = max(1, n // 3)
    if n < 6 or len(crit) <= limit:  # a short list of genuinely critical points is left alone
        return ""
    keep_first = sorted(crit, key=lambda q: (q.get("origin") != "contradiction", q["group"] not in "AB", q.get("not_covered", False)))
    for q in keep_first[limit:]:
        if q.get("origin") == "contradiction":
            continue
        q["priority"] = "High"
        q["priority_lowered"] = True
    still = sum(1 for q in questions if q["priority"] == "Critical")
    return (f"{len(crit)} of {n} questions were marked Critical; {len(crit) - still} were lowered to High so that Critical "
            "stays for what you cannot price or could fail on.")


def coverage(questions: list[dict], nothing_to_ask: list[str], headings: dict[str, list[str]],
             pack_unread: bool = False, missing: list[dict] | None = None) -> list[dict]:
    """Each heading of the checklist: how many questions, or that it was checked and nothing needed asking. When the
    pack is on the buyer's portal and was not read, a heading with no question says "upload the pack to check". A
    section whose own document is missing (the specification, the pre-construction information) is not "covered by
    the pack" (8 Dec re-test): it says which document to upload."""
    out = []
    waiting = sections_waiting(missing)
    for h, letter in HEADINGS:
        if not headings.get(h):
            continue
        n = sum(1 for q in questions if (q.get("heading") or "") == h or q.get("group") == letter)
        status = ("questions" if n else "upload the pack to check" if pack_unread
                  else ("nothing to ask" if h in nothing_to_ask else "no questions"))
        row = {"heading": h, "letter": letter, "count": n, "status": status}
        if letter in waiting and not pack_unread:
            row["waiting_for"] = waiting[letter]
            if status == "nothing to ask":
                row["status"] = "upload the missing document to check"
        out.append(row)
    return out


_NUM_WORDS = {2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine", 10: "ten"}


def summary_text(questions: list[dict], cov: list[dict], packs: list[str], notice_only: bool,
                 missing: list[dict] | None = None) -> str:
    n = len(questions)
    contra = sum(1 for q in questions if q.get("origin") == "contradiction")
    crit = sum(1 for q in questions if q.get("priority") == "Critical")
    groups = len({q.get("group") for q in questions})
    labels = " and ".join(PACKS[p]["label"] for p in packs)
    covered = sum(1 for c in cov if (c.get("count") or c.get("status") == "nothing to ask") and not c.get("waiting_for"))
    text = (f"{n} question{'s' if n != 1 else ''} across {groups} section{'s' if groups != 1 else ''} "
            f"(sections covered {covered}/{len(cov)}), "
            f"checked against the {labels} pack{'s' if len(packs) > 1 else ''}. "
            f"{contra} come{'s' if contra == 1 else ''} from contradictions between documents; {crit} "
            f"{'is' if crit == 1 else 'are'} critical.")
    # 10 Dec live test: "The ten marked Send first" with 8 questions. The number is the number marked.
    first = sum(1 for q in questions if q.get("send_first"))
    if first:
        text += (" The one marked \"Send first\" matters most." if first == 1 else
                 f" The {_NUM_WORDS.get(first, str(first))} marked \"Send first\" matter most.")
    if missing:
        text = (f"Partial: {len(missing)} referenced document{'s are' if len(missing) != 1 else ' is'} missing "
                f"({', '.join(d['name'] for d in missing[:6])}{' …' if len(missing) > 6 else ''}). Upload "
                f"{'them' if len(missing) != 1 else 'it'} for a complete analysis. ") + text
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


def is_legacy(questions: list[dict]) -> bool:
    """Grouped the pre-8 Dec way (P, E, T, S, C, L, H)? A saved analysis keeps its own groups and titles."""
    groups = [q.get("group") for q in questions]
    if not groups or not all(g in LEGACY_GROUP_TITLE for g in groups):
        return False
    if any(g in "PTSL" for g in groups):
        return True
    return any(q.get("group_title") == LEGACY_GROUP_TITLE[q["group"]] for q in questions)


def letter_body(questions: list[dict]) -> list[str]:
    """The questions for the email: under group headings, numbered by ref, the source in brackets first (spec section 6)."""
    lines: list[str] = []
    n = 0
    legacy = is_legacy(questions)
    order, titles = (LEGACY_GROUP_ORDER, LEGACY_GROUP_TITLE) if legacy else (GROUP_ORDER, GROUP_TITLE)
    for g in order:
        group = [q for q in questions if q.get("group") == g]
        if not group:
            continue
        n += 1
        lines.append(f"{g}. {titles[g]}" if not legacy else f"{n}. {titles[g]}")
        for q in group:
            src = q.get("reference") or ""
            text = q.get("question", "")
            lines.append(f"{q['ref']}. {f'({src}) ' if src and not text.startswith('(') else ''}{text}")
        lines.append("")
    return lines


def tidy_answered(items: list[dict], received: list[str] | None = None) -> list[dict]:
    """The "Already answered" list in the same short names as the questions (round 2: it still showed a long file name
    and "Pre-Construction Information (2) (2)")."""
    long_names = sorted({n for n in (received or []) if n}, key=len, reverse=True)
    for it in items or []:
        if not isinstance(it, dict):
            continue
        if it.get("answered_in"):
            # each file name in it becomes the short name; the rest ("Q3 (asked by another bidder)") is kept
            t = re.sub(r"[^;,|()]+?\.(?:pdf|docx?|xlsx?|xlsm|txt)\b", lambda m: short_doc(m.group(0).strip()),
                       str(it["answered_in"]), flags=re.I)
            it["answered_in"] = re.sub(r"\s*\|\s*(?:section|clause|para(?:graph)?)?\s*", " ", t, flags=re.I).strip()
        for k in ("question", "answer", "answered_in", "answered_by", "reason"):
            t = str(it.get(k) or "")
            if not t:
                continue
            for n in long_names:
                for v in (n, re.sub(r"\.(pdf|docx?|xlsx?|xlsm|txt)$", "", n, flags=re.I)):
                    if len(v) > 12 and v in t:
                        t = t.replace(v, short_doc(n))
            t = re.sub(r"(?:\s*\(\d\)){2,}", "", t)
            t = re.sub(r"\bITT\s*(?:&|and)\s*Bidder Guidance\b", "ITT", t)
            it[k] = t
    return items
