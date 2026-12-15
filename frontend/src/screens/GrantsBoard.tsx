// Pipeline › Grants: the grants saved on the Funding page, as a board by stage (Phase 3 step 11). Draws exactly the
// markup of boardViewHtml() in web/grants-board.js from the same model (boardModel()); the old code's page-wide
// listeners handle the stage, reminder, notes, remove, View and Find grants.
import { KeptSelect, KeptText, KeptTick } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Closes = { kind: "off" | "rolling" | "date"; soon?: boolean; text?: string } | null;
type Card = { label: string; name: string; funder: string; award: string; closes: Closes; notes: string; remind: boolean;
  remindOff: boolean; stage: string; options: { value: string; label: string }[] };
type Col = { value: string; label: string; cls: string; cards: Card[] };
export type GrantsBoardModel = { kind: "loading" | "failed" | "empty" | "board";
  stats?: { tracked: number; soon: number; applying: number; awarded: number }; cols?: Col[] };

function ClosesChip({ c }: { c: Closes }) {
  if (!c) return null;
  if (c.kind === "off") return <span className="gb-chip gb-chip--off">No longer listed</span>;
  if (c.kind === "rolling") return <span className="gb-chip">Rolling, no fixed deadline</span>;
  return <span className={"gb-chip" + (c.soon ? " gb-chip--soon" : "")}>{c.text}</span>;
}

function GrantCard({ c }: { c: Card }) {
  return (
    <div className="dash-card gb-card" data-label={c.label}>
      <div className="dash-card__top" style={{ display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
        <ClosesChip c={c.closes} />
        <button className="dash-card__remove dash-card__remove--top" data-gb-remove={c.label} aria-label={`Stop tracking ${c.name}`} title="Stop tracking this grant">×</button>
      </div>
      <div className="dash-card__title">{c.name}</div>
      {c.funder ? <div className="dash-card__auth">{c.funder}</div> : null}
      {c.award ? <div className="dash-card__auth">{c.award}</div> : null}
      <KeptText value={c.notes} className="gb-notes" data-gb-notes={c.label} rows={2} maxLength={2000}
        placeholder="Notes: who you spoke to, what is left to do" aria-label={`Notes for ${c.name}`} />
      <label className="gb-remind"><KeptTick checked={c.remind} data-gb-remind={c.label} disabled={c.remindOff} /> Email me before it closes</label>
      <div className="dash-card__actions">
        <KeptSelect value={c.stage} className="dash-card__stage-select" data-gb-stage={c.label} aria-label="Stage">
          {c.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </KeptSelect>
        <button className="btn btn--xs" data-gb-open={c.label} title="Open this grant on the Funding page">View</button>
      </div>
    </div>
  );
}

function Stat({ n, label, cls }: { n: number; label: string; cls?: string }) {
  return <div className={"dash-stat" + (cls || "")}><span className="dash-stat__num">{n}</span><span className="dash-stat__label">{label}</span></div>;
}

export function GrantsBoard({ m }: { m: GrantsBoardModel }) {
  if (m.kind === "loading") return <div className="dash-col__empty">Loading your grants…</div>;
  if (m.kind === "failed") return <div className="dash-col__empty">Could not load your grants. Close and reopen Pipeline to try again.</div>;
  if (m.kind === "empty") {
    return (
      <div className="dash-section">
        <div className="dash-col__empty">No grants yet. On the Funding page, press <strong>Save</strong> on a grant to track it here with a stage, notes and a deadline reminder.</div>
        <p><button type="button" className="btn" data-gb-funding="1">Find grants</button></p>
      </div>
    );
  }
  const s = m.stats!;
  return (
    <>
      <div className="dash-stats">
        <Stat n={s.tracked} label="Grants tracked" /><Stat n={s.soon} label="Closing ≤14 days" cls=" dash-stat--urgent" />
        <Stat n={s.applying} label="Applying" /><Stat n={s.awarded} label="Awarded" />
      </div>
      <div className="dash-section"><div className="dash-section__title">Grants board</div></div>
      <div className="dash-kanban">{m.cols!.map((c) => (
        <div key={c.value} className="dash-col" data-stage={c.value}>
          <div className={"dash-col__head " + c.cls}><span>{c.label}</span><span className="dash-col__count">{c.cards.length}</span></div>
          {/* cards keyed by grant: a box being typed in keeps its text while the board is drawn again */}
          <div className="dash-col__body">{c.cards.length ? c.cards.map((g) => <GrantCard key={g.label} c={g} />) : <div className="dash-col__empty">No grants</div>}</div>
        </div>
      ))}</div>
    </>
  );
}
