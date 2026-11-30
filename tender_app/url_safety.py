"""Which web addresses the server may fetch on a user's behalf.

A tender's `detail_url` and the document links found on a portal page are fetched by the server (to read the documents for the summary,
bid plan, draft and detailed analysis). A request that names its own `detail_url` could point the server at an internal address (the
database host, a cloud metadata service). Everything the server fetches for those features goes through these checks first.

  is_public_http_url(url)               http(s), a host name, and every address it resolves to is a public one
  host_matches(url, root_url)           the url's host is the portal's host or one of its sub-domains
  trusted_detail_url(client, stored, roots)
                                        the client's address only when it is public and on the portal's own domain; else the stored one
"""
from __future__ import annotations

import ipaddress
import socket
import urllib.parse
from functools import lru_cache
from typing import Callable, Iterable


def _public_ip(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return not (a.is_private or a.is_loopback or a.is_link_local or a.is_multicast or a.is_reserved or a.is_unspecified)


@lru_cache(maxsize=1024)
def _host_is_public(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except OSError:
        return False
    ips = {i[4][0] for i in infos}
    return bool(ips) and all(_public_ip(ip) for ip in ips)


def is_public_http_url(url: object, host_is_public: Callable[[str], bool] | None = None) -> bool:
    """True for an http(s) address with a host name whose every resolved address is public. No credentials in the address."""
    s = str(url or "").strip()
    if not s or len(s) > 2000:
        return False
    try:
        p = urllib.parse.urlparse(s)
        host = p.hostname
    except ValueError:
        return False
    if p.scheme not in ("http", "https") or not host or p.username or p.password:
        return False
    return (host_is_public or _host_is_public)(host.lower())


def host_matches(url: object, root_url: object) -> bool:
    """The address is on the same host as root_url, or a sub-domain of it (www.example.gov.uk matches example.gov.uk)."""
    try:
        h = (urllib.parse.urlparse(str(url or "")).hostname or "").lower()
        r = (urllib.parse.urlparse(str(root_url or "")).hostname or "").lower()
    except ValueError:
        return False
    if not h or not r:
        return False
    r = r[4:] if r.startswith("www.") else r
    return h == r or h.endswith("." + r)


def trusted_detail_url(client_url: object, stored_url: object, roots: Iterable[object],
                       host_is_public: Callable[[str], bool] | None = None) -> str:
    """The address to fetch for a notice. The client's own address is used only when it is public and on one of the portal's
    domains; otherwise the stored address (from our own data) is used when it is public; otherwise nothing."""
    c = str(client_url or "").strip()
    if c and is_public_http_url(c, host_is_public) and any(host_matches(c, r) for r in roots if r):
        return c
    s = str(stored_url or "").strip()
    if s and is_public_http_url(s, host_is_public):
        return s
    return ""
