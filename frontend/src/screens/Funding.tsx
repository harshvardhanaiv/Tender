// Funding: the grant cards (#fundingList), the pager, the filter chips, the "nothing matched" box and the grant drawer
// (#fundingDrawer). Each draws exactly the markup of the matching view in web/funding.js (listHtml, pagerViewHtml,
// chipsHtml, emptyHtml, detailViewHtml) from the same plain model. Clicks are handled by funding.js: listeners on each
// box read data-save, data-details, data-page, data-chip, data-empty-chip, data-empty-clear and data-drawer-*.

const s = (v: unknown) => (v == null ? "" : String(v));

type Pill = { cls: string; label: string } | null;
type Closing = { text: string; soon: boolean };
type Line = { head: string; text: string } | null;

function FitPill({ pill }: { pill: Pill }) {
  return pill ? <span className={"funding-fit funding-fit--" + s(pill.cls)}>{s(pill.label)}</span> : null;
}

function ClosingTag({ c }: { c: Closing }) {
  return <span className={"funding-tag" + (c.soon ? " funding-tag--soon" : "")}>{s(c.text)}</span>;
}

function FitLine({ line }: { line: Line }) {
  return line ? <p className="funding-card__line"><strong>{s(line.head) + ":"}</strong>{" " + s(line.text)}</p> : null;
}

function SaveButton({ attr, label, saved }: { attr: "data-save" | "data-drawer-save"; label: string; saved: boolean }) {
  return (
    <button type="button" className={"funding-btn" + (saved ? " is-saved" : "")} {...{ [attr]: s(label) }} aria-pressed={saved ? "true" : "false"}>
      {saved ? "Saved" : "Save"}
    </button>
  );
}

type Card = { label: string; fit: string; name: string; award: string; funder: string; pill: Pill; closing: Closing; where: string;
  line: Line; saved: boolean };

/** listHtml(): cards keyed by grant, so saving one redraws only its button and the button keeps focus */
export function FundingList({ cards }: { cards: Card[] }) {
  return (
    <>
      {cards.map((c, i) => (
        <article key={c.label || "#" + i} className="funding-card" data-fit={s(c.fit)}>
          <div className="funding-card__top">
            <h3 className="funding-card__name">{s(c.name)}</h3>
            <span className="funding-card__award">{s(c.award)}</span>
          </div>
          <div className="funding-card__funder">{s(c.funder)}</div>
          <div className="funding-card__tags">
            <FitPill pill={c.pill} />
            <ClosingTag c={c.closing} />
            {c.where ? <span className="funding-tag">{s(c.where)}</span> : null}
          </div>
          <FitLine line={c.line} />
          <div className="funding-card__actions">
            <button type="button" className="funding-btn funding-btn--primary" data-details={s(c.label)} title="Eligibility, summary, application help and AI tools for this grant">View details</button>
            <SaveButton attr="data-save" label={c.label} saved={c.saved} />
          </div>
        </article>
      ))}
    </>
  );
}

/** pagerViewHtml(): nothing when there is one page */
export function FundingPager({ page, pages }: { page: number; pages: number }) {
  if (!pages) return null;
  return (
    <>
      <button type="button" className="funding-btn" data-page={String(page - 1)} disabled={page <= 1}>Previous</button>
      <span className="funding-pager__at">{"Page " + page + " of " + pages}</span>
      <button type="button" className="funding-btn" data-page={String(page + 1)} disabled={page >= pages}>Next</button>
    </>
  );
}

/** chipsHtml(): the filters that are set, each with a button that removes it */
export function FundingChips({ chips }: { chips: string[] }) {
  return (
    <>
      {chips.map((c, i) => (
        <span key={i + ":" + c} className="funding-chip">
          {s(c) + " "}
          <button type="button" data-chip={String(i)} aria-label={"Remove filter " + s(c)}>×</button>
        </span>
      ))}
    </>
  );
}

/** emptyHtml(): nothing matched; offers to drop each filter, or all of them */
export function FundingEmpty({ text, chips }: { text: string; chips: string[] }) {
  if (!text) return null;
  return (
    <>
      <p className="funding-empty__t">{s(text)}</p>
      {chips.length ? (
        <>
          <p className="funding-empty__s">Try removing a filter:</p>
          <div className="funding-empty__b">
            {chips.map((c, i) => <button key={i + ":" + c} type="button" className="funding-btn" data-empty-chip={String(i)}>{"Remove " + s(c)}</button>)}
          </div>
        </>
      ) : null}
      <button type="button" className="funding-btn funding-btn--primary" data-empty-clear="1">Clear all filters</button>
    </>
  );
}

type Detail = {
  name: string; funder: string; pill: Pill; closing: Closing; fitRows: { head: string; text: string; cls: string }[]; line: Line;
  facts: [string, string][]; summary: string[]; eligibility: string[]; apply: string; page: string; label: string; saved: boolean;
};

/** detailViewHtml(): one grant in the drawer */
export function FundingDetail(m: Detail) {
  return (
    <>
      <div className="funding-drawer__head">
        <div>
          <h2 id="fundingDrawerTitle" tabIndex={-1}>{s(m.name)}</h2>
          <div className="funding-card__funder">{s(m.funder)}</div>
        </div>
        <button type="button" className="profile-header__close" data-drawer-close="" aria-label="Close details">×</button>
      </div>
      <div className="funding-drawer__body">
        <div className="funding-card__tags">
          <FitPill pill={m.pill} />
          <ClosingTag c={m.closing} />
        </div>
        {m.fitRows.length ? (
          <ul className="funding-fitlist" aria-label="Why this fit">
            {m.fitRows.map((r, i) => <li key={i} className={"funding-fitlist__" + s(r.cls)}><strong>{s(r.head) + ":"}</strong>{" " + s(r.text)}</li>)}
          </ul>
        ) : <FitLine line={m.line} />}
        <dl className="funding-facts">
          {m.facts.map(([k, v], i) => <div key={i}><dt>{s(k)}</dt><dd>{s(v)}</dd></div>)}
        </dl>
        {m.summary.length ? <><h3>About this grant</h3>{m.summary.map((t, i) => <p key={i}>{s(t)}</p>)}</> : null}
        {m.eligibility.length
          ? <><h3>Who can apply</h3>{m.eligibility.map((t, i) => <p key={i}>{s(t)}</p>)}</>
          : <p className="funding-card__line">The service does not list eligibility details for this grant. Check the full page.</p>}
      </div>
      <div className="funding-drawer__foot">
        {m.apply ? <a className="funding-btn funding-btn--primary" href={s(m.apply)} target="_blank" rel="noopener noreferrer">Apply on GOV.UK ↗</a> : null}
        {m.page ? <a className="funding-btn" href={s(m.page)} target="_blank" rel="noopener noreferrer">Full page ↗</a> : null}
        {m.label ? <button type="button" className="funding-btn" data-drawer-ai={s(m.label)}>AI tools</button> : null}
        {m.label ? <SaveButton attr="data-drawer-save" label={m.label} saved={m.saved} /> : null}
      </div>
    </>
  );
}
