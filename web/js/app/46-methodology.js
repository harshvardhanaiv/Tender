// =============================================================================
//  🖼️  METHODOLOGY DIAGRAM STUDIO  (AI-generated, single diagram)
// =============================================================================

// =============================================================================
//  🧩  METHODOLOGY STUDIO  (framework picker + AI generation)
// =============================================================================

const _METH_FRAMEWORKS = [
  {
    id: 'linear', label: 'Linear', sub: 'Step-by-step',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#ede9fe" stroke="#c4b5fd" stroke-width="1.2"/><path d="M8 16h16M18 11l6 5-6 5" stroke="#6366f1" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'agile', label: 'Agile / Sprint', sub: 'Iterative cycles',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#e0f2fe" stroke="#7dd3fc" stroke-width="1.2"/><path d="M21 10a8 8 0 1 1-9.8 9.8" stroke="#0891b2" stroke-width="2.2" stroke-linecap="round"/><path d="M21 10l-1-3.5 3.5 1" stroke="#0891b2" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'waterfall', label: 'Waterfall', sub: 'Sequential gates',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#e0f2fe" stroke="#7dd3fc" stroke-width="1.2"/><path d="M8 10h6v4H8zm6 4h6v4h-6zm6 4h4v4h-4" stroke="#0ea5e9" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'pdca', label: 'PDCA / Spiral', sub: 'Plan·Do·Check·Act',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#f5f3ff" stroke="#c4b5fd" stroke-width="1.2"/><path d="M16 8a8 8 0 0 1 8 8" stroke="#7c3aed" stroke-width="2.2" stroke-linecap="round"/><path d="M24 16a8 8 0 0 1-8 8" stroke="#7c3aed" stroke-width="2.2" stroke-linecap="round"/><path d="M16 24a8 8 0 0 1-8-8" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"/><path d="M8 16a8 8 0 0 1 8-8" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"/><circle cx="16" cy="16" r="2.5" fill="#7c3aed"/></svg>`,
  },
  {
    id: 'prince2', label: 'PRINCE2', sub: 'Structured stages',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#fff7ed" stroke="#fde68a" stroke-width="1.2"/><rect x="7" y="20" width="4" height="6" rx="1" fill="#d97706"/><rect x="13" y="14" width="4" height="12" rx="1" fill="#b45309"/><rect x="19" y="9" width="4" height="17" rx="1" fill="#92400e"/><path d="M7 8l18 0" stroke="#d97706" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="2 2"/></svg>`,
  },
  {
    id: 'hub_spoke', label: 'Hub & Spoke', sub: 'Central + branches',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.2"/><circle cx="16" cy="16" r="3.5" fill="#374151"/><line x1="16" y1="16" x2="16" y2="8" stroke="#6b7280" stroke-width="1.5" stroke-linecap="round"/><line x1="16" y1="16" x2="23" y2="11" stroke="#6b7280" stroke-width="1.5" stroke-linecap="round"/><line x1="16" y1="16" x2="23" y2="21" stroke="#6b7280" stroke-width="1.5" stroke-linecap="round"/><line x1="16" y1="16" x2="16" y2="24" stroke="#6b7280" stroke-width="1.5" stroke-linecap="round"/><line x1="16" y1="16" x2="9" y2="21" stroke="#6b7280" stroke-width="1.5" stroke-linecap="round"/><line x1="16" y1="16" x2="9" y2="11" stroke="#6b7280" stroke-width="1.5" stroke-linecap="round"/><circle cx="16" cy="7.5" r="2" fill="#9ca3af"/><circle cx="23.5" cy="10.5" r="2" fill="#9ca3af"/><circle cx="23.5" cy="21.5" r="2" fill="#9ca3af"/><circle cx="16" cy="24.5" r="2" fill="#9ca3af"/><circle cx="8.5" cy="21.5" r="2" fill="#9ca3af"/><circle cx="8.5" cy="10.5" r="2" fill="#9ca3af"/></svg>`,
  },
  {
    id: 'vmodel', label: 'V-Model', sub: 'Test-driven',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#fff7ed" stroke="#fde68a" stroke-width="1.2"/><path d="M7 8l9 10 9-10" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 24l9-10 9 10" stroke="#d97706" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16" cy="18" r="2" fill="#b45309"/></svg>`,
  },
  {
    id: 'mindmap', label: 'Mind Map', sub: 'Radial structure',
    svg: `<svg width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="7" fill="#fdf2f8" stroke="#f9a8d4" stroke-width="1.2"/><circle cx="16" cy="16" r="4" fill="#db2777"/><path d="M16 12V7M20 13l4-3M21 17l4 2M19 20l2 4M13 20l-2 4M11 17l-4 2M12 13l-4-3M16 12V7" stroke="#db2777" stroke-width="1.5" stroke-linecap="round"/><circle cx="16" cy="6.5" r="1.5" fill="#f9a8d4"/><circle cx="24.5" cy="9.5" r="1.5" fill="#f9a8d4"/><circle cx="25.5" cy="19" r="1.5" fill="#f9a8d4"/><circle cx="21" cy="24.5" r="1.5" fill="#f9a8d4"/><circle cx="11" cy="24.5" r="1.5" fill="#f9a8d4"/><circle cx="6.5" cy="19" r="1.5" fill="#f9a8d4"/><circle cx="7.5" cy="9.5" r="1.5" fill="#f9a8d4"/></svg>`,
  },
];

const _METH_STYLES = [
  { id: 'corporate', label: 'Corporate (navy + white)' },
  { id: 'bold', label: 'Bold colour blocks' },
  { id: 'minimal', label: 'Minimal / mono' },
  { id: 'dark', label: 'Dark / presentation' },
];

let _activeMethodologyStyle = null;
let _activeVisualStyle = 'corporate';
let _methodologyData = null; // { style, diagram_title, phases }
let _methBusy = false;
let _methError = null;       // { rateLimit, message } after a failed run

async function _generateMethodologyDiagram() {
  _methBusy = true; _methError = null;
  _renderMethodologyStudioPicker();
  const tender = _bidRow ? { source: _bidRow.source, resource_id: _bidRow.resource_id, title: _bidRow.title } : {};
  const company = (_lastProposal && _lastProposal.company) || (state && state.company) || '';
  const forcedStyle = _activeMethodologyStyle || null;

  try {
    const res = await fetch('/api/generate-methodology', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tender, company, forced_style: forcedStyle, visual_style: _activeVisualStyle })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Failed');
    _methodologyData = data;
    if (!_activeMethodologyStyle) _activeMethodologyStyle = data.style; // lock to AI pick
  } catch (err) {
    _methError = { rateLimit: /rate.?limit|too many requests/i.test(err.message), message: String(err.message || '') };
  } finally {
    _methBusy = false;
    _renderMethodologyStudioPicker();
  }
}

function openMethodologyStudio(generateNow = false) {
  const panel = document.getElementById('methodologyStudioPanel');
  if (!panel) return;

  // Toggle
  if (panel.style.display !== 'none' && panel.childElementCount) {
    panel.style.display = 'none';
    return;
  }
  panel.style.display = 'block';
  _renderMethodologyStudioPicker();
  if (!_methodologyData && generateNow && !_methBusy) _generateMethodologyDiagram();
}

// The studio (Phase 3 step 9): a plain model; frontend BidExtras.tsx draws the same from it, and methStudioHtml is what
// shows when React is off. The cards, pills and buttons are read by one page-wide listener. The diagram is an SVG built
// by _buildMethodologySvg (the same string is downloaded).
function methStudioModel() {
  const aiRec = _methodologyData?.style || null;
  const chosen = _activeMethodologyStyle || aiRec;
  let output = null;
  if (_methBusy) output = { kind: 'loading' };
  else if (_methError) output = Object.assign({ kind: 'error' }, _methError);
  else if (_methodologyData) {
    const { style, diagram_title, phases } = _methodologyData;
    output = { kind: 'diagram', title: String(diagram_title || 'Delivery Methodology'), svg: _buildMethodologySvg(style, diagram_title, phases || [], _activeVisualStyle) };
  }
  return {
    busy: _methBusy,
    // what a new diagram costs, shown on the Generate button and the framework cards (23 Dec)
    cost: (typeof creditCostText === "function" && creditCostText("methodology")) || "2 credits",
    frameworks: _METH_FRAMEWORKS.map(fw => ({ id: fw.id, label: fw.label, sub: fw.sub, svg: fw.svg, selected: chosen === fw.id, aiPick: aiRec === fw.id })),
    styles: _METH_STYLES.map(vs => ({ id: vs.id, label: vs.label, active: _activeVisualStyle === vs.id })),
    output,
  };
}
function methOutputHtml(o) {
  if (!o) return '';
  if (o.kind === 'loading') return `<div style="padding:24px;text-align:center;color:#64748b;font-size:13px;"><div style="font-size:28px;margin-bottom:8px;">⏳</div>DeepSeek is building your diagram…</div>`;
  if (o.kind === 'error') return `<div style="padding:12px;background:${o.rateLimit ? '#fffbeb' : '#fef2f2'};color:${o.rateLimit ? '#92400e' : '#b91c1c'};border-radius:8px;font-size:12px;display:flex;align-items:center;gap:8px;">${o.rateLimit ? '⏱️' : '❌'} ${esc(o.message)}</div>`;
  return `
    <div style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
      <div style="background:#f8fafc;padding:8px 14px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;">
        <span style="font-size:11px;font-weight:700;color:#374151;">🖼️ ${esc(o.title)}</span>
        <div style="display:flex;gap:6px;">
          <button type="button" id="methExportSvg" style="padding:4px 10px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#374151;font-size:11px;font-weight:600;cursor:pointer;">⬇ SVG</button>
          <button type="button" id="methExportPng" style="padding:4px 10px;border:none;border-radius:6px;background:#1e293b;color:#fff;font-size:11px;font-weight:600;cursor:pointer;">⬇ PNG</button>
        </div>
      </div>
      <div id="methDiagramSvg" style="background:#fff;padding:16px;overflow-x:auto;text-align:center;">${o.svg}</div>
    </div>`;
}
function methStudioHtml(m) {
  const frameworkCards = m.frameworks.map(fw => `<button type="button" class="meth-fw-btn${fw.selected ? ' meth-selected' : ''}" data-fw="${fw.id}" title="${fw.selected ? "The diagram shown" : `Draws this diagram with AI (${esc(m.cost)})`}" style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:14px 6px 12px;border-radius:12px;cursor:pointer;font-family:inherit;border:2px solid ${fw.selected ? '#6366f1' : '#e2e8f0'};background:${fw.selected ? '#f5f3ff' : '#fff'};flex:1;position:relative;transition:border-color 0.15s,background 0.15s;min-height:90px;">
      ${fw.aiPick ? `<span style="position:absolute;top:5px;right:5px;background:#6366f1;color:#fff;font-size:8px;font-weight:800;padding:2px 6px;border-radius:20px;letter-spacing:0.03em;">AI</span>` : ''}
      <span style="display:contents">${fw.svg}</span>
      <span style="font-weight:700;color:${fw.selected ? '#4f46e5' : '#1e293b'};font-size:11px;margin-top:2px;">${esc(fw.label)}</span>
      <span style="color:var(--mute,#64748b);font-size:10px;text-align:center;line-height:1.3;">${esc(fw.sub)}</span>
    </button>`).join('');
  const stylePills = m.styles.map(vs => `<button type="button" class="meth-vs-btn" data-vs="${vs.id}" style="padding:7px 16px;border-radius:20px;cursor:pointer;font-size:11px;font-weight:600;border:1.5px solid ${vs.active ? '#6366f1' : '#e2e8f0'};background:${vs.active ? '#f5f3ff' : '#fff'};color:${vs.active ? '#6366f1' : '#374151'};transition:all 0.15s;white-space:nowrap;">${esc(vs.label)}</button>`).join('');
  return `
    <div style="background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.07);margin-bottom:4px;">
      <div style="padding:16px 20px 0;display:flex;align-items:center;gap:10px;">
        <span style="font-size:18px;">🧩</span>
        <h4 style="margin:0;font-size:15px;font-weight:800;color:#111827;">Methodology Diagram</h4>
        <span style="background:#ede9fe;color:#6d28d9;font-size:10px;font-weight:700;padding:3px 9px;border-radius:20px;border:1px solid #c4b5fd;">AI Studio</span>
      </div>
      <div style="padding:10px 20px 20px;">
        <p style="margin:0 0 16px;font-size:12px;color:#6b7280;">Select a methodology type — DeepSeek will structure the phases and language to match.</p>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px;">${frameworkCards}</div>
        <div style="margin-bottom:18px;">
          <div style="font-size:12px;font-weight:600;color:#6b7280;margin-bottom:10px;">Visual style</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">${stylePills}</div>
        </div>
        <div style="display:flex;align-items:center;gap:14px;">
          <button type="button" id="btnMethGenerate"${m.busy ? ' disabled' : ''} style="display:flex;align-items:center;gap:7px;padding:10px 22px;border:1.5px solid #d1d5db;border-radius:10px;background:#fff;font-size:13px;font-weight:700;color:#111827;cursor:pointer;transition:background 0.15s,border-color 0.15s;">${m.busy ? '⏳ Generating…' : `✨ Generate diagram (${esc(m.cost)})`}</button>
          <span style="font-size:11px;color:var(--mute,#64748b);">Regenerate keeps your methodology type locked, only refreshes content.</span>
        </div>
        <div id="methDiagramOutput" style="margin-top:18px;">${methOutputHtml(m.output)}</div>
      </div>
    </div>`;
}
function _renderMethodologyStudioPicker() {
  const panel = document.getElementById('methodologyStudioPanel');
  if (!panel) return;
  const m = methStudioModel();
  if (!(typeof window.TFDraw === "function" && window.TFDraw("methStudio", panel, m))) panel.innerHTML = methStudioHtml(m);
}
function _methDownload(href, name) {
  const a = document.createElement('a');
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}
document.addEventListener('click', (e) => {
  const t = e.target && e.target.closest ? e.target.closest('#methodologyStudioPanel button') : null;
  if (!t) return;
  if (t.dataset.fw) {
    const current = _activeMethodologyStyle || _methodologyData?.style || null;
    if (current !== t.dataset.fw && !_methBusy) {
      _activeMethodologyStyle = t.dataset.fw;
      _generateMethodologyDiagram();
    }
  } else if (t.dataset.vs) {
    _activeVisualStyle = t.dataset.vs;
    _renderMethodologyStudioPicker();
  } else if (t.id === 'btnMethGenerate') {
    if (!_methBusy) _generateMethodologyDiagram();
  } else if (t.id === 'methExportSvg' && _methodologyData) {
    const { style, diagram_title, phases } = _methodologyData;
    const href = URL.createObjectURL(new Blob([_buildMethodologySvg(style, diagram_title, phases || [], _activeVisualStyle)], { type: 'image/svg+xml' }));
    _methDownload(href, 'methodology_diagram.svg');
    URL.revokeObjectURL(href);
  } else if (t.id === 'methExportPng') {
    const svgEl = document.querySelector('#methDiagramSvg svg');
    if (!svgEl) return;
    const serialized = new XMLSerializer().serializeToString(svgEl);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = svgEl.viewBox.baseVal.width || 800;
      cv.height = svgEl.viewBox.baseVal.height || 300;
      const ctx2 = cv.getContext('2d');
      ctx2.fillStyle = '#ffffff'; ctx2.fillRect(0, 0, cv.width, cv.height);
      ctx2.drawImage(img, 0, 0);
      _methDownload(cv.toDataURL('image/png'), 'methodology_diagram.png');
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(serialized)));
  }
});
function _renderMethodologyDiagramOutput() { _renderMethodologyStudioPicker(); }

// Legacy alias
function _renderMethodologyPanel() { _renderMethodologyStudioPicker(); }

function _buildMethodologySvg(style, title, phases, visualStyle) {
  const n = phases.length || 4;
  // Visual style colour themes
  const themes = {
    corporate: { bg: '#ffffff', bg2: '#f0f4ff', text: '#1e293b', sub: '#475569', palettes: ['#1e3a8a', '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#0ea5e9', '#0891b2', '#0f766e'] },
    bold: { bg: '#ffffff', bg2: '#fff7ed', text: '#1e293b', sub: '#374151', palettes: ['#dc2626', '#ea580c', '#d97706', '#16a34a', '#0891b2', '#7c3aed', '#db2777', '#0f766e'] },
    minimal: { bg: '#ffffff', bg2: '#f8fafc', text: '#1e293b', sub: '#94a3b8', palettes: ['#374151', '#4b5563', '#6b7280', '#9ca3af', '#374151', '#4b5563', '#6b7280', '#9ca3af'] },
    dark: { bg: '#0f172a', bg2: '#1e293b', text: '#f8fafc', sub: '#94a3b8', palettes: ['#6366f1', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#3b82f6'] },
  };
  const theme = themes[visualStyle || 'corporate'] || themes.corporate;
  const palette = theme.palettes;
  const textFill = theme.text;
  const bgFill = theme.bg;

  if (style === 'agile') {
    const cx = 400, cy = 235, r = 155;
    let paths = '';
    phases.forEach((ph, i) => {
      const a1 = (i / n) * Math.PI * 2 - Math.PI / 2, a2 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
      const mid = (a1 + a2) / 2;
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
      const lx = cx + (r + 52) * Math.cos(mid), ly = cy + (r + 52) * Math.sin(mid);
      const c = ph.colour || palette[i % palette.length];
      const lbl = (ph.label || 'Phase').slice(0, 20);
      const icon = ph.icon || '';
      paths += `<path d="M ${cx},${cy} L ${x1},${y1} A ${r},${r} 0 0,1 ${x2},${y2} Z" fill="${c}" opacity="0.85" stroke="#fff" stroke-width="2.5"/>`;
      paths += `<text x="${lx}" y="${ly - 7}" text-anchor="middle" font-family="Inter,sans-serif" font-size="14">${icon}</text>`;
      paths += `<text x="${lx}" y="${ly + 9}" text-anchor="middle" font-family="Inter,sans-serif" font-size="10" font-weight="700" fill="#1e293b">${esc(lbl)}</text>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480" width="800" height="480"><rect width="800" height="480" fill="${bgFill}" rx="12"/><text x="400" y="34" text-anchor="middle" font-family="Inter,sans-serif" font-size="17" font-weight="800" fill="${textFill}">${esc(title)}</text>${paths}<circle cx="${cx}" cy="${cy}" r="52" fill="${bgFill}" stroke="#e2e8f0" stroke-width="2"/><text x="${cx}" y="${cy - 4}" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="800" fill="${palette[0]}">AGILE</text><text x="${cx}" y="${cy + 12}" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" fill="${textFill}">DELIVERY</text></svg>`;
  }

  if (style === 'waterfall') {
    const bw = 110, bh = 48, gap = 7, stepDown = 34;
    const svgW = Math.max(800, n * (bw + gap) + 80), svgH = 100 + n * stepDown + bh + 40;
    const blues = ['#1e3a8a', '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe', '#dbeafe'];
    let boxes = '';
    phases.forEach((ph, i) => {
      const x = 30 + i * (bw + gap), y = 72 + i * stepDown;
      const c = ph.colour || blues[i % blues.length];
      const lbl = (ph.label || 'Phase').slice(0, 16);
      const icon = ph.icon || '';
      boxes += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="7" fill="${c}" stroke="#fff" stroke-width="1.5"/>`;
      boxes += `<text x="${x + bw / 2}" y="${y + 16}" text-anchor="middle" font-family="Inter,sans-serif" font-size="14">${icon}</text>`;
      boxes += `<text x="${x + bw / 2}" y="${y + bh - 10}" text-anchor="middle" font-family="Inter,sans-serif" font-size="10" font-weight="700" fill="#fff">${esc(lbl)}</text>`;
      if (i < n - 1) boxes += `<line x1="${x + bw}" y1="${y + bh / 2}" x2="${x + bw + gap}" y2="${y + stepDown + bh / 2}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4,3"/>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}"><rect width="${svgW}" height="${svgH}" fill="${bgFill}" rx="12"/><text x="${svgW / 2}" y="38" text-anchor="middle" font-family="Inter,sans-serif" font-size="17" font-weight="800" fill="${textFill}">${esc(title)}</text>${boxes}</svg>`;
  }

  // linear / default — horizontal arrow chain
  const bw = Math.max(88, Math.min(140, Math.floor(740 / n) - 12));
  const bh = 82, gap2 = 10, svgW2 = 800, svgH2 = 200;
  const totalW = n * bw + (n - 1) * gap2, startX = (svgW2 - totalW) / 2, y0 = (svgH2 - bh) / 2 + 14;
  let boxes2 = '';
  phases.forEach((ph, i) => {
    const x = startX + i * (bw + gap2);
    const c = ph.colour || palette[i % palette.length];
    const lbl = (ph.label || 'Phase').slice(0, 16);
    const desc = (ph.description || '').slice(0, 22);
    const icon = ph.icon || '▶';
    boxes2 += `<rect x="${x}" y="${y0}" width="${bw}" height="${bh}" rx="10" fill="${c}" stroke="rgba(255,255,255,0.25)" stroke-width="1.5"/>`;
    boxes2 += `<text x="${x + bw / 2}" y="${y0 + 24}" text-anchor="middle" font-family="Inter,sans-serif" font-size="18">${icon}</text>`;
    boxes2 += `<text x="${x + bw / 2}" y="${y0 + 46}" text-anchor="middle" font-family="Inter,sans-serif" font-size="10" font-weight="700" fill="#fff">${esc(lbl)}</text>`;
    if (desc) boxes2 += `<text x="${x + bw / 2}" y="${y0 + 60}" text-anchor="middle" font-family="Inter,sans-serif" font-size="8.5" fill="rgba(255,255,255,0.85)">${esc(desc)}</text>`;
    if (i < n - 1) {
      const nc = phases[i + 1]?.colour || palette[(i + 1) % palette.length];
      boxes2 += `<polygon points="${x + bw},${y0 + bh / 2 - 6} ${x + bw + gap2},${y0 + bh / 2} ${x + bw},${y0 + bh / 2 + 6}" fill="${nc}" opacity="0.75"/>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW2} ${svgH2 + 42}" width="${svgW2}" height="${svgH2 + 42}"><rect width="${svgW2}" height="${svgH2 + 42}" fill="${bgFill}" rx="12"/><text x="${svgW2 / 2}" y="28" text-anchor="middle" font-family="Inter,sans-serif" font-size="17" font-weight="800" fill="${textFill}">${esc(title)}</text>${boxes2}</svg>`;
}



