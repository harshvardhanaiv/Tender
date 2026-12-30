"""Singapore (GeBIZ): the public list of open opportunities, searched with the page's own search box.

The page is a form (JavaServer Faces): the search is a post of the form as it was served, answered with where to read the
results. Names such as "contentForm:j_idt180" change with each release of the site, so they are read from the page.
"""
from __future__ import annotations

import re
from typing import Any
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from .world_portals import HEADERS, Answer, changed_page, checked, day, row, says_why, when

LABEL = "Singapore (GeBIZ)"
URL = "https://www.gebiz.gov.sg/ptn/opportunity/BOListing.xhtml"
# ten to a page
MAX_PAGES = 5


@says_why(LABEL)
def search_gebiz_api(keyword: str, timeout: int = 15, notes: dict[str, Any] | None = None) -> Answer:
    with requests.Session() as session:
        session.headers.update(HEADERS)
        page = BeautifulSoup(checked(session.get(URL, params={"origin": "menu"}, timeout=timeout)).content, "html.parser")
        if keyword:
            box = page.find("input", attrs={"name": re.compile(r"_searchBar_INPUT-SEARCH$")})
            if box is None:
                raise changed_page()
            bar = box["name"].rsplit("_searchBar_", 1)[0]
            answer = _press(session, page, f"{bar}_searchBar_BUTTON-GO", "Go", bar, {box["name"]: keyword.replace('"', "")}, timeout)
            to = re.search(r'<redirect url="([^"]+)"', answer)
            if not to:
                raise changed_page()
            page = BeautifulSoup(checked(session.get(urljoin(URL, to.group(1).replace("&amp;", "&")), timeout=timeout)).content, "html.parser")
        tab = page.find("input", value=re.compile(r"^Open \([\d,]+\)$"))
        if tab is None:
            if page.find(string=re.compile(r"No opportunity found", re.I)):
                return [], None
            raise changed_page()
        total = int(re.sub(r"\D", "", tab["value"]))
        rows, state = _rows(page), ""
        if total and not rows:
            raise changed_page()
        for _ in range(MAX_PAGES - 1):
            if len(rows) >= total:
                break
            more = page.find("input", value="Next", disabled=False)
            if more is None:
                break
            repeat = more["name"].rsplit(":", 1)[0]
            answer = _press(session, page, more["name"], "Next", repeat.rsplit(":", 1)[0], {}, timeout,
                            render=f"{repeat} contentForm dialogForm", state=state)
            # the page's state comes beside the changed parts, not inside them
            state = "".join(re.findall(r'<update id="[^"]*javax\.faces\.ViewState[^"]*"><!\[CDATA\[(.*?)\]\]>', answer, re.S)[-1:])
            page = BeautifulSoup("".join(re.findall(r"<!\[CDATA\[(.*?)\]\]>", answer, re.S)), "html.parser")
            fresh = _rows(page)
            if not fresh or fresh.keys() <= rows.keys():
                break
            rows.update(fresh)
    if notes is not None:
        notes["available"] = total
    return list(rows.values()), None


def _press(session: requests.Session, page: BeautifulSoup, button: str, label: str, execute: str, values: dict[str, str],
           timeout: int, render: str | None = None, state: str = "") -> str:
    """The form posted the way the page's own script does when `button` is pressed; the answer is a list of changes."""
    form = page.find("form", id="contentForm")
    if form is None:
        raise changed_page()
    data: list[tuple[str, str]] = []
    for field in form.find_all("input"):
        name, kind = field.get("name"), (field.get("type") or "text").lower()
        if not name or kind == "submit" or (kind in ("checkbox", "radio") and not field.has_attr("checked")):
            continue
        data.append((name, values.get(name, field.get("value") or "")))
    if not any(name == "javax.faces.ViewState" for name, _ in data):
        held = page.find("input", attrs={"name": "javax.faces.ViewState"})
        data.append(("javax.faces.ViewState", state or (held.get("value") if held is not None else "") or ""))
    data += [("javax.faces.source", button), ("javax.faces.partial.event", "click"), ("javax.faces.partial.execute", execute),
             ("javax.faces.partial.render", render or execute), ("javax.faces.behavior.event", "action"),
             ("javax.faces.partial.ajax", "true"), (button, label)]
    return checked(session.post(URL, data=data, headers={"Faces-Request": "partial/ajax"}, timeout=timeout)).text


def _rows(page: BeautifulSoup) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for link in page.select('a[href*="docCode="]'):
        code = link["href"].split("docCode=", 1)[1].split("&", 1)[0]
        box = link.find_parent("div", class_="formColumns_MAIN")
        title = " ".join(link.get_text(" ").split())  # the words searched for are marked inside the title
        if not code or not title or box is None:
            continue
        said: dict[str, str] = {}
        for line in box.select(".formOutputText_MAIN"):
            name, value = line.find("label"), line.select_one(".formOutputText_VALUE-DIV")
            if name and value:
                said[name.get_text(strip=True)] = " ".join(value.get_text(" ").split())
        closing = box.find(string=re.compile(r"^\s*Closing on"))
        after = closing.find_next(class_=re.compile("outputText_DATE")) if closing else None
        head = link.find_previous(class_="formSectionHeader6_TEXT")
        out[code] = row(
            "gebiz", LABEL,
            resource_id=code,
            title=title,
            reference=head.get_text(" ", strip=True).split(" - ", 1)[-1].strip() if head else "",
            description=said.get("Procurement Category", "").replace("⇒", ">"),
            contracting_authority=said.get("Agency") or "Government of Singapore",
            location="Singapore",
            procedure=head.get_text(" ", strip=True).split(" - ", 1)[0].strip() if head else "",
            submission_deadline=day(when(after.get_text(" "), "%d %b %Y %I:%M%p", "%d %b %Y %I:%M %p", "%d %b %Y"), with_time=True) if after else "",
            date_published=day(when(said.get("Published", ""), "%d %b %Y %I:%M %p", "%d %b %Y")),
            detail_url=f"https://www.gebiz.gov.sg/ptn/opportunity/directlink.xhtml?docCode={code}",
        )
    return out
