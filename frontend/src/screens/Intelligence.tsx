// Buyer and Supplier intelligence: the supplier results table, the buyer opportunity feed and the renewals table. Each
// draws exactly the markup of supplierListHtml() / buyerFeedHtml() / buyerRadarHtml() in js/app/41-profile-page.js, from the
// same plain model; the old code still loads the data, builds the model and handles the clicks (delegated on the lists).
import { css } from "../format";
import { keepOut } from "./foreign";

const s = (v: unknown) => (v == null ? "" : String(v));

/** A watchlist button: TFWatch.modelHtml() in web/watchlist.js (with its label unless label is false). watchlist.js keeps it
 *  in step with the list afterwards, so React leaves it to watchlist.js once drawn. */
export type Watch = { kind: string; key: string; name: string; from: string; on: boolean };
export function WatchButton({ w, label = true }: { w: Watch | null; label?: boolean }) {
  if (!w) return null;
  return (
    <button ref={keepOut} type="button" className={"tf-watch" + (w.on ? " is-on" : "")} data-watch="1" data-kind={s(w.kind)} data-key={s(w.key)}
      data-name={s(w.name)} data-from={s(w.from)} aria-pressed={w.on ? "true" : "false"} title={w.on ? "On your watchlist. Click to remove" : "Add to your watchlist"}>
      <span className="tf-watch__star" aria-hidden="true">{w.on ? "★" : "☆"}</span>{label ? <span className="tf-watch__label">{w.on ? "Watching" : "Watch"}</span> : null}
    </button>
  );
}

// ── Supplier intelligence: the results table ──

type SupplierRow = { id: string; active: boolean; name: string; display: string; reg: string; region: string; size: string; vcse: boolean;
  won: number; pct: number; value: string; fw: string; watch: Watch | null };
type SupplierList = { empty: true; q: string; rows?: undefined } | { empty?: undefined; rows: SupplierRow[] };

export function SupplierList(m: SupplierList) {
  if (!m.rows) {
    return (
      <div style={css("padding: 24px 16px; text-align: center; color: var(--muted, #64748b); font-size: 12px; line-height: 1.5;")}>
        <div style={css("font-size: 28px; margin-bottom: 8px;")}>🔍</div>
        <div style={css("font-weight: 700; font-size: 13px; color: var(--text, #0f172a); margin-bottom: 4px;")}>No matching suppliers found</div>
        <div>{`${m.q ? `Nothing matches "${m.q}"` : "No suppliers match the filters you set"} in the tracked database.`}</div>
        <div style={css("font-size: 11px; margin-top: 10px; color: var(--muted, #64748b); background: var(--surface-2, #f1f5f9); padding: 10px; border-radius: 6px; border: 1px solid var(--border, #cbd5e1); text-align: left;")}>
          {" 💡 "}<strong>Growing Database:</strong>{" This is a "}<strong>tracked subset</strong>{" of suppliers with public awards. Try broader search terms or click "}<strong>Sync More Awards</strong>{" to expand coverage. "}
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="sp-head" role="row"><span>Supplier</span><span>Region</span><span>Size</span><span>Contracts won</span><span className="sp-val">Total value</span><span className="sp-fw">Frameworks</span><span className="sp-track">Watch</span></div>
      {m.rows.map((r, i) => (
        <div key={i} className={"supplier-item-card sp-row " + (r.active ? "active" : "")} role="row" data-supplier-id={s(r.id)}>
          <div className="sp-name"><b title={s(r.name)}>{s(r.display)}</b><small>{s(r.reg)}</small></div>
          <div className="sp-region">{s(r.region)}</div>
          <div className="sp-size">
            {r.size === "sme" ? <span className="sp-badge sp-badge--sme" title="Small or medium enterprise">SME</span>
              : r.size === "large" ? <span className="sp-badge" title="Large corporation">Large corp</span> : <span className="sp-faint">–</span>}
            {r.vcse ? <span className="sp-badge sp-badge--vcse" title="Voluntary, community or social enterprise">VCSE</span> : null}
          </div>
          <div className="sp-won" title="Wins of direct contracts. A notice shared by several suppliers is counted once."><b>{r.won}</b><i className="sp-bar"><i style={{ width: `${r.pct}%` }} /></i></div>
          <div className="sp-val" title="Published value of direct contracts; framework ceilings are shown separately.">{s(r.value)}</div>
          <div className="sp-fw" title="Frameworks the supplier is appointed to">{s(r.fw)}</div>
          <div className="sp-track"><WatchButton w={r.watch} /></div>
        </div>
      ))}
    </>
  );
}

// ── Buyer intelligence: the opportunity feed ──

type Factor = { label: string; weight: number; band: string; score: number; note: string };
type Engagement = { percent: number; level: string; note: string };
type Fit = { match_score: number; fit_factors: Factor[]; engagement: Engagement | null; why_seeing_this: string };
type Tag = { text: string; bg: string; color: string; title: string };
type Card = { name: string; display: string; type: string; watch: Watch | null; tags: Tag[]; dist: { approx: boolean; miles: number } | null;
  matchColor: string; fit: Fit; spend: string; contracts: number | string; repeat: string; renewal: string; vendors: string[] };
type Feed = { empty: true; search: string; suggest: string; cards?: undefined } | { empty?: undefined; cards: Card[] };

/** The match score as a hover/focus card: buyerFitPopoverHtml() */
export function FitPopover({ c, color }: { c: Fit; color: string }) {
  const eng = c.engagement;
  return (
    <span className="fit-pop" tabIndex={0} role="button" aria-label={`${s(c.match_score)}% match. Show why`}>
      <span className="fit-pop__badge" style={{ background: color }}>{`${s(c.match_score)}% match`}</span>
      <span className="fit-pop__card" role="tooltip"><b className="fit-pop__title">{`Why ${s(c.match_score)}% match`}</b>
        {(c.fit_factors || []).map((f, i) => (
          <div key={i} className="fit-pop__row">
            <div className="fit-pop__line"><span>{`${s(f.label)} `}<em>{`${s(f.weight)}%`}</em></span><b className={`fit-pop__band fit-pop__band--${s(f.band)}`}>{s(f.score)}</b></div>
            <div className="fit-pop__bar"><i className={`fit-pop__fill fit-pop__fill--${s(f.band)}`} style={{ width: `${Math.max(3, Math.min(100, f.score))}%` }} /></div>
            <div className="fit-pop__note">{s(f.note)}</div>
          </div>
        ))}
        {eng ? <div className="fit-pop__eng"><b>{`Estimated chance of engagement: ${s(eng.percent)}% (${s(eng.level)})`}</b><div className="fit-pop__note">{s(eng.note)}</div></div> : null}
      </span>
    </span>
  );
}

/** The strongest reasons under the card, with the engagement chip: buyerFitSummaryHtml() */
export function FitSummary({ c }: { c: Fit }) {
  const strong = (c.fit_factors || []).filter((f) => f.band === "strong");
  const eng = c.engagement;
  return (
    <div className="fit-why">
      <div className="fit-why__head"><span>Why it fits</span>
        {eng ? <>
          <span className={`fit-eng fit-eng--${s(eng.level)}`} title={s(eng.note)}>{`${s(eng.percent)}% engagement likelihood (est.)`}</span>
          <span className="fit-eng__why" style={css("display:block;font-size:11px;color:var(--muted,#64748b);margin-top:2px")}>An estimate from sector fit, openness to new suppliers, renewal timing and distance. It does not predict who wins.</span>
        </> : null}
      </div>
      <ul className="fit-why__list">
        {strong.length
          ? strong.map((f, i) => <li key={i}><b>{`${s(f.label)}:`}</b>{` ${s(f.note)}`}</li>)
          : <li>{s(c.why_seeing_this || "Matched on your profile and location.")}</li>}
      </ul>
    </div>
  );
}

const STAT = css("font-weight:800; color:var(--text); font-size:12px; margin-top:2px;");
const STAT_LABEL = css("color:var(--muted); font-weight:600;");

export function BuyerFeed(m: Feed) {
  if (!m.cards) {
    return (
      <div style={css("padding:32px 20px; text-align:center; background:var(--surface-2,#f8fafc); border-radius:8px; border:1px solid var(--border,#e2e8f0);")}>
        <i className="ti ti-search-off" style={css("font-size:32px; color:var(--muted,#94a3b8); margin-bottom:8px; display:inline-block;")} />
        <div style={css("font-weight:700; color:var(--text,#0f172a); margin-bottom:6px; font-size:14px;")}>No matching buyers</div>
        <div style={css("font-size:12px; color:var(--muted,#64748b); max-width:460px; margin:0 auto; line-height:1.5;")}>
          {m.search
            ? <>{"No buyers found matching '"}<strong>{m.search}</strong>{"' — try a different buyer name, CPV code, or clear your search."}</>
            : "No matching buyers found. Try widening the filters above or choose All Recommendations."}
        </div>
        {m.suggest ? <div style={css("margin-top:10px;font-size:12px;")}>{"Did you mean "}<a href="#" data-buyer-suggest={m.suggest}>{m.suggest}</a>?</div> : null}
      </div>
    );
  }
  return (
    <>
      {m.cards.map((c, i) => (
        <div key={i} className="feed-card" style={css("background:var(--surface,#fff); border:1px solid var(--border,#e2e8f0); border-radius:8px; padding:14px; transition:all 0.15s ease; box-shadow:0 1px 2px rgba(0,0,0,0.03);")}>
          <div style={css("display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;")}>
            <div>
              <div style={css("display:flex; align-items:center; gap:8px; margin-bottom:4px;")}>
                <h4 style={css("margin:0; font-size:14px; font-weight:700; color:var(--text,#0f172a); cursor:pointer;")} data-buyer-open={s(c.name)} title="Click to view comprehensive buyer spending profile and supplier analytics">{s(c.display)}</h4>
                <WatchButton w={c.watch} />
                <span style={css("background:var(--surface-2,#f1f5f9); color:var(--muted,#64748b); font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px;")} title="Public sector classification">{s(c.type)}</span>
              </div>
              <div style={css("display:flex; align-items:center; gap:6px; flex-wrap:wrap;")}>
                {c.tags.map((t, j) => (
                  <span key={j} title={s(t.title)} style={css(`background:${t.bg}; color:${t.color}; font-size:10px; font-weight:700; padding:2px 7px; border-radius:10px; cursor:help;`)}>{s(t.text)}</span>
                ))}
                {c.dist ? (
                  <span style={css("background:rgba(37,99,235,0.08); color:var(--tone-blue,#1e40af); font-size:10px; font-weight:700; padding:2px 7px; border-radius:10px; display:inline-flex; align-items:center; gap:2px; cursor:help;")}
                    title={c.dist.approx ? "Estimated travel distance from your location to this authority" : "Calculated from the authority recorded address"}>
                    <i className="ti ti-map-pin" style={css("font-size:10px;")} />{`${c.dist.approx ? "~" : ""}${c.dist.miles} mi away${c.dist.approx ? " (approx.)" : ""}`}
                  </span>
                ) : null}
              </div>
            </div>
            <div style={css("text-align:right;")}>
              <FitPopover c={c.fit} color={c.matchColor} />
            </div>
          </div>

          <div style={css("display:grid; grid-template-columns:repeat(4,1fr); gap:8px; background:var(--surface-2,#f8fafc); border:1px solid var(--border,#e2e8f0); border-radius:6px; padding:8px; margin-bottom:10px; font-size:11px;")}>
            <div title="Published value of direct (non-framework) contracts. A notice shared by several suppliers is counted once. Framework and call-off ceilings are not included." style={css("cursor:help;")}>
              <span style={STAT_LABEL}>Direct contract value</span>
              <div style={STAT}>{s(c.spend)}</div>
            </div>
            <div title="Total number of published public contract awards tracked for this buyer" style={css("cursor:help;")}>
              <span style={STAT_LABEL}>Tracked Awards</span>
              <div style={STAT}>{s(c.contracts)}</div>
            </div>
            <div title="Proportion of contracts re-awarded to previous incumbent vendors. A lower percentage (<35%) indicates strong openness to new/challenger vendors." style={css("cursor:help;")}>
              <span style={STAT_LABEL}>Repeat Supplier Rate</span>
              <div style={css("font-weight:800; color:var(--text); font-size:12px; margin-top:2px;")}>{s(c.repeat)}</div>
            </div>
            <div title="Expected contract expiration date for this buyer's upcoming recompete opportunity" style={css("cursor:help;")}>
              <span style={STAT_LABEL}>Next Renewal</span>
              <div style={css("font-weight:800; color:var(--tone-amber,#92400e); font-size:12px; margin-top:2px;")}>{s(c.renewal)}</div>
            </div>
          </div>

          <FitSummary c={c.fit} />

          <div style={css("display:flex; justify-content:space-between; align-items:center;")}>
            <span style={css("font-size:10px; color:var(--muted);")}>{"Top Vendors: "}<strong>{c.vendors.length > 0 ? c.vendors.join(", ") : "Not available"}</strong></span>
            <button type="button" className="btn btn--secondary" style={css("font-size:10px; padding:3px 8px;")} data-buyer-open={s(c.name)}>{" View Full Profile → "}</button>
          </div>
        </div>
      ))}
    </>
  );
}

// ── Buyer intelligence: the renewals table (rows of #radarTableBody) ──

type RadarRow = { id: string; name: string; type: string; dist: { approx: boolean; miles: number } | null; title: string; cpv: string;
  supplier: string; value: string | null; end: string; days: string; daysColor: string };
type Radar = { empty: true; search: string; rows?: undefined } | { empty?: undefined; rows: RadarRow[] };

const TD = "padding:8px 10px;";
const SMALL_BTN = css("font-size:10px; padding:3px 7px;");

export function BuyerRadar(m: Radar) {
  if (!m.rows) {
    return (
      <tr><td colSpan={6} style={css("padding:28px 16px; text-align:center; color:var(--muted,#64748b); font-size:13px;")}>
        {m.search
          ? <>{"No contract renewals found matching '"}<strong>{m.search}</strong>{"' — try a different search term or clear filters."}</>
          : "No upcoming contract renewals matching current filter parameters."}
      </td></tr>
    );
  }
  return (
    <>
      {m.rows.map((r, i) => (
        <tr key={i} className="radar-row" style={css("border-bottom:1px solid var(--border,#e2e8f0); transition:background 0.15s ease;")}>
          <td style={css(TD + " font-weight:700; color:var(--text); cursor:pointer;")} data-buyer-open={s(r.name)}>
            <div>{s(r.name)}</div>
            <span style={css("font-size:10px; color:var(--muted); font-weight:600;")}>{s(r.type)}</span>
            {r.dist ? (
              <span style={css("font-size:10px; color:var(--primary,#2563eb); font-weight:600; margin-left:4px;")}
                title={r.dist.approx ? "Estimated from the buyer name, not a geocoded address" : "Based on the buyer recorded location"}>
                {`• ${r.dist.approx ? "~" : ""}${r.dist.miles} mi${r.dist.approx ? " approx." : ""}`}
              </span>
            ) : null}
          </td>
          <td style={css(TD + " color:var(--text); max-width:240px;")}>
            <div style={css("font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;")} title={s(r.title)}>{s(r.title)}</div>
            <span style={css("font-size:10px; color:var(--muted);")}>{s(r.cpv)}</span>
          </td>
          <td style={css(TD + " font-weight:600; color:var(--muted);")}>{s(r.supplier)}</td>
          <td style={css(TD + " font-weight:700; color:var(--primary);")}>
            {r.value === null
              ? <span style={css("color:var(--muted);font-weight:600")} title="The notice states no value of its own for this contract">not published</span>
              : s(r.value)}
          </td>
          <td style={css(`${TD} font-weight:700; color:${r.daysColor};`)}>
            <div>{s(r.end)}</div>
            <span style={css("font-size:10px; font-weight:600;")}>{`(${s(r.days)})`}</span>
          </td>
          <td style={css(TD + " text-align:center;")}>
            <button type="button" className="btn btn--secondary" style={SMALL_BTN} data-buyer-open={s(r.name)}>{" Profile "}</button>
            <button type="button" className="btn btn--secondary" style={css("font-size:10px; padding:3px 7px; margin-top:3px;")} data-radar-track={s(r.id)}
              title="Add this renewal to your Pipeline as a watched opportunity">{" Add to Pipeline "}</button>
          </td>
        </tr>
      ))}
    </>
  );
}
