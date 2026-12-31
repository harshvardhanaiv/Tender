// Buyer and Supplier intelligence around the lists and profiles: the supplier list's and profile's loading and error boxes,
// the "No Matching Supplier Found" panel, the "Did you mean" / "Also a buyer" hints, the "Records sharing the name" box,
// the pager under the supplier list, the buyer feed's placeholder cards and error box, the renewals table's loading row,
// the note about hidden buyers. Each draws exactly the markup of the matching view in js/app/41-profile-page.js
// (supplierStateHtml, supplierHintsHtml, supplierGroupHtml, supplierPagerHtml, buyerStateHtml, buyerHiddenNoteHtml) from the
// same plain model. The old code handles the clicks: data-supplier-page / data-supplier-per-page (a listener on the pager),
// data-supplier-suggest / -buyer / -wonfrom, data-group-open, data-buyer-retry, #buyerShowAll / #buyerHideNoSector.
import { Fragment } from "react";
import { css } from "../format";

const s = (v: unknown) => (v == null ? "" : String(v));

function Spin({ size }: { size: number }) {
  return (
    <svg className="spin-icon" width={String(size)} height={String(size)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
      <path d="M12 2 a10 10 0 0 1 10 10"></path>
    </svg>
  );
}

/** supplierStateHtml(): listLoading, listError, detailLoading, detailError, noMatch (text = the query) */
export function SupplierState({ kind, text }: { kind: string; text?: string }) {
  if (kind === "listLoading") {
    return (
      <div style={css("padding: 24px; text-align: center; color: var(--muted, #64748b);")}>
        <Spin size={20} />
        <div style={css("font-size: 12px; margin-top: 8px;")}>Loading suppliers...</div>
      </div>
    );
  }
  if (kind === "detailLoading") {
    return (
      <div style={css("padding: 40px; text-align: center; color: var(--muted, #64748b);")}>
        <Spin size={24} />
        <div style={css("font-size: 13px; margin-top: 10px;")}>Retrieving competitive intelligence profile...</div>
      </div>
    );
  }
  if (kind === "listError") return <div style={css("padding:16px; color:var(--critical-text, #ef4444); font-size:12px;")}>{"Error: " + s(text)}</div>;
  if (kind === "detailError") return <div style={css("padding:20px; color:var(--critical-text, #ef4444);")}>{"Error loading supplier profile: " + s(text)}</div>;
  if (kind !== "noMatch") return null;
  return (
    <div style={css("display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--muted, #64748b); text-align: center; padding: 24px;")}>
      <div style={css("font-size: 44px; opacity: 0.6; margin-bottom: 12px;")}>🔍</div>
      <h3 style={css("margin: 0 0 8px; font-size: 17px; color: var(--text, #0f172a); font-weight: 700;")}>No Matching Supplier Found</h3>
      <p style={css("font-size: 13px; max-width: 420px; line-height: 1.6; margin: 0;")}>
        {text ? <>{'"'}<strong>{s(text)}</strong>{'" does not match any supplier in our tracked database.'}</> : "Your current filters have no matching results."}
      </p>
      <div style={css("font-size: 12px; margin-top: 16px; color: var(--muted, #64748b); background: var(--surface-2, #f1f5f9); padding: 14px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); text-align: left; max-width: 460px;")}>
        <div style={css("font-weight: 700; margin-bottom: 6px;")}>💡 Growing Tracked Database</div>
        <div style={css("line-height: 1.5;")}>
          {"This is a "}<strong>curated database</strong>{" of suppliers with verified public sector awards sourced from "}<strong>Contracts Finder &amp; Find a Tender</strong>
          {". Our pipeline continuously ingests awarded notices directly from official UK OCDS public feeds."}
        </div>
        <div style={css("margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border, #e2e8f0);")}>
          <strong>Not finding who you're looking for?</strong><br />
          {"• Try a shorter or alternate company name"}<br />
          {"• Use the "}<strong>Sync More Awards</strong>{" button to expand coverage"}<br />
          {"• The supplier may not have won UK public sector awarded contracts yet"}
        </div>
      </div>
    </div>
  );
}

type Hints = { query: string; wide?: boolean; widened?: boolean; place?: { trade: string; name: string; unknown: number } | null; suggest: string; buyers: { name: string; contracts: string }[] };

/** supplierHintsHtml() */
export function SupplierHints({ query, wide, widened, place, suggest, buyers }: Hints) {
  return (
    <>
      {place ? (
        <div className="supplier-hint">
          {`Suppliers of "${s(place.trade)}" in or near ${s(place.name)}, or with contracts there.${place.unknown ? ` ${s(place.unknown)} with no location on record ${place.unknown === 1 ? "is" : "are"} listed last.` : ""} `}
          <button type="button" className="fai-link" data-supplier-names="">Company names only</button>
        </div>
      ) : widened ? (
        <div className="supplier-hint">
          {'Suppliers that won contracts matching "' + s(query) + '", as well as names that match. '}
          <button type="button" className="fai-link" data-supplier-names="">Company names only</button>
        </div>
      ) : wide ? (
        <div className="supplier-hint">
          {"Looking for a trade, not a company name? "}
          <button type="button" className="fai-link" data-supplier-widen="">{'Find companies that won "' + s(query) + '" contracts'}</button>
        </div>
      ) : null}
      {suggest ? (
        <div className="supplier-hint">
          {'No supplier is called "' + s(query) + '". Did you mean '}
          <button type="button" className="fai-link" data-supplier-suggest={s(suggest)}>{s(suggest)}</button>?
        </div>
      ) : null}
      {buyers.length ? (
        <div className="supplier-hint">
          {"Also a buyer: "}
          {buyers.map((b, i) => (
            <Fragment key={i}>
              {i ? " · " : null}
              <button type="button" className="fai-link" data-supplier-buyer={s(b.name)}>{s(b.name)}</button>{" "}
              <span className="supplier-hint__n">{s(b.contracts) + " contracts"}</span>{" "}
              <button type="button" className="fai-link" data-supplier-wonfrom={s(b.name)}>suppliers that won from it</button>
            </Fragment>
          ))}
          {". Open it in Buyer intelligence to see what it buys."}
        </div>
      ) : null}
    </>
  );
}

type Group = { brand: string; note: string; summary: string; members: { id: string; name: string; line: string }[] };

/** supplierGroupHtml(): the "Records sharing the name" box in the supplier profile */
export function SupplierGroup({ brand, note, summary, members }: Group) {
  return (
    <details style={css("margin-top:12px; border:1px solid var(--border,#e2e8f0); border-radius:8px; padding:8px 12px; font-size:12px;")}>
      <summary style={css("cursor:pointer; font-weight:700;")}>{'Records sharing the name "' + s(brand) + '": ' + s(summary)}</summary>
      <div style={css("color:var(--muted,#64748b); margin:6px 0;")}>{s(note)}</div>
      {members.map((r, i) => (
        <div key={i + ":" + r.id} style={css("display:flex; justify-content:space-between; gap:8px; padding:4px 0; border-top:1px solid var(--border,#e2e8f0);")}>
          <a href="#" data-group-open={s(r.id)} style={css("font-weight:600;")}>{s(r.name)}</a>
          <span style={css("color:var(--muted,#64748b); white-space:nowrap;")}>{s(r.line)}</span>
        </div>
      ))}
    </details>
  );
}

type Pager = { line: string; page: number; pages: number; perPage: number; nums: number[] } | null;

const EDGE = "padding: 4px 8px; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff); color: var(--text, #334155); border-radius: 4px; font-size: 11px; font-weight: 600;";

function Edge({ to, off, title, label }: { to: number; off: boolean; title: string; label: string }) {
  return <button type="button" data-supplier-page={String(to)} disabled={off} style={css(EDGE + (off ? " opacity: 0.5; cursor: not-allowed;" : " cursor: pointer;"))} title={title}>{label}</button>;
}

/** supplierPagerHtml(): nothing with no results */
export function SupplierPager({ m }: { m: Pager }) {
  if (!m) return null;
  return (
    <div style={css("display: flex; flex-direction: column; gap: 8px;")}>
      <div style={css("display: flex; justify-content: space-between; align-items: center;")}>
        <span style={css("font-weight: 600; color: var(--text, #334155);")}>{s(m.line)}</span>
        <select id="selSupplierPerPage" data-supplier-per-page="1" aria-label="Suppliers per page" defaultValue={String(m.perPage)}
          style={css("height: 26px; font-size: 11px; padding: 2px 6px; border: 1px solid var(--border, #cbd5e1); border-radius: 4px; background: var(--surface, #fff); cursor: pointer;")}>
          {[25, 50, 100].map((n) => <option key={n} value={String(n)}>{n + " per page"}</option>)}
        </select>
      </div>
      <div style={css("display: flex; justify-content: space-between; align-items: center; gap: 6px;")}>
        <div style={css("display: flex; gap: 4px;")}>
          <Edge to={1} off={m.page === 1} title="First page" label="First" />
          <Edge to={m.page - 1} off={m.page === 1} title="Previous page" label="Prev" />
        </div>
        <div style={css("display: flex; gap: 3px;")}>
          {m.nums.map((i) => {
            const on = i === m.page;
            return (
              <button key={i} type="button" className="supplier-pager__num" data-supplier-page={String(i)} disabled={on}
                style={css(`min-width: 28px; height: 28px; padding: 0 6px; border: 1px solid ${on ? "var(--primary, #2563eb)" : "var(--border, #cbd5e1)"}; background: ${on ? "var(--primary, #2563eb)" : "var(--surface, #fff)"}; color: ${on ? "#fff" : "var(--text, #334155)"}; border-radius: 4px; font-size: 11px; font-weight: ${on ? "700" : "600"}; cursor: pointer; transition: all 0.15s ease;`)}>
                {String(i)}
              </button>
            );
          })}
        </div>
        <div style={css("display: flex; gap: 4px;")}>
          <Edge to={m.page + 1} off={m.page === m.pages} title="Next page" label="Next" />
          <Edge to={m.pages} off={m.page === m.pages} title="Last page" label="Last" />
        </div>
      </div>
    </div>
  );
}

/** buyerStateHtml(): feedLoading (four placeholder cards), feedError (with Retry), radarLoading (one table row) */
export function BuyerState({ kind }: { kind: string }) {
  if (kind === "feedLoading") {
    return (
      <>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="tf-skeleton-card">
            <span className="tf-skeleton-block"></span>
            <span className="tf-skeleton-block"></span>
            <span className="tf-skeleton-block"></span>
          </div>
        ))}
      </>
    );
  }
  if (kind === "feedError") {
    return (
      <div style={css("padding:32px 20px; text-align:center; background:var(--surface-2,#f8fafc); border-radius:8px; border:1px solid var(--border,#e2e8f0);")}>
        <div style={css("font-weight:700; color:var(--text,#0f172a); margin-bottom:6px; font-size:14px;")}>Could not load buyers</div>
        <div style={css("font-size:12px; color:var(--muted,#64748b); margin-bottom:10px;")}>Check your connection and try again.</div>
        <button type="button" className="btn btn--small" data-buyer-retry="1">Retry</button>
      </div>
    );
  }
  if (kind === "radarLoading") {
    return (
      <tr>
        <td colSpan={6} style={css("padding:28px 16px; text-align:center; color:var(--muted,#64748b); font-size:12.5px;")}>
          <svg className="spin-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={css("vertical-align:-3px; margin-right:6px;")}>
            <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
            <path d="M12 2 a10 10 0 0 1 10 10"></path>
          </svg>
          {" Loading renewals…"}
        </td>
      </tr>
    );
  }
  return null;
}

/** buyerHiddenNoteHtml() */
export function BuyerHiddenNote({ noSector, showAll, noLocation }: { noSector: string; showAll: boolean; noLocation: string }) {
  const head = noSector
    ? <>{s(noSector) + " buyers with no spend in your sector are hidden. "}<button type="button" className="btn btn--small btn--secondary buyer-note-btn" id="buyerShowAll">Show them</button></>
    : showAll ? <>{"Showing every buyer. "}<button type="button" className="btn btn--small btn--secondary buyer-note-btn" id="buyerHideNoSector">Hide buyers with no spend in your sector</button></> : null;
  return (
    <>
      {head}
      {head && noLocation ? <br /> : null}
      {noLocation ? s(noLocation) + ' buyers are not shown because their location is not known, so the distance filter cannot place them. Set the distance to "Any" to see them.' : null}
    </>
  );
}
