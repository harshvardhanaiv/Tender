// The generated bid response (#bidModalBody, inside its own .bid-result-view box): the tabs and downloads bar, the notices
// above the draft and the four stages (dissection, checklist, the draft with its side panel of placeholders, clarification
// questions). Draws exactly the markup of bidResultViewHtml() in js/app/30-bid-proposal.js from the same model
// (bidResultModel).
// The old code handles every click and change (page-wide listeners: the tabs, the checklist ticks, the placeholder boxes,
// the downloads, Enrich, Save to Answer Bank) and keeps what changed in _bidUi, then draws this again (bidRedraw). Boxes
// it changes in place are drawn empty here and left to it (keepOut): the draft texts (filled from data-original-text with
// the typed placeholders, the past-bid facts marked), the advice cards, the branding switch, the Gantt and Methodology
// Studio panels, and the download and copy buttons, whose words it changes while a file is made.
import { type ReactNode } from "react";
import { css } from "../format";
import { keepOut } from "./foreign";
import { KeptInput, KeptTick } from "./kept";
import { DeadlineBanner } from "./TenderDetails";

/* eslint-disable @typescript-eslint/no-explicit-any */
const TABS: [string, string][] = [
  ["tab-dissection", "🎯 Stage 1: Dissection"], ["tab-checklist", "📋 Stage 2: Checklist"],
  ["tab-response", "📝 Stage 3: Bid Draft"], ["tab-clarifications", "❓ Stage 4: Clarifications"],
];
const HEAD_BTN = "padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer; transition: all 0.2s;";
const SAVE_BTN = "padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;";
const ENRICH_BTN = "padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;";
const DRAFT = "max-height: 200px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;";
const H4 = "margin: 0; font-size: 13px; color: var(--primary);";
const SUB_H4 = "margin-top: 15px; margin-bottom: 6px; font-size: 13px; color: var(--primary);";
const UL = "font-size: 12px; margin-left: 20px; line-height: 1.4; color: #475569; margin-bottom: 15px;";
const TH = (w: string, center?: boolean) => css(`width: ${w};${center ? " text-align: center;" : ""}`);

// A download button: its words carry the cost; the old code changes them while the file is made
function Dl({ b, cls, style, title, type }: { b: any; cls: string; style?: string; title?: string; type?: boolean }) {
  return (
    <button ref={keepOut} id={b.id} className={cls} type={type ? "button" : undefined} title={b.title || title || undefined}
      data-cost-labelled={b.title ? "1" : undefined} style={style ? css(style) : undefined}>{b.label}</button>
  );
}
function Wc({ w }: { w: any }) {
  return w ? <span className={w.cls} title={w.title || undefined}>{w.text}</span> : null;
}
// A draft text: filled by the old code (bidFillSlots); a new text is a new box
function Draft({ b, style, id }: { b: any; style: string; id?: string }) {
  return <div key={b.text} ref={keepOut} className="draft-box text-block-draft" id={id} data-section-key={b.key} data-original-text={b.text} style={css(style)} />;
}
function StageHead({ title, sub, bg, dl, full, color }: { title: string; sub: string; bg: string; dl: any; full: any; color: string }) {
  return (
    <div style={css(`display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: ${bg}; padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);`)}>
      <div>
        <h3 style={css("margin: 0; font-size: 14px; color: #fff; font-weight: 700;")}>{title}</h3>
        <span style={css("font-size: 10px; opacity: 0.9;")}>{sub}</span>
      </div>
      <div style={css("display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;")}>
        <Dl b={dl} cls="btn btn--small" style={"background: rgba(255,255,255,0.2); color: #fff; border: 1px solid rgba(255,255,255,0.5); " + HEAD_BTN} />
        <Dl b={full} cls="btn btn--small" style={`background: #fff; color: ${color}; border: none; ` + HEAD_BTN} />
      </div>
    </div>
  );
}
function Tab({ id, tab, children }: { id: string; tab: string; children: ReactNode }) {
  return <div id={id} className={"bid-tab-content" + (tab === id ? "" : " hidden")}>{children}</div>;
}
// A draft section with its Save to Answer Bank and Enrich buttons (Executive summary, Methodology, Social value…)
function Section({ s, extra, boxStyle, after }: { s: any; extra?: ReactNode; boxStyle?: string; after?: ReactNode }) {
  return (
    <>
      <div style={css("display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;")}>
        <h4 style={css(H4)}>{s.title + " "}<Wc w={s.wc} /></h4>
        <div style={css(extra ? "display:flex; gap:6px; flex-wrap:wrap; align-items: center;" : "display: flex; gap: 6px; align-items: center;")}>
          <button className="btn-save-to-ab btn btn--small" data-section-key={s.key} data-category={s.category} style={css(SAVE_BTN)}>🗂 Save to Answer Bank</button>
          <button className="btn-enrich-section btn btn--small" data-section={s.key} style={css(ENRICH_BTN)}>✨ Enrich</button>
          {extra}
        </div>
      </div>
      <Draft b={s} style={boxStyle || DRAFT} />
      {after}
    </>
  );
}

function TopBar({ m }: { m: any }) {
  const dl = m.dl;
  return (
    <div className="pills-container" style={css("display: flex; justify-content: space-between; align-items: center; gap: 8px; border-bottom: 2px solid var(--border); padding-bottom: 8px; margin-bottom: 15px; position: sticky; top: -20px; z-index: 100; background: var(--card); margin-top: -20px; padding-top: 20px; flex-wrap: wrap;")}>
      <div style={css("display: flex; gap: 8px; flex-wrap: wrap; align-items: center;")}>
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={"pill" + (m.tab === id ? " active" : "") + " bid-tab-btn"} data-tab={id} style={css("padding: 6px 12px; font-weight: 600; border-radius: 6px;")}>{label}</button>
        ))}
        <button ref={keepOut} type="button" id="bidTodoPill" className="pill" style={css("padding: 6px 12px; font-weight: 600; border-radius: 6px;")} title="Jump to the list of things to confirm">{m.todoPill}</button>
      </div>
      {m.pack ? <Dl b={dl.pack} cls="btn btn--small" title="Technical offer with no prices, and the buyer's price schedule as a separate Excel file"
        style="background-color: #fff; color: #1e3a8a; border: 1px solid #1e3a8a; padding: 7px 14px; font-size: 12px; border-radius: 6px; font-weight: 700; cursor: pointer; white-space: nowrap; flex: 0 0 auto;" /> : null}
      <div className="bid-dl-bar">
        <span ref={keepOut} className="bid-brand-chip" id="bidBrandChip" />
        <Dl b={dl.both} cls="btn btn--small bid-dl-main" title="The working draft as a Word file and a PDF, in one zip, for one charge" />
        <details className="bid-dl-more">
          <summary className="btn btn--small" title="Download one file only" aria-label="More download options">▾</summary>
          <div className="bid-dl-menu">
            <Dl b={dl.word} cls="btn btn--small" type />
            <Dl b={dl.pdf} cls="btn btn--small" type title="PDF with a page count for each section" />
          </div>
        </details>
        <Dl b={dl.final} cls="btn btn--small bid-dl-final" title="The file for the buyer: no writer's note, no to-do appendices (word counts stay). Only available once every [NEEDS INPUT] and [CONFIRM] item is filled in." />
      </div>
    </div>
  );
}

function Dissection({ m }: { m: any }) {
  return (
    <Tab id="tab-dissection" tab={m.tab}>
      <div className="analysis-section">
        <StageHead title="🎯 Stage 1: Dissection Summary Report" sub="Includes Scope of Work summary, deliverables, criteria, and ambiguities"
          bg="linear-gradient(135deg, #0f766e, #0d9488)" dl={m.dl.d1} full={m.dl.s1} color="#0f766e" />
        <h3>Tender Dissection Summary</h3>
        <table className="clarification-table" style={css("width:100%; border-collapse:collapse; font-size:12px; margin-bottom:15px;")}>
          <tbody>
            {m.facts.map(([k, v]: [string, string], i: number) => (
              <tr key={k}>
                <td style={css(`padding:8px; border:1px solid #e2e8f0; font-weight:600;${i ? "" : " width:30%;"} background:#f8fafc`)}>{k}</td>
                <td style={css("padding:8px; border:1px solid #e2e8f0")}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {m.scope ? (
          <>
            <h4 style={css(SUB_H4)}>🎯 Scope of Work Overview</h4>
            <p style={css("font-size: 12px; line-height: 1.5; color: #334155; margin-bottom: 10px;")}>{m.scope.summary}</p>
            {m.scope.deliverables.length ? <ul style={css(UL)}>{m.scope.deliverables.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul> : null}
          </>
        ) : null}
        {m.criteria.length ? (
          <>
            <h4 style={css(SUB_H4)}>📈 Evaluation Criteria</h4>
            <ul style={css(UL)}>{m.criteria.map((c: any, i: number) => <li key={i}><strong>{c.name}</strong>{` (${c.weight}) - Type: ${c.type}`}</li>)}</ul>
          </>
        ) : null}
        {m.ambiguities.length ? (
          <div className="avoid-box" style={css("margin-top:15px; background: rgba(239, 68, 68, 0.04); border-color: rgba(239, 68, 68, 0.2);")}>
            <h4 style={css("margin: 0 0 8px; font-size: 13px; color: #b91c1c;")}>⚠️ Ambiguities / Contradictions Identified</h4>
            <ul style={css("font-size: 12px; margin-left: 20px; line-height: 1.4; color: #991b1b;")}>
              {m.ambiguities.map((a: any, i: number) => <li key={i}><strong>{a.section}</strong>{": " + a.issue}</li>)}
            </ul>
          </div>
        ) : null}
      </div>
    </Tab>
  );
}

function Checklist({ m }: { m: any }) {
  return (
    <Tab id="tab-checklist" tab={m.tab}>
      <div className="analysis-section">
        <StageHead title="📋 Stage 2: Submission Checklist Report" sub="Includes full checklist table for certificates, forms, and compliance requirements"
          bg="linear-gradient(135deg, #4338ca, #6366f1)" dl={m.dl.d2} full={m.dl.s2} color="#4338ca" />
        {m.attach.length ? (
          <div className="avoid-box" style={css("margin-bottom: 20px; background: rgba(59, 130, 246, 0.04); border-color: rgba(59, 130, 246, 0.2); border-left-width: 4px;")}>
            <h4 style={css("margin: 0 0 10px; font-size: 13px; color: var(--primary);")}>📋 Mandatory Submission Attachments Checklist</h4>
            <div style={css("font-size: 11px; line-height: 1.5; color: #334155;")}>
              {m.attach.map((g: any) => (
                <div key={g.title} style={css("margin-bottom: 10px;")}>
                  <strong>{g.title}</strong>
                  <ul style={css("margin-left: 20px; margin-top: 4px;")}>
                    {g.items.map((it: any, i: number) => (
                      <li key={i}>{it.pre}{it.b ? <strong>{it.b}</strong> : null}{it.post || ""}{it.em ? <em>{it.em}</em> : null}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {m.summary ? (
          <div className="row row--gap" style={css("margin-bottom: 15px; flex-wrap: wrap; background: #f8fafc; padding: 10px; border-radius: 8px; border: 1px solid var(--border);")}>
            <div style={css("font-size:11px; color:#475569;")}><strong>Total Items:</strong>{" " + m.summary.total}</div>
            <div style={css("font-size:11px; color:#b91c1c;")}><strong>Mandatory:</strong>{" " + m.summary.mandatory}</div>
            <div style={css("font-size:11px; color:#4f46e5;")}><strong>Needs Signature:</strong>{" " + m.summary.sign}</div>
            <div style={css("font-size:11px; color:#d97706;")}><strong>Estimated Effort:</strong>{" " + m.summary.effort}</div>
          </div>
        ) : null}
        {m.items.length ? (
          <div style={css("overflow-x: auto;")}>
            <table className="clarification-table">
              <thead>
                <tr>
                  <th style={TH("40px", true)}>ID</th>
                  <th style={TH("120px")}>Category</th>
                  <th style={TH("180px")}>Item Name</th>
                  <th>Action Required</th>
                  <th style={TH("100px")}>Type</th>
                  <th style={TH("120px")}>Ref</th>
                  <th style={TH("40px", true)}>Done</th>
                </tr>
              </thead>
              <tbody>
                {m.items.map((it: any) => (
                  <tr key={it.id} id={"checklist-row-" + it.id} className={it.done ? "checklist-row--completed" : undefined}>
                    <td style={css("text-align: center; font-weight: bold;")}>{it.id}</td>
                    <td><span className="category-badge" style={css("background: #e0e7ff; color: #4338ca;")}>{it.category}</span></td>
                    <td style={css("font-weight: 600;")}>{it.name}</td>
                    <td style={css("font-size: 11px;")}>
                      {` ${it.action} `}
                      {it.notes ? <div className="muted" style={css("margin-top: 4px; font-style: italic;")}>{"Note: " + it.notes}</div> : null}
                    </td>
                    <td><span className={"priority-badge " + it.badge}>{it.flag}</span></td>
                    <td style={css("font-size: 11px; color: #64748b; font-style: italic;")}>{it.ref}</td>
                    <td style={css("text-align: center; vertical-align: middle;")}>
                      <KeptTick checked={it.done} className="checklist-check-input" data-id={it.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No checklist items generated.</p>}
      </div>
    </Tab>
  );
}

function Draftpage({ m }: { m: any }) {
  const ph = m.placeholders, qa = m.qa, L = m.letter;
  return (
    <Tab id="tab-response" tab={m.tab}>
      <div style={css("display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap;")}>
        <div style={css("flex: 2; min-width: min(480px, 100%);")}>
          <div className="ai-draft-banner">⚠️ AI DRAFT — review before submitting</div>
          {m.mixup ? (
            <div className="placeholder-warning-card" role="alert" style={css("border-color:#fecaca;background:#fef2f2")}>
              <h4 className="placeholder-warning-title" style={css("color:#991b1b")}>⛔ Another company's details were found in this draft</h4>
              <p style={css("font-size:12px;margin:0;color:#7f1d1d")}>{m.mixup.detail}</p>
            </div>
          ) : null}
          {m.stage4 ? (
            <div style={css("background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; padding: 10px 14px; border-radius: 8px; font-weight: 600; font-size: 12px; margin-bottom: 15px; display: flex; justify-content: space-between; align-items: center;")}>
              <span>⚠️ Not yet cross-checked against clarification findings — run Stage 4: Clarifications first for a more accurate draft.</span>
              <button type="button" className="btn btn--small" data-bid-tab-go="tab-clarifications" style={css("background: #991b1b; color: #fff; border: none; padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer;")}>⚡ Go to Stage 4 Clarifications</button>
            </div>
          ) : null}
          {m.advice ? <div key={m.advice} ref={keepOut} className="bid-advice-slot" /> : null}
          {qa ? (
            <div className="placeholder-warning-card" style={qa.p0 ? css("border-color:#fecaca;background:#fef2f2") : undefined}>
              <h4 className="placeholder-warning-title" style={qa.p0 ? css("color:#991b1b") : undefined}>
                {qa.p0 ? `⛔ ${qa.p0} export check${qa.p0 === 1 ? "" : "s"} failed: fix before submitting` : "⚠️ Export checks"}
              </h4>
              <ul className="placeholder-warning-list">
                {qa.issues.map((i: any, k: number) => <li key={"i" + k}><strong>{`${i.severity} · ${i.section}`}</strong>{": " + i.detail}</li>)}
                {qa.notes.map((n: string, k: number) => <li key={"n" + k}>{n}</li>)}
              </ul>
            </div>
          ) : null}
          {ph.length ? (
            <div className="placeholder-warning-card">
              <h4 className="placeholder-warning-title">⚠️ Human Attention Required: Unresolved Placeholders</h4>
              <p style={css("font-size: 11px; margin: 0 0 8px; color: #78350f;")}>The AI has identified the following details that must be resolved prior to bid export. Enter details in the sidebar to dynamically fill them in:</p>
              <ul className="placeholder-warning-list">
                {ph.map((x: any, i: number) => <li key={i}><strong>{x.location}</strong>{": Supply " + x.what}</li>)}
              </ul>
            </div>
          ) : null}
          <div className="analysis-section" style={css("margin-bottom: 0;")}>
            <div style={css("display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: linear-gradient(135deg, #1e3a8a, #3b82f6); padding: 12px 16px; border-radius: 8px; color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,0.05);")}>
              <div>
                <h3 style={css("margin: 0; font-size: 14px; color: #fff; font-weight: 700;")}>📄 Complete Proposal Draft</h3>
                <span style={css("font-size: 10px; opacity: 0.9;")}>Includes cover letter, TOC, checklists, methodology, answers &amp; declarations</span>
              </div>
              <div style={css("display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end")}>
                {m.financialModel ? (
                  <button id="btnDownloadFinancialModel" className="btn btn--small" title="The buyer's figures and every gap in the financial answer, with a 10-year projection that works out the outcome. No credits."
                    style={css("background: #fff; color: #166534; border: none; padding: 6px 12px; font-size: 11px; border-radius: 6px; font-weight: 700; cursor: pointer;")}>📊 Financial model (.xlsx) · free</button>
                ) : null}
                <Dl b={m.dl.full} cls="btn btn--small" style={"background: #fff; color: #1e3a8a; border: none; " + HEAD_BTN} />
              </div>
            </div>
            {L ? (
              <>
                <div style={css("display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-bottom: 1px dashed var(--border); padding-bottom: 6px;")}>
                  <h4 style={css(H4)}>{"✉️ Draft Bid Covering Letter "}<Wc w={L.wc} /></h4>
                  <div style={css("display: flex; gap: 8px; align-items: center;")}>
                    <button className="btn-save-to-ab btn btn--small" data-section-key="cover_letter" data-category="Company Overview" style={css(SAVE_BTN)}>🗂 Save to Answer Bank</button>
                    <button className="btn-enrich-section btn btn--small" data-section="cover_letter" style={css(ENRICH_BTN)}>✨ Enrich</button>
                    <button ref={keepOut} id="btnCopyCoveringLetter" className="btn btn--small" style={css("padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;")}>📋 Copy Letter</button>
                    <Dl b={m.dl.letter} cls="btn btn--small" style="padding: 4px 8px; font-size: 11px; border-radius: 6px; font-weight: 600;" />
                  </div>
                </div>
                <Draft b={L} id="coveringLetterBox" style="max-height: 250px; margin-bottom: 20px; white-space: pre-wrap;" />
              </>
            ) : null}
            {m.sections.map((s: any) => <Section key={s.key} s={s} />)}
            {m.questions.length ? (
              <>
                <h4 style={css("margin-top: 15px; margin-bottom: 8px; font-size: 13px; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 4px;")}>📝 Answered ITT Questions</h4>
                {m.questions.map((q: any) => (
                  <div key={q.key} style={css("margin-bottom: 15px; background: #f8fafc; border: 1px solid var(--border); padding: 12px; border-radius: 8px;")}>
                    <div style={css("display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;")}>
                      <div style={css("font-weight: 700; font-size: 12px; color: #1e3a8a;")}>{`Question ${q.number} `}<Wc w={q.wc} /></div>
                      <div style={css("display: flex; gap: 4px; align-items: center;")}>
                        <button className="btn-save-to-ab btn btn--small" data-section-key={q.key} data-category="General" style={css("padding: 3px 8px; font-size: 10px; border-radius: 6px; font-weight: 700; background: #0f766e; color: #fff; border: none; cursor: pointer;")}>🗂 Save to Answer Bank</button>
                        <button className="btn-enrich-section btn btn--small" data-section={q.key} style={css("padding: 3px 8px; font-size: 10px; border-radius: 6px; font-weight: 700; background-color: #6366f1; color:#fff; border:none; cursor:pointer;")}>✨ Enrich</button>
                      </div>
                    </div>
                    <div style={css("font-style: italic; font-size: 11px; color: #475569; margin-bottom: 8px;")}>{`"${q.question}"`}</div>
                    <Draft b={q} style="max-height: 200px; background: #fff; font-size: 12px; line-height: 1.5; white-space: pre-wrap;" />
                  </div>
                ))}
              </>
            ) : null}
            {m.method ? (
              <Section s={m.method} boxStyle="max-height: 200px; margin-bottom: 12px; font-size: 12px; line-height: 1.5; background: #fafaf9; white-space: pre-wrap;"
                extra={<>
                  <button ref={keepOut} id="btnBuildGantt" className="btn btn--small" style={css("padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #0f766e; color:#fff; border:none; cursor:pointer;")} title="Draws a project timeline from the bid with AI. Not charged if it fails.">📊 Build Gantt ({m.extraCosts?.gantt ?? ""})</button>
                  <button ref={keepOut} id="btnMethodologyStudio" className="btn btn--small" style={css("padding: 4px 10px; font-size: 11px; border-radius: 6px; font-weight: 700; background-color: #b45309; color:#fff; border:none; cursor:pointer;")} title="Opens the studio and draws a methodology diagram with AI. Each new diagram uses credits.">🖼️ Methodology Studio ({m.extraCosts?.methodology ?? ""})</button>
                </>}
                after={<>
                  <div ref={keepOut} id="methodologyStudioPanel" style={css("display:none; margin-bottom:16px;")} />
                  <div ref={keepOut} id="ganttPanel" style={css("display:none; margin-bottom:20px;")} />
                </>} />
            ) : null}
            {m.social ? <Section s={m.social} /> : null}
            {m.pricing ? (
              <>
                <div style={css("display: flex; justify-content: space-between; align-items: center; margin-top: 15px; margin-bottom: 6px;")}>
                  <h4 style={css(H4)}>{"💷 Pricing and commercial offer "}<Wc w={m.pricing.wc} /></h4>
                </div>
                <Draft b={m.pricing} id="bidPricingDraft" style="max-height: 360px; margin-bottom: 20px; font-size: 12px; line-height: 1.5; background: #fafaf9;" />
              </>
            ) : null}
          </div>
        </div>
        {ph.length ? (
          <div style={css("flex: 1; min-width: min(260px, 100%); position: sticky; top: 10px; background: #f8fafc; border: 1px solid var(--border); padding: 15px; border-radius: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.02);")}>
            <h4 style={css("margin: 0 0 10px; font-size: 13px; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 6px;")}>✍️ Resolve Bid Placeholders</h4>
            <p style={css("font-size: 10px; color: #64748b; margin-bottom: 12px; line-height: 1.4;")}>Type details below to insert them into the draft letter and responses in real-time:</p>
            <div style={css("max-height: 480px; overflow-y: auto; padding-right: 5px;")}>
              {ph.map((x: any) => (
                <div key={x.tag} className="form-group" style={css("margin-bottom: 12px; display: flex; flex-direction: column; gap: 4px;")}>
                  <label style={css("font-size: 11px; font-weight: 600; color: #475569;")}>{x.what}</label>
                  <KeptInput value={x.value} className="input placeholder-input" data-tag={x.tag} placeholder={x.hint}
                    style={css("padding: 6px 10px; font-size: 12px; height: 32px; border-radius: 6px; border: 1px solid var(--border);")} />
                  <span style={css("font-size: 9px; color: var(--mute,#64748b); font-style: italic;")}>{"Appears in: " + x.location}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Tab>
  );
}

function Clarifications({ m }: { m: any }) {
  return (
    <Tab id="tab-clarifications" tab={m.tab}>
      <div className="analysis-section">
        <StageHead title="❓ Stage 4: Clarification Questions Report" sub="Includes strategic notes and detailed suggested portal questions"
          bg="linear-gradient(135deg, #b45309, #d97706)" dl={m.dl.d4} full={m.dl.s4} color="#b45309" />
        {m.clarNotes ? (
          <div className="analysis-summary" style={css("margin-bottom:15px; color:#0f766e; border-color:#ccfbf1; background-color:#f0fdfa; padding:12px 14px; border-radius:10px;")}>
            <strong>Clarification Strategy Note:</strong>{` ${m.clarNotes} `}
          </div>
        ) : null}
        {m.clarQuestions.length ? (
          <div style={css("overflow-x: auto;")}>
            <table className="clarification-table">
              <thead>
                <tr>
                  <th style={TH("40px", true)}>No.</th>
                  <th style={TH("100px")}>Priority</th>
                  <th style={TH("120px")}>Category</th>
                  <th>Suggested Question</th>
                  <th>Strategic Reason / Impact</th>
                  <th style={TH("120px")}>Ref Section</th>
                </tr>
              </thead>
              <tbody>
                {m.clarQuestions.map((q: any, i: number) => (
                  <tr key={i}>
                    <td style={css("text-align: center; font-weight: bold;")}>{q.id}</td>
                    <td><span className={"risk-badge " + q.badge} style={css("margin-top:0;")}>{q.prio}</span></td>
                    <td><span className="category-badge" style={css("background:#f1f5f9; color:#475569;")}>{q.category}</span></td>
                    <td style={css("font-weight: 600; color: #1e3a8a;")}>{q.question}</td>
                    <td style={css("font-size: 11px;")}>
                      <strong>Reason:</strong>{` ${q.reason} `}
                      <div style={css("margin-top: 4px; color: #b91c1c;")}><strong>Impact if unclarified:</strong>{" " + q.impact}</div>
                    </td>
                    <td style={css("font-size: 11px; color:#64748b; font-style:italic;")}>{q.src}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No clarification questions generated.</p>}
      </div>
    </Tab>
  );
}

export function BidResult(m: any) {
  return (
    <>
      <TopBar m={m} />
      {m.deadline ? <DeadlineBanner m={m.deadline} /> : null}
      {m.financialUpload ? (
        <div style={css("margin:0 0 12px;padding:10px 14px;border:1px solid #f59e0b;background:#fffbeb;border-radius:8px;font-size:12.5px;color:#78350f")}>
          <b>A heavily weighted question is financial.</b> Upload your financial model or P&amp;L (.xlsx or .csv) with the buyer documents and re-run, so the figures replace the [NEEDS INPUT] gaps.
        </div>
      ) : null}
      {m.writerNote ? (
        <div style={css("margin:0 0 12px;padding:10px 14px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:8px;font-size:12.5px;color:#0f172a;white-space:pre-line")}>
          <b>Bid writer's note</b>{" "}<span style={css("color:#64748b")}>(printed at the top of the working draft; left out of a Final export)</span>{"\n" + m.writerNote}
        </div>
      ) : null}
      <Dissection m={m} />
      <Checklist m={m} />
      <Draftpage m={m} />
      <Clarifications m={m} />
    </>
  );
}
