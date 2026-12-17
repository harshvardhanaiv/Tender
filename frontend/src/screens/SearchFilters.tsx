// Tender search filters (Phase 3 step 8, last part): what the filter bar's popovers draw and the portal line under the
// search box. Each draws exactly the markup of the old view from the same model:
//  - the portal line (#portalSummaryChips): SearchStatus.portalSummaryHtml(portalSummaryModel(...)) in web/search-status.js
//  - the recent and saved search chips (#rmSearchChips): searchChipsHtml(searchChipsModel()) in
//    js/app/11-search-chips.js
//  - the country and portal pills (#rmCountryPills, #rmPortalPills): rmCountryPillsHtml() / rmPortalPillsHtml() in
//    05-filter-panels.js
//  - the county picker's box, region tabs and counties (#rmCountyMultiChips, #rmCountyRegionTabs, #rmCountyOptionsList):
//    rmCountyChipsHtml() / rmRegionTabsHtml() / rmCountyOptionsHtml() in 09-county-filter.js
// Clicks are the old code's listeners on each list (data-portal-action, data-select / data-remove / ..., data-rm-country,
// data-rm-portal, data-rm-all-portals, data-region, data-county, data-region-toggle, and a change on a county's box).

import { css } from "../format";

/* eslint-disable @typescript-eslint/no-explicit-any */
const s = (v: unknown) => (v == null ? "" : String(v));
const noop = () => {};

// ── a flag ───────────────────────────────────────────────────────────────────────────────────────────────────────
type Flag = { src: string; alt: string } | null;
const FLAG_IMG_STYLE = "vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;";

/** flagViewHtml() (08-portals-countries.js): the picture, or a globe when there is no country code */
function FlagImg({ f }: { f: Flag }) {
  if (!f) return <>{"🌐"}</>;
  return <img src={s(f.src)} width={20} height={12} alt={s(f.alt)} style={css(FLAG_IMG_STYLE)} />;
}

// ── the portal line ──────────────────────────────────────────────────────────────────────────────────────────────
type PortalChip = { id: string; status: string; label: string; title: string; icon: string; text: string; action: string; site: string; retryTip?: string };
type Reason = { name: string; sep: string; rest: string };
type Summary = { open: boolean; count: string; names: string; chips: PortalChip[]; reasons: Reason[] };
type PortalLine = { live: boolean; chips: PortalChip[]; summary: Summary | null; times: string[]; empty: boolean };

function ChipAction({ c }: { c: PortalChip }) {
  if (c.action === "retry") return <button key="retry" type="button" className="portal-summary__action" data-portal-action="retry" data-portal={s(c.id)} title={c.retryTip ? s(c.retryTip) : undefined}>Retry</button>;
  if (c.action === "resume") {
    return <button key="resume" type="button" className="portal-summary__action" data-portal-action="resume" data-portal={s(c.id)} title={`Search ${s(c.label)} again`}>Resume</button>;
  }
  if (c.action === "pause") {
    return (
      <button key="pause" type="button" className="portal-summary__action portal-summary__action--pause" data-portal-action="pause" data-portal={s(c.id)}
        title={`Pause ${s(c.label)}; the other portals carry on`}>Pause</button>
    );
  }
  return null;
}

/** chipViewHtml() (search-status.js) */
function PortalChipView({ c }: { c: PortalChip }) {
  return (
    <span className={`portal-summary__chip portal-summary__chip--${s(c.status)}`} data-portal={s(c.id)} title={s(c.title)}>
      <span className="portal-summary__icon" aria-hidden="true">{s(c.icon)}</span>
      <span className="portal-summary__name">{s(c.label)}</span>
      <span className="portal-summary__text">{s(c.text)}</span>
      <ChipAction c={c} />
      {c.site ? <a className="portal-summary__action" href={s(c.site)} target="_blank" rel="noopener noreferrer">Open site</a> : null}
    </span>
  );
}

/** portalSummaryHtml(): while the search runs, every portal's chip; after it, the fold of incomplete portals and the times.
 *  The chips are keyed by portal, so a chip that did not change keeps spinning and the line keeps its sideways scroll. */
export function PortalSummary({ live, chips, summary, times }: PortalLine) {
  if (live) {
    if (!chips.length) return null;
    return <div className="portal-summary__chips portal-summary__chips--live">{chips.map((c) => <PortalChipView key={c.id} c={c} />)}</div>;
  }
  return (
    <>
      {summary ? (
        // open is drawn only when it changes; the reader opening or closing the fold is remembered by search-status.js
        <details className="portal-summary__fold" open={summary.open}>
          <summary>
            <span className="portal-summary__icon" aria-hidden="true">ⓘ</span>{` ${s(summary.count)} incomplete`}
            <span className="portal-summary__names">{s(summary.names)}</span>
          </summary>
          <div className="portal-summary__chips">{summary.chips.map((c) => <PortalChipView key={c.id} c={c} />)}</div>
          {summary.reasons.map((r, i) => (
            <div key={i} className="portal-summary__reason" title={s(r.name) + s(r.sep) + s(r.rest)}><b>{s(r.name)}</b>{s(r.sep) + s(r.rest)}</div>
          ))}
        </details>
      ) : null}
      {times.length ? <div className="portal-summary__times">{times.map(s).join("  |  ")}</div> : null}
    </>
  );
}

// ── the recent and saved search chips ────────────────────────────────────────────────────────────────────────────
type SearchChip = {
  kind: "saved" | "recent"; key: string; id: string; hasId: boolean; q: string; scope: string; scopeLabel: string;
  label: string; selected: boolean; alertOn: boolean; active: boolean;
};
type Chips = { saved: SearchChip[]; recent: SearchChip[]; savedLabel: string; recentLabel: string; multi: { picked: number; over: boolean; tip: string } | null };

function AlertButton({ c }: { c: SearchChip }) {
  if (!c.hasId) return null;
  const on = c.alertOn;
  if (c.kind === "saved") {
    return (
      <button className={"search-chip__alert" + (on ? " search-chip__alert--on" : "")} data-toggle-saved-alert="1" data-id={s(c.id)}
        title={on ? "Email alerts on — click to turn off" : "Turn on email alerts for this saved search"} aria-label="Toggle saved search email alerts">{on ? "🔔" : "🔕"}</button>
    );
  }
  return (
    <button className={"search-chip__alert" + (on ? " search-chip__alert--on" : "")} data-toggle-alert="1" data-id={s(c.id)}
      title={on ? "Email alerts on for this search — click to turn off" : "Turn on email alerts for this search"} aria-label="Toggle email alerts">{on ? "🔔" : "🔕"}</button>
  );
}

/** searchChipHtml() */
function SearchChipView({ c }: { c: SearchChip }) {
  const saved = c.kind === "saved";
  const cls = "search-chip" + (saved ? " search-chip--saved" : "") + (c.selected ? " search-chip--selected" : "") + (c.active ? " search-chip--active" : "");
  return (
    <span className={cls} data-skey={s(c.key)} data-kind={c.kind} data-id={s(c.id)} data-q={s(c.q)} data-scope={s(c.scope)}
      data-scope-label={saved ? s(c.scopeLabel) : undefined}>
      <button className="search-chip__select" data-select="1" aria-pressed={c.selected ? "true" : "false"} title="Add to this search"
        aria-label={`Select ${s(c.label)}`}>{c.selected ? "✓" : "+"}</button>
      <span className="search-chip__text">{s(c.label)}</span>
      <AlertButton c={c} />
      {saved
        ? <button className="search-chip__remove" data-remove="1" data-q={s(c.q)} data-scope={s(c.scope)} title="Remove saved search" aria-label="Remove">×</button>
        : <button className="search-chip__remove" data-remove-recent="1" data-q={s(c.q)} data-scope={s(c.scope)} title="Remove recent search" aria-label="Remove">×</button>}
    </span>
  );
}

/** searchChipsHtml(): the saved row, the recent row (with Clear all) and the "Search together" bar */
export function SearchChips({ saved, recent, savedLabel, recentLabel, multi }: Chips) {
  return (
    <>
      {saved.length ? (
        <div className="chip-row chip-row--saved">
          <span className="chip-row__label">{s(savedLabel)}</span>
          {saved.map((c) => <SearchChipView key={c.key} c={c} />)}
        </div>
      ) : null}
      {recent.length ? (
        <div className="chip-row chip-row--recent" style={saved.length ? { marginTop: "6px" } : undefined}>
          <span className="chip-row__label">{s(recentLabel)}</span>
          <button className="clear-recent-btn" data-clear-recent="1" title="Clear all" aria-label="Clear all">
            <span className="clear-recent-btn__icon">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <path d="M16.5 3.5a1.5 1.5 0 0 1 2.12 0l1.88 1.88a1.5 1.5 0 0 1 0 2.12l-3 3-4-4 3-3z" />
                <path d="M10.8 8.8a1.5 1.5 0 0 1 2.12 0l2.28 2.28a1.5 1.5 0 0 1 0 2.12l-1.2 1.2a1.5 1.5 0 0 1-2.12 0l-2.28-2.28a1.5 1.5 0 0 1 0-2.12l1.2-1.2z" />
                <path d="M11.5 13.2l-5.8 5.8c-1 1-1.7 2.2-1.7 3.5 1.3 0 2.5-.7 3.5-1.7l1.7-1.7 1.6.8 3.7-3.7-3-3z" />
              </svg>
            </span>
          </button>
          {recent.map((c) => <SearchChipView key={c.key} c={c} />)}
        </div>
      ) : null}
      {multi ? (
        <div className={"chip-multibar" + (multi.over ? " chip-multibar--over" : "")} role="group" aria-label="Combine searches">
          <span className="chip-multibar__text">{`${multi.picked} selected`}</span>
          <button type="button" className="btn btn--primary btn--small" data-multi-search="1" disabled={multi.picked < 2 || multi.over}
            title={multi.over ? s(multi.tip) : undefined}>Search together</button>
          <button type="button" className="btn btn--small" data-multi-clear="1">Clear</button>
          {multi.over ? <span className="chip-multibar__warn" role="alert">{s(multi.tip)}</span> : null}
        </div>
      ) : null}
    </>
  );
}

// ── the country and portal pills ─────────────────────────────────────────────────────────────────────────────────
type CountryPills = { pills: { name: string; flag: Flag; active: boolean }[] };
type PortalPills = { allSelected: boolean; pills: { id: string; label: string; flag: Flag; active: boolean }[] };

/** rmCountryPillsHtml() */
export function RmCountryPills({ pills }: CountryPills) {
  return (
    <>
      {pills.map((c) => (
        <button key={c.name} type="button" className={"rm-pill" + (c.active ? " active" : "")} data-rm-country={s(c.name)}>
          <FlagImg f={c.flag} />{" " + s(c.name)}
        </button>
      ))}
      <button type="button" className="rm-pill" data-rm-manage-countries="1" title="Manage all international countries in My Profile">⚙️ Manage in Profile</button>
    </>
  );
}

/** rmPortalPillsHtml() */
export function RmPortalPills({ allSelected, pills }: PortalPills) {
  return (
    <>
      <button type="button" className={"rm-pill" + (allSelected ? " active" : "")} data-rm-all-portals="1"><span>All portals</span></button>
      {pills.map((p) => (
        <button key={p.id} type="button" className={"rm-pill" + (p.active ? " active" : "")} data-rm-portal={s(p.id)}>
          <FlagImg f={p.flag} /><span>{s(p.label)}</span>
        </button>
      ))}
    </>
  );
}

// ── the county picker ────────────────────────────────────────────────────────────────────────────────────────────
type CountyChips = { kind: "placeholder" | "names" | "count"; text?: string; names?: string[]; n?: number };
type Tab = { region: string; active: boolean; known: boolean; flag: Flag; text: string; count: number };
type Group = { region: string; known: boolean; flag: Flag; total: number; allSelected: boolean; options: { name: string; checked: boolean }[] };
type County = { chips: CountyChips; tabs: Tab[]; groups: Group[] };

/** rmCountyChipsHtml(): what the county box shows */
export function RmCountyChips({ kind, text, names, n }: CountyChips) {
  if (kind === "placeholder") return <span className="rm-multiselect-placeholder">{s(text)}</span>;
  if (kind === "names") {
    return (
      <>
        {(names || []).map((name) => (
          <span key={name} className="rm-multiselect-chip">{s(name)}<span className="rm-multiselect-chip-remove" data-county={s(name)}>✕</span></span>
        ))}
      </>
    );
  }
  return <span className="rm-multiselect-chip">{`${s(n)} Counties Selected`}<span className="rm-multiselect-chip-remove" data-county="__all__">✕</span></span>;
}

/** rmRegionTabsHtml() */
export function RmCountyTabs({ tabs }: County) {
  return (
    <>
      {tabs.map((t) => (
        <button key={t.region} type="button" className={"rm-region-tab" + (t.active ? " active" : "")} data-region={s(t.region)}>
          {t.known ? <><FlagImg f={t.flag} />{" "}</> : null}{s(t.text)}
          {t.count > 0 ? <>{" "}<span className="rm-region-tab-count">{t.count}</span></> : null}
        </button>
      ))}
    </>
  );
}

/** rmCountyOptionsHtml(): the counties grouped by region, each group with its Select all / Deselect all */
export function RmCountyOptions({ groups }: County) {
  if (!groups.length) return <div style={css("padding: 8px 12px; font-size: 12px; color: var(--muted);")}>No county found</div>;
  return (
    <>
      {groups.map((g) => (
        <div key={g.region} className="rm-multiselect-group">
          <div className="rm-multiselect-group-header">
            <span>{g.known ? <><FlagImg f={g.flag} />{" "}</> : null}{s(g.region) + " "}<span className="rm-group-count">{`(${g.total})`}</span></span>
            <button type="button" className="rm-group-select-btn" data-region-toggle={s(g.region)}>{`${g.allSelected ? "Deselect all" : "Select all"} (${g.total})`}</button>
          </div>
          {g.options.map((o) => (
            <label key={o.name} className={"rm-multiselect-option" + (o.checked ? " selected" : "")}>
              {/* 09-county-filter.js redraws straight after the change, from what was drawn */}
              <input type="checkbox" value={s(o.name)} checked={o.checked} onChange={noop} />
              <span>{s(o.name)}</span>
            </label>
          ))}
        </div>
      ))}
    </>
  );
}

// ── the Saved searches window (Phase 3 step 12) ─────────────────────────────────────────────────────────────────
// savedSearchesHtml(savedSearchesModel()) in 11-search-chips.js. The window's own listener handles the clicks
// (data-saved-run, data-saved-rename, data-saved-alert, data-saved-delete).
type SavedRow = { id: string | null; label: string; q: string; scope: string; scopeText: string; alertOn: boolean };
type SavedList = { kind: "failed" | "empty" | "list"; rows: SavedRow[] };

export function SavedSearches({ kind, rows }: SavedList) {
  if (kind === "failed") {
    return <p className="muted" role="alert" style={{ margin: "12px 0" }}>Your saved searches could not be loaded just now. Close this window and open it again.</p>;
  }
  if (kind === "empty") {
    return <p className="muted" style={{ margin: "12px 0" }}>No saved searches yet. Run a search and click <strong>☆</strong> to save it here.</p>;
  }
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} className="saved-search-row" data-id={s(r.id)}>
          <div className="saved-search-row__text">
            <div style={{ fontWeight: 600 }}>{s(r.label)}</div>
            <div className="muted" style={{ fontSize: "12px" }}>Search: <code>{s(r.q)}</code>{` · ${s(r.scopeText)}`}</div>
          </div>
          <div className="saved-search-row__actions">
            <button type="button" className="btn btn--small btn--primary" data-saved-run={s(r.id)} data-q={s(r.q)} data-scope={s(r.scope)}>Run</button>
            {r.id != null ? <button type="button" className="btn btn--small btn--secondary" data-saved-rename={r.id}>Rename</button> : null}
            {r.id != null ? (
              <button type="button" className={"btn btn--small " + (r.alertOn ? "btn--primary" : "btn--secondary")} data-saved-alert={r.id}
                title="Toggle email alerts">{r.alertOn ? "🔔 Alerts on" : "🔕 Alerts off"}</button>
            ) : null}
            <button type="button" className="btn btn--small btn--secondary" data-saved-delete="1" data-q={s(r.q)} data-scope={s(r.scope)} aria-label="Delete">Delete</button>
          </div>
        </div>
      ))}
    </>
  );
}
