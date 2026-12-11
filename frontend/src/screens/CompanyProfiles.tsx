// Saved company profiles (Company Profiles window, list view). Draws exactly the markup of cpProfilesListHtml() in
// js/app/35-company-profile-modal.js, which still loads the profiles and wires the card buttons after each draw.
/* eslint-disable @typescript-eslint/no-explicit-any */
const str = (v: unknown) => (v == null ? "" : String(v));
const GRADIENTS = [
  "linear-gradient(135deg,#534AB7 0%,#7c72d8 100%)",
  "linear-gradient(135deg,#0ea5e9 0%,#38bdf8 100%)",
  "linear-gradient(135deg,#16a34a 0%,#4ade80 100%)",
  "linear-gradient(135deg,#d97706 0%,#fbbf24 100%)",
  "linear-gradient(135deg,#dc2626 0%,#f87171 100%)",
  "linear-gradient(135deg,#7c3aed 0%,#a78bfa 100%)",
  "linear-gradient(135deg,#0891b2 0%,#22d3ee 100%)",
];
export function initials(name: string | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
export function gradient(name: string | undefined): string {
  if (!name) return GRADIENTS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
}
const nameKey = (name: unknown) => String(name || "").toLowerCase().replace(/\blimited\b/g, "ltd").replace(/[^a-z0-9]+/g, " ").trim();

const STAR = "12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2";
type Profile = { id: number | string; name?: string; is_default?: boolean; org_name?: string; organization_name?: string; business_type?: string;
  company_type?: string; profile_text?: string; document_count?: number; answer_count?: number };

function Card({ p, profiles }: { p: Profile; profiles: Profile[] }) {
  const isDefault = Boolean(p.is_default);
  const tags = [p.org_name || p.organization_name || "", p.business_type || p.company_type || ""].filter(Boolean);
  const id = str(p.id);
  const sameName = profiles.some((o) => o !== p && nameKey(o.name) && nameKey(o.name) === nameKey(p.name));
  return (
    <div className={"cp-profile-card" + (isDefault ? " cp-profile-card--default" : "")}>
      <div className="cp-profile-card__avatar" style={{ background: gradient(p.name) }}>{initials(p.name)}</div>
      <div className="cp-profile-card__info">
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "3px" }}>
          <span className="cp-profile-card__name" style={{ margin: 0 }}>{str(p.name)}</span>
          {isDefault ? <span className="cp-default-badge" title="This is your default company profile"><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points={STAR} /></svg> Default</span> : null}
        </div>
        <div className="cp-profile-card__meta">
          {tags.length ? tags.map((t, i) => <span key={i} className="cp-profile-card__tag">{t}</span>)
            : <span className="cp-profile-card__preview">{(p.profile_text || "").slice(0, 80)}</span>}
        </div>
      </div>
      {Number.isFinite(p.document_count) ? <>
        <div className="cp-profile-card__stats">
          <button type="button" data-cp-docs={id} title={`Open the documents of ${str(p.name)}`}><b>{p.document_count}</b><span>Documents ›</span></button>
          <button type="button" data-cp-answers={id} title={`Open the Answer Bank of ${str(p.name)}`}><b>{p.answer_count || 0}</b><span>Answers ›</span></button>
        </div>
        {p.document_count === 0 ? <div className="cp-profile-card__warn">No documents yet. Bids will lack certificates.</div> : null}
      </> : null}
      {sameName ? <div className="cp-profile-card__warn">Another profile has the same name. Rename or delete one: the company lists show it once.</div> : null}
      <div className="cp-profile-card__actions">
        {isDefault ? (
          <span className="cp-default-active-pill" title="Default company profile (auto-applied everywhere)">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points={STAR} /></svg>{" Default "}
          </span>
        ) : (
          <button type="button" className="cp-profile-card__btn cp-profile-card__btn--set-default" title={`Set ${str(p.name)} as default profile`} data-id={id}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points={STAR} /></svg>{" "}
            <span>Set as default</span>{" "}
          </button>
        )}
        <button className="cp-profile-card__btn cp-profile-card__btn--edit" title="Edit profile" data-id={id}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M11.333 2a1.886 1.886 0 0 1 2.667 2.667L4.833 13.833 1 15l1.167-3.833z" /></svg>
        </button>
        <button className="cp-profile-card__btn cp-profile-card__btn--delete" title="Delete profile" data-id={id}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="2 4 14 4" /><path d="M12 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4" /><path d="M6 4V2h4v2" /></svg>
        </button>
      </div>
    </div>
  );
}

export function CompanyProfiles({ profiles }: { profiles: Profile[] }) {
  if (!profiles.length) {
    return (
      <div className="cp-empty-state">
        <div className="cp-empty-state__icon">🏢</div>
        <div className="cp-empty-state__title">No company profiles yet</div>
        <div className="cp-empty-state__sub">Create your first profile so the AI can tailor summaries, analysis, and bid responses to your business.</div>
        <button type="button" className="cp-btn cp-btn--primary" id="cpEmptyNewBtn">＋ Create your first profile</button>
      </div>
    );
  }
  return (
    <>
      <div className="cp-saved-label"><span>{`${profiles.length} saved profile${profiles.length !== 1 ? "s" : ""}`}</span></div>
      {profiles.map((p, i) => <Card key={i} p={p} profiles={profiles} />)}
      <button type="button" className="cp-newtile"><i>+</i><span>New profile</span></button>
    </>
  );
}

// Profile form, step 1: the Companies House / CRO results under the company name. Same markup as cpChResultsHtml();
// the old code wires each result by its position.
type Company = { title?: string; company_number?: string; status_text?: string };
export function CompanyLookupResults({ companies }: { companies: Company[] }) {
  return (
    <>
      {companies.map((c, i) => (
        <div key={i} className="ch-search-item" data-comp={JSON.stringify(c)}>
          <div className="ch-item-header">
            <span className="ch-item-title">{`🏢 ${str(c.title)}`}</span>
            <span className="ch-item-badge">{`#${str(c.company_number)}`}</span>
          </div>
          {c.status_text ? <div className="ch-item-address">{str(c.status_text)}</div> : null}
        </div>
      ))}
    </>
  );
}
