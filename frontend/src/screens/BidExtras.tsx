// The rest of the Bid response page (Phase 3 step 9): the "Which company is bidding?" question, the buyer's answers box,
// the company file chips in step 2, the refused final export banner, the draft page in the preview, the background tasks
// list, the Answer Bank category picker, the enrich dialog's file list, the timeline (Gantt) panel and the methodology
// studio. Each draws exactly the markup of its HTML view in js/app (named beside each component) from the same plain
// model; every click is read by listeners in the old code, as before.
import { css } from "../format";
import { keepOut } from "./foreign";
import { KeptInput } from "./kept";

/* eslint-disable @typescript-eslint/no-explicit-any */

// bidCompanyAskHtml (28-bid-modal.js). Drawn once per question; the old code adds its listeners to the box.
export function BidCompanyAsk(m: any) {
  return (
    <div className="bid-company-ask__card">
      <h3 id="bidCompanyAskTitle">Which company is bidding for this tender?</h3>
      <p className="bid-company-ask__tender">{m.title}</p>
      <div className="bid-company-ask__list" role="radiogroup">
        {(m.profiles as any[]).map((p) => (
          <label key={p.id} className="bid-company-ask__option">
            <input type="radio" name="bidCompanyAsk" value={p.id} defaultChecked={p.checked} />{" "}
            <span>{p.name}{p.isDefault ? <>{" "}<em>(default)</em></> : null}</span>
          </label>
        ))}
      </div>
      <p className="bid-company-ask__note">The bid uses this company&apos;s profile, answers and documents. You can change it later under step 1, &quot;Bidding as&quot;.</p>
      <div className="bid-company-ask__actions">
        <button type="button" className="btn" data-ask-close="">Not now</button>{" "}
        <button type="button" className="btn btn--primary" data-ask-ok="">Bid as this company</button>
      </div>
    </div>
  );
}

// bidClarAnswersHtml (28-bid-modal.js): the insides of the <details> box
export function BidClarAnswers(m: any) {
  return (
    <>
      <summary>Buyer&apos;s answers this bid will use ({m.items.length})</summary>
      <ul>
        {(m.items as any[]).map((x, i) => (
          <li key={i}><strong>{x.question}</strong><br />{x.answer}{x.source ? <>{" "}<span className="muted">({x.source})</span></> : null}</li>
        ))}
      </ul>
    </>
  );
}

// bidCompanyFilesHtml (34-bid-uploads-brand.js)
export function BidCompanyFiles(m: any) {
  if (m.uploading) {
    return (
      <div className="file-chip" style={css("background:#f1f5f9; color:#475569;")}>
        <span className="fit-card__spinner" style={css("width:10px; height:10px; border-width:1.5px; margin-right:6px; display:inline-block; vertical-align:middle;")} />
        Uploading {m.uploading}…
      </div>
    );
  }
  return (
    <>
      {(m.files as any[]).map((f) => (
        <div key={f.index} className="file-chip">
          {f.name} <span className="remove-company-file" data-index={f.index} style={css("margin-left: 6px; cursor: pointer; font-weight: bold; color: #b91c1c;")}>×</span>
        </div>
      ))}
    </>
  );
}

// finalExportBannerHtml (33-bid-downloads.js)
export function FinalExportBanner(m: any) {
  return (
    <>
      <div style={css("display:flex;justify-content:space-between;gap:10px;align-items:flex-start")}>
        <div><strong>Final export is not available yet. Nothing was charged.</strong><br />{m.total ? `${m.total} items still open: ${m.open}.` : ""}</div>
        <button type="button" id="finalExportBannerClose" className="btn btn--small" style={css("flex:none")}>Dismiss</button>
      </div>
      {m.others.length ? <ul style={css("margin:6px 0 0 18px")}>{(m.others as string[]).map((b, i) => <li key={i}>{b}</li>)}</ul> : null}
      {m.groups.length ? (
        <details style={css("margin-top:6px")}>
          <summary style={css("cursor:pointer;font-weight:600")}>Show the {m.shown} items, by section</summary>
          {(m.groups as any[]).map((g, i) => (
            <div key={i} style={css("margin-top:8px")}>
              <strong>{g.section}</strong> ({g.count})
              <ul style={css("margin:4px 0 0 18px")}>
                {(g.items as any[]).map((it, j) => <li key={j}><em>{it.kind}:</em> {it.tag}</li>)}
                {g.more ? <li>and {g.more} more in this section</li> : null}
              </ul>
            </div>
          ))}
        </details>
      ) : null}
      <div style={css("margin-top:6px")}>Use Download Full Proposal for a working draft.</div>
    </>
  );
}

// bidPreviewPageHtml (28-bid-modal.js). With a draft, the page body is left to the old code: it writes the formatted
// answer in and boxes reused paragraphs. The callouts box is drawn on its own (BidPreviewCallouts).
export function BidPreviewPage(m: any) {
  const mark = m.logo ? <img src={m.logo} alt="" /> : <i>{m.initials}</i>;
  return (
    <>
      <div className="bid-paperwrap">
        <article className={`bid-paper${m.branded ? " branded" : ""}`} style={css(`--brand:${m.brandColor}; font-family:'${m.font}', Calibri, Carlito, 'Segoe UI', sans-serif;`)}>
          {m.branded ? (
            <div className="bid-paper__head"><span className="bid-paper__lg">{m.showMark ? mark : null}{m.company}</span><span>{m.tenderLabel}</span></div>
          ) : (
            <div className="bid-paper__head"><span>{m.anon ? "Bidder reference: [assigned by portal]" : "Tender response"}</span><span>{m.tenderLabel}</span></div>
          )}
          {m.draft ? <div key="draft" ref={keepOut} className="bid-paper__body" /> : (
            <div key="ghost" className="bid-paper__body">
              <h3>{m.ghost.title}</h3>
              <p className="bid-paper__ghost">Your answer appears here after you generate. Switch branding on or off to see how the Word file will look.</p>
              <div className="bid-paper__lines"><i /><i /><i style={css("width:72%")} /></div>
              <h4>How we will measure and report</h4>
              <table>
                <thead><tr><th>Check</th><th>When</th><th>Reported to</th></tr></thead>
                <tbody><tr><td><i /></td><td><i /></td><td><i /></td></tr><tr><td><i /></td><td><i /></td><td><i /></td></tr></tbody>
              </table>
            </div>
          )}
          <div className="bid-paper__foot"><span>{m.footer}</span><span>Page 1</span></div>
        </article>
      </div>
      <div ref={keepOut} className="bid-callouts" id="bidPreviewCallouts" />
    </>
  );
}

// bidPreviewCalloutsHtml (28-bid-modal.js): the numbered notes under the page
export function BidPreviewCallouts({ notes }: { notes: string[] }) {
  return <>{notes.map((t, i) => <div key={i} className="bid-callout"><b>{i + 1}</b><span>{t}</span></div>)}</>;
}

// taskItemHtml (29-bid-run.js): keyed by task, so a row stays the same element while its time ticks
function TaskActions({ t }: { t: any }) {
  if (t.action === "running") return <button className="btn btn--small task-view-btn" data-task-id={t.id} style={css("padding:2px 8px;font-size:10px;")}>View</button>;
  if (t.action === "completed") return <button className="btn btn--small btn--primary task-view-btn" data-task-id={t.id} style={css("padding:2px 8px;font-size:10px;")}>Open</button>;
  return null;
}
export function TasksList(m: any) {
  if (!m.tasks.length) return <p className="muted" style={css("text-align: center; font-size: 12px; margin: 10px 0;")}>No active background tasks.</p>;
  return (
    <>
      {(m.tasks as any[]).map((t) => (
        <div key={t.id} className="task-item" data-task-id={t.id} id={`task-item-${t.id}`} style={css("position: relative;")}>
          <button type="button" className="task-item__close" title="Dismiss task" data-task-id={t.id}><span style={css("pointer-events:none;")}>✕</span></button>
          <div style={css("display:flex;justify-content:space-between;align-items:center;gap:4px;padding-right:24px;")}>
            <span style={css(`font-size:9px;font-weight:800;text-transform:uppercase;background:${t.bg};color:${t.clr};padding:1px 5px;border-radius:4px;`)}>{t.type}</span>
            <span style={css("font-size:9.5px;color:var(--muted);")}>{t.start}</span>
          </div>
          <div className="task-item__title" title={t.title} style={css("padding-right:16px;")}>{t.title}</div>
          <div className="task-item__status" style={css(t.style)}>{t.status}</div>
          <div className="task-item__actions" data-action-type={t.action}><TaskActions t={t} /></div>
        </div>
      ))}
    </>
  );
}

// abCatPickerHtml (32-bid-enrich-tabs.js). Drawn once per opening; the old code adds its listeners to the buttons.
export function AbCatPicker(m: any) {
  return (
    <>
      <div className="ab-cat-picker__backdrop" />
      <div className="ab-cat-picker__box" role="dialog" aria-modal="true" aria-label="Choose category">
        <div className="ab-cat-picker__header">
          <span className="ab-cat-picker__icon">🗂</span>
          <div>
            <div className="ab-cat-picker__title">Save to Answer Bank</div>
            <div className="ab-cat-picker__sub">Choose a category for this answer</div>
          </div>
        </div>
        <div className="ab-cat-picker__grid" id="abCatPickerGrid">
          {(m.categories as string[]).map((c) => (
            <button key={c} type="button" className={`ab-cat-picker__opt${c === m.preselect ? " ab-cat-picker__opt--active" : ""}`} data-cat={c}>{c}</button>
          ))}
          <button type="button" className="ab-cat-picker__opt ab-cat-picker__opt--new" data-cat="__new__">＋ New category</button>
        </div>
        <div className="ab-cat-picker__new-row hidden" id="abCatPickerNewRow">
          <input type="text" className="ab-cat-picker__new-input" id="abCatPickerNewInput" placeholder="Category name…" maxLength={80} autoComplete="off" />
        </div>
        <div className="ab-cat-picker__footer">
          <button type="button" className="ab-cat-picker__cancel" id="abCatPickerCancel">Cancel</button>
          <button type="button" className="ab-cat-picker__confirm" id="abCatPickerConfirm">Continue →</button>
        </div>
      </div>
    </>
  );
}

// enrichFilesHtml (32-bid-enrich-tabs.js)
export function EnrichFiles({ files }: { files: string[] }) {
  return <>{files.map((n, i) => <li key={i} style={css("padding:3px 0; display:flex; align-items:center; gap:6px;")}><span style={css("color:#6366f1;")}>📎</span> <span>{n}</span></li>)}</>;
}

// ganttPanelHtml (45-gantt.js)
function GanttHead() {
  return (
    <div style={css("background:linear-gradient(135deg,#0f766e,#10b981);padding:12px 16px;")}>
      <h4 style={css("margin:0;color:#fff;font-size:13px;font-weight:800;")}>📊 Project Delivery Timeline</h4>
    </div>
  );
}
const SAVE_LABEL: Record<string, string> = { idle: "💾 Save changes", saving: "⏳ Saving…", saved: "✅ Saved!" };
const TH = "padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;";
const TOOL = "padding:7px 14px;border:1.5px solid #d1d5db;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:5px;color:#374151;";
const DATE = "font-size:11px;border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;width:140px;color:#1e293b;background:#fff;cursor:pointer;";
export function GanttPanel(m: any) {
  if (m.kind === "loading") {
    return (
      <div style={css("background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;")}>
        <GanttHead />
        <div style={css("padding:24px;text-align:center;color:#64748b;font-size:13px;")}>
          <div style={css("font-size:28px;margin-bottom:8px;")}>⏳</div>AI is building your Gantt chart…
        </div>
      </div>
    );
  }
  if (m.kind === "error") {
    const r = m.rateLimit;
    return (
      <div style={css("background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;")}>
        <GanttHead />
        <div style={css(`padding:14px;background:${r ? "#fffbeb" : "#fef2f2"};color:${r ? "#92400e" : "#b91c1c"};font-size:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;`)}>
          <span>{r ? "⏱️" : "❌"} {m.message}</span>
          <button type="button" data-gantt="retry" style={css(`padding:3px 10px;border:1px solid ${r ? "#fcd34d" : "#fca5a5"};border-radius:6px;background:#fff;color:${r ? "#92400e" : "#b91c1c"};font-size:11px;font-weight:700;cursor:pointer;`)}>Retry</button>
        </div>
      </div>
    );
  }
  return (
    <div style={css("background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.07);")}>
      <div style={css("padding:16px 20px;border-bottom:1px solid #f3f4f6;display:flex;align-items:center;gap:10px;")}>
        <span style={css("font-size:18px;")}>📅</span>
        <h4 style={css("margin:0;font-size:15px;font-weight:800;color:#111827;")}>Project Delivery Timeline</h4>
        <span style={css("background:#dcfce7;color:#166534;font-size:10px;font-weight:700;padding:3px 9px;border-radius:20px;border:1px solid #bbf7d0;")}>Editable</span>
        <span style={css("margin-left:2px;font-size:11px;color:var(--mute,#64748b);")}>Edit individual phases without regenerating the full bid</span>
      </div>
      <div style={css("padding:12px 20px;border-bottom:1px solid #f3f4f6;display:flex;gap:8px;flex-wrap:wrap;align-items:center;")}>
        <button type="button" id="ganttAddPhase" style={css(TOOL)}>+ Add phase</button>
        <button type="button" id="ganttAiResuggest" style={css(TOOL)}>↺ AI re-suggest</button>
        <button type="button" id="ganttExportSvg" style={css(TOOL)}>↓ SVG</button>
        <button type="button" id="ganttExportPng" style={css(TOOL)}>↓ PNG</button>
      </div>
      <div style={css("overflow-x:auto;")}>
        <table style={css("width:100%;border-collapse:collapse;font-family:Inter,sans-serif;")}>
          <thead>
            <tr style={css("background:#f9fafb;border-bottom:1px solid #e5e7eb;")}>
              <th style={css("width:28px;")} />
              <th style={css(TH)}>Phase</th><th style={css(TH)}>Start</th><th style={css(TH)}>End</th><th style={css(TH)}>Owner</th>
              <th style={css(TH)}>Timeline ({m.timeline})</th>
              <th style={css("width:32px;")} />
            </tr>
          </thead>
          <tbody id="ganttTableBody">
            {(m.rows as any[]).map((r) => (
              <tr key={r.idx} data-idx={r.idx} style={css("border-bottom:1px solid #f1f5f9;")}>
                <td style={css("padding:10px 6px;cursor:grab;color:#cbd5e1;font-size:15px;width:24px;user-select:none;")}>⠿</td>
                <td style={css("padding:10px 8px;min-width:160px;")}>
                  <div style={css("font-weight:600;font-size:12px;color:#1e293b;")}>{r.label}</div>
                  <div style={css("font-size:10px;color:var(--mute,#64748b);margin-top:2px;")}>{r.range}</div>
                </td>
                <td style={css("padding:10px 8px;")}><KeptInput type="date" className="gantt-start-input" data-idx={r.idx} value={r.startValue} style={css(DATE)} /></td>
                <td style={css("padding:10px 8px;")}><KeptInput type="date" className="gantt-end-input" data-idx={r.idx} value={r.endValue} style={css(DATE)} /></td>
                <td style={css("padding:10px 8px;")}>
                  <span style={css(`display:inline-block;background:${r.ownerStyle.bg};color:${r.ownerStyle.text};font-size:11px;font-weight:700;padding:3px 10px;border-radius:20px;border:1px solid ${r.ownerStyle.border};white-space:nowrap;`)}>{r.owner}</span>
                </td>
                <td style={css("padding:10px 8px;min-width:200px;")}>
                  <div style={css("position:relative;background:#f1f5f9;border-radius:6px;height:28px;overflow:hidden;")}>
                    <div style={css(`position:absolute;left:${r.barPct}%;width:${r.barW}%;height:100%;background:${r.colour};border-radius:6px;display:flex;align-items:center;justify-content:center;min-width:32px;`)}>
                      <span style={css("font-size:10px;font-weight:700;color:#fff;white-space:nowrap;padding:0 6px;")}>{r.dur}</span>
                    </div>
                  </div>
                </td>
                <td style={css("padding:10px 6px;text-align:center;")}>
                  <button type="button" className="gantt-del-btn" data-idx={r.idx} title="Remove phase">🗑</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={css("padding:14px 20px;border-top:1px solid #f3f4f6;display:flex;align-items:center;gap:14px;background:#f9fafb;")}>
        <button type="button" id="ganttSaveChanges" disabled={m.save === "saving"} style={css("padding:10px 22px;border:none;border-radius:9px;background:#111827;color:#fff;font-size:13px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:7px;letter-spacing:0.01em;")}>{SAVE_LABEL[m.save] || SAVE_LABEL.idle}</button>
        <span style={css("font-size:11px;color:var(--mute,#64748b);")}>Only this Gantt section is saved — rest of bid unchanged.</span>
      </div>
    </div>
  );
}

// methStudioHtml (46-methodology.js). The framework icons and the diagram are SVG strings built by the old code (the same
// diagram string is downloaded), so they are put in as they are.
function MethOutput({ o }: { o: any }) {
  if (!o) return null;
  if (o.kind === "loading") return <div style={css("padding:24px;text-align:center;color:#64748b;font-size:13px;")}><div style={css("font-size:28px;margin-bottom:8px;")}>⏳</div>DeepSeek is building your diagram…</div>;
  if (o.kind === "error") return <div style={css(`padding:12px;background:${o.rateLimit ? "#fffbeb" : "#fef2f2"};color:${o.rateLimit ? "#92400e" : "#b91c1c"};border-radius:8px;font-size:12px;display:flex;align-items:center;gap:8px;`)}>{o.rateLimit ? "⏱️" : "❌"} {o.message}</div>;
  return (
    <div style={css("border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;")}>
      <div style={css("background:#f8fafc;padding:8px 14px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;")}>
        <span style={css("font-size:11px;font-weight:700;color:#374151;")}>🖼️ {o.title}</span>
        <div style={css("display:flex;gap:6px;")}>
          <button type="button" id="methExportSvg" style={css("padding:4px 10px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#374151;font-size:11px;font-weight:600;cursor:pointer;")}>⬇ SVG</button>
          <button type="button" id="methExportPng" style={css("padding:4px 10px;border:none;border-radius:6px;background:#1e293b;color:#fff;font-size:11px;font-weight:600;cursor:pointer;")}>⬇ PNG</button>
        </div>
      </div>
      <div id="methDiagramSvg" style={css("background:#fff;padding:16px;overflow-x:auto;text-align:center;")} dangerouslySetInnerHTML={{ __html: o.svg }} />
    </div>
  );
}
export function MethStudio(m: any) {
  return (
    <div style={css("background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.07);margin-bottom:4px;")}>
      <div style={css("padding:16px 20px 0;display:flex;align-items:center;gap:10px;")}>
        <span style={css("font-size:18px;")}>🧩</span>
        <h4 style={css("margin:0;font-size:15px;font-weight:800;color:#111827;")}>Methodology Diagram</h4>
        <span style={css("background:#ede9fe;color:#6d28d9;font-size:10px;font-weight:700;padding:3px 9px;border-radius:20px;border:1px solid #c4b5fd;")}>AI Studio</span>
      </div>
      <div style={css("padding:10px 20px 20px;")}>
        <p style={css("margin:0 0 16px;font-size:12px;color:#6b7280;")}>Select a methodology type — DeepSeek will structure the phases and language to match.</p>
        <div style={css("display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px;")}>
          {(m.frameworks as any[]).map((fw) => (
            <button key={fw.id} type="button" className={`meth-fw-btn${fw.selected ? " meth-selected" : ""}`} data-fw={fw.id}
              title={fw.selected ? "The diagram shown" : `Draws this diagram with AI (${m.cost ?? ""})`}
              style={css(`display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:14px 6px 12px;border-radius:12px;cursor:pointer;font-family:inherit;border:2px solid ${fw.selected ? "#6366f1" : "#e2e8f0"};background:${fw.selected ? "#f5f3ff" : "#fff"};flex:1;position:relative;transition:border-color 0.15s,background 0.15s;min-height:90px;`)}>
              {fw.aiPick ? <span style={css("position:absolute;top:5px;right:5px;background:#6366f1;color:#fff;font-size:8px;font-weight:800;padding:2px 6px;border-radius:20px;letter-spacing:0.03em;")}>AI</span> : null}
              <span style={css("display:contents")} dangerouslySetInnerHTML={{ __html: fw.svg }} />
              <span style={css(`font-weight:700;color:${fw.selected ? "#4f46e5" : "#1e293b"};font-size:11px;margin-top:2px;`)}>{fw.label}</span>
              <span style={css("color:var(--mute,#64748b);font-size:10px;text-align:center;line-height:1.3;")}>{fw.sub}</span>
            </button>
          ))}
        </div>
        <div style={css("margin-bottom:18px;")}>
          <div style={css("font-size:12px;font-weight:600;color:#6b7280;margin-bottom:10px;")}>Visual style</div>
          <div style={css("display:flex;gap:8px;flex-wrap:wrap;")}>
            {(m.styles as any[]).map((vs) => (
              <button key={vs.id} type="button" className="meth-vs-btn" data-vs={vs.id}
                style={css(`padding:7px 16px;border-radius:20px;cursor:pointer;font-size:11px;font-weight:600;border:1.5px solid ${vs.active ? "#6366f1" : "#e2e8f0"};background:${vs.active ? "#f5f3ff" : "#fff"};color:${vs.active ? "#6366f1" : "#374151"};transition:all 0.15s;white-space:nowrap;`)}>{vs.label}</button>
            ))}
          </div>
        </div>
        <div style={css("display:flex;align-items:center;gap:14px;")}>
          <button type="button" id="btnMethGenerate" disabled={m.busy}
            style={css("display:flex;align-items:center;gap:7px;padding:10px 22px;border:1.5px solid #d1d5db;border-radius:10px;background:#fff;font-size:13px;font-weight:700;color:#111827;cursor:pointer;transition:background 0.15s,border-color 0.15s;")}>
            {m.busy ? "⏳ Generating…" : `✨ Generate diagram (${m.cost ?? ""})`}
          </button>
          <span style={css("font-size:11px;color:var(--mute,#64748b);")}>Regenerate keeps your methodology type locked, only refreshes content.</span>
        </div>
        <div id="methDiagramOutput" style={css("margin-top:18px;")}><MethOutput o={m.output} /></div>
      </div>
    </div>
  );
}
