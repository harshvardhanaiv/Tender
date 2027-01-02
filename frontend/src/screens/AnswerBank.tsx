// Answer Bank window: the category tabs and the list (answer cards, the "needs attention" strip, the empty state and the
// usual-documents checklist). Draws exactly the markup of abCatTabsHtml() / abListHtml() in js/app/39-answer-bank.js,
// which still loads the answers, works out what to show and wires the buttons after each draw.
/* eslint-disable @typescript-eslint/no-explicit-any */
const str = (v: unknown) => (v == null ? "" : String(v));
const catLabel = (c: unknown) => (c ? String(c).trim() : "");

type Tabs = { filter: string; total: number; cats: { cat: string; count: number }[] };

export function AnswerBankTabs({ filter, total, cats }: Tabs) {
  return (
    <>
      <button type="button" className={"ab-tab" + (filter === "" ? " ab-tab--active" : " ab-tab--has-answers")} data-cat="">
        <span className="ab-tab__name">All</span>
        <span className="ab-tab__badge">{total}</span>
      </button>
      {cats.map(({ cat, count }, i) => (
        <button key={i} type="button" data-cat={cat}
          className={"ab-tab" + (filter === cat ? " ab-tab--active" : count > 0 ? " ab-tab--has-answers" : " ab-tab--empty")}>
          <span className="ab-tab__name">{catLabel(cat)}</span>
          <span className="ab-tab__badge">{count > 0 ? count : "＋"}</span>
        </button>
      ))}
    </>
  );
}

type Row = { id: string; status: string; label: string; essential: boolean; sector: string; why: string; action: string; match: string };
type Checklist = { sum: { covered: number; total: number; attention: number; essentialMissing: number }; rows: Row[] } | null;
type Card = { id: number | string; category: string; profileName: string | null; fileName: string; question: string; answer: string;
  flags: { code: string; label: string; detail: string }[] };
type List =
  | { mode: "checklist"; checklist: Checklist }
  | { mode: "empty"; isEmpty: boolean; filter: string; search?: string }
  | { mode: "cards"; flagged: number; attentionOnly: boolean; cards: Card[] };

const STATE: Record<string, string> = { covered: "In your bank", attention: "Needs attention", missing: "Missing" };
const FILE_NOTE = "Only the text of this file was read, to write this answer. The file is not kept and is not attached to bids: upload certificates and policies in Documents.";

function ChecklistView({ c }: { c: Checklist }) {
  if (!c) return null;
  const { sum } = c;
  const pct = Math.round((sum.covered / Math.max(1, sum.total)) * 100);
  return (
    <div className="ab-checklist">
      <div className="ab-checklist__head"><b>{`${sum.covered} of ${sum.total}`}</b>
        {` usual tender documents are in your bank${sum.attention ? `, ${sum.attention} need attention` : ""}${sum.essentialMissing ? `. ${sum.essentialMissing} that most tenders ask for are missing` : ""}. `}
        <div className="ab-checklist__bar"><i style={{ width: `${pct}%` }} /></div></div>
      {c.rows.map((e, i) => (
        <div key={i} className={`ab-check ab-check--${e.status}`}>
          <span className="ab-check__dot" aria-hidden="true">{e.status === "covered" ? "✓" : e.status === "attention" ? "!" : "○"}</span>
          <div className="ab-check__main">
            <div className="ab-check__label">{`${str(e.label)} `}{e.essential ? <em className="ab-check__tag">asked in most tenders</em> : null}{e.sector ? <em className="ab-check__tag">{e.sector}</em> : null}</div>
            <div className="ab-check__why">{str(e.why)}</div>
          </div>
          <span className="ab-check__state">{STATE[e.status] || ""}</span>
          {e.action === "add" ? <button type="button" className="ab-attention__btn" data-ab-add={e.id}>＋ Add</button>
            : e.action === "docs" ? <button type="button" className="ab-attention__btn" data-ab-docs="1">In Documents</button>
              : <button type="button" className="ab-attention__btn" data-ab-edit={e.match}>Open</button>}
        </div>
      ))}
      <p className="ab-checklist__note">Suggestions come from rules, not AI, and use only your own bank, profile and tracked tenders.</p>
    </div>
  );
}

const EDIT = "M11.333 2a1.886 1.886 0 0 1 2.667 2.667L4.833 13.833 1 15l1.167-3.833z";

function AnswerCard({ item }: { item: Card }) {
  const id = str(item.id);
  const svg = { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <div className="ab-card" data-id={id}>
      <div className="ab-card__header-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
        <div className="ab-card__tags" style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
          <span className="ab-card__cat-pill">{catLabel(item.category)}</span>
          {item.profileName != null ? <span className="ab-card__profile-pill">{item.profileName}</span> : <span className="ab-card__shared-pill">Shared</span>}
          {item.flags.map((f, i) => <span key={i} className={`ab-card__flag ab-card__flag--${str(f.code)}`} title={str(f.detail)}>{`⚠ ${str(f.label)}`}</span>)}
          {item.fileName ? <span className="ab-card__file-pill" title={FILE_NOTE}>{`📄 Text from: ${item.fileName} · file not attached to bids`}</span> : null}
        </div>
        <div className="ab-card__actions" style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <button className="ab-card__action-btn ab-card__btn--edit" title="Edit" data-id={id}><svg {...svg}><path d={EDIT} /></svg></button>
          <button className="ab-card__action-btn ab-card__btn--del" title="Delete" data-id={id}>
            <svg {...svg}><polyline points="2 4 14 4" /><path d="M12 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4" /><path d="M6 4V2h4v2" /></svg>
          </button>
        </div>
      </div>
      <div className="ab-card__title">{str(item.question)}</div>
      <div className="ab-card__answer-text" id={`abAns_${id}`}>{str(item.answer)}</div>
      <button className="ab-card__expand-link" data-ansid={id}>Show more</button>
    </div>
  );
}

export function AnswerBankList(v: List) {
  if (v.mode === "checklist") return <ChecklistView c={v.checklist} />;
  if (v.mode === "empty") {
    const where = v.filter ? ` in "${str(v.filter)}"` : "";
    const none = v.search ? `No answers match "${str(v.search)}"${where}` : where ? `No answers${where}` : "No answers to show";
    return (
      <div className="ab-empty">
        <div className="ab-empty__icon">🗂</div>
        <div className="ab-empty__title">{v.isEmpty ? "Your Answer Bank is empty" : none}</div>
        <div className="ab-empty__sub">{v.isEmpty
          ? "Add pre-written answers to common tender questions. The AI will use them verbatim when drafting bid responses."
          : v.search ? "Try other words, or add an answer." : "Try a different category or add an answer."}</div>
        {v.isEmpty ? <button type="button" className="ab-btn ab-btn--primary" id="abEmptyNewBtn"
          style={{ background: "var(--pg-gold)", color: "var(--pg-gold-ink)", border: "none", borderRadius: "6px", padding: "6px 12px", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>＋ Add your first answer</button> : null}
      </div>
    );
  }
  return (
    <>
      {v.flagged ? (
        <div className="ab-attention"><span>{`⚠ ${v.flagged} ${v.flagged === 1 ? "answer needs" : "answers need"} attention (expired, unfinished, very short or out of date).`}</span>{" "}
          <button type="button" className="ab-attention__btn" id="abAttentionToggle">{v.attentionOnly ? "Show all" : "Show only these"}</button></div>
      ) : null}
      {v.cards.map((item, i) => <AnswerCard key={i} item={item} />)}
    </>
  );
}

// The add/edit form: the documents attached under the upload zone. Draws exactly the markup of abFileBadgesHtml();
// abRenderFileBadges() wires each ✕ by its place in the list.
const BADGE = { display: "flex", alignItems: "center", justifyContent: "space-between", background: "#eff6ff",
  border: "1px solid #bfdbfe", padding: "6px 10px", borderRadius: "8px" } as const;
const BADGE_L = { display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: 600, color: "#1d4ed8",
  minWidth: 0, overflow: "hidden" } as const;
const BADGE_N = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;
const BADGE_X = { background: "none", border: "none", color: "#ef4444", cursor: "pointer", fontSize: "14px",
  fontWeight: "bold", padding: "0 4px", marginLeft: "8px" } as const;

export function AnswerBankFileBadges({ files }: { files: { name: string }[] }) {
  return (
    <>
      {(files || []).map((f, i) => (
        <div key={i} className="ab-file-badge-item" style={BADGE}>
          <div style={BADGE_L}>
            <span style={{ fontSize: "14px" }}>📄</span>
            <span style={BADGE_N} title={str(f.name)}>{str(f.name)}</span>
          </div>
          <button type="button" className="ab-file-badge-item__remove" style={BADGE_X} title="Remove file attachment">✕</button>
        </div>
      ))}
    </>
  );
}
