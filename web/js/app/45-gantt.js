// =============================================================================
//  📊  GANTT CHART  (DeepSeek-generated SVG)
// =============================================================================

let _ganttPhases = [];
let _ganttUnit = 'weeks';
let _ganttSvgStr = '';  // cached SVG string for download
let _ganttTotalUnits = null;
let _ganttDurationStr = '';
let _ganttSubmissionDeadline = '';

async function openGanttPanel() {
  const panel = document.getElementById('ganttPanel');
  if (!panel) return;

  // Toggle off if already showing
  if (_ganttSvgStr && panel.style.display !== 'none') {
    panel.style.display = 'none';
    return;
  }
  panel.style.display = 'block';

  // Re-show cached SVG without another API call
  if (_ganttSvgStr) {
    _renderGanttPanel(_ganttUnit, _ganttPhases, _ganttSvgStr);
    return;
  }

  panel.innerHTML = `
    <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0f766e,#10b981);padding:12px 16px;">
        <h4 style="margin:0;color:#fff;font-size:13px;font-weight:800;">📊 Project Delivery Timeline</h4>
      </div>
      <div style="padding:24px;text-align:center;color:#64748b;font-size:13px;">
        <div style="font-size:28px;margin-bottom:8px;">⏳</div>AI is building your Gantt chart…</div>
    </div>`;

  const tender = _bidRow ? { source: _bidRow.source, resource_id: _bidRow.resource_id, title: _bidRow.title } : {};
  const company = (_lastProposal && _lastProposal.company) || (state && state.company) || '';

  try {
    const res = await fetch('/api/extract-gantt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tender, company })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'Gantt generation failed');
    if (!data.phases || !data.phases.length) throw new Error('AI returned no phases — please try again');
    _ganttPhases = data.phases;
    _ganttUnit = data.unit || 'weeks';
    _ganttTotalUnits = data.total_units || null;
    _ganttDurationStr = data.contract_duration_str || '';
    _ganttSubmissionDeadline = data.submission_deadline || '';
    if (_lastProposal) _lastProposal.gantt = {
      unit: _ganttUnit, phases: _ganttPhases,
      total_units: _ganttTotalUnits,
      contract_duration_str: _ganttDurationStr,
      submission_deadline: _ganttSubmissionDeadline,
    };
    const title = _bidRow ? (_bidRow.title || 'Project Delivery Timeline') : 'Project Delivery Timeline';
    _ganttSvgStr = _buildGanttSvg(_ganttUnit, _ganttPhases, title);
    _renderGanttPanel(_ganttUnit, _ganttPhases, _ganttSvgStr);
  } catch (err) {
    const isRateLimit = /rate.?limit|too many requests/i.test(err.message);
    panel.innerHTML = `
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <div style="background:linear-gradient(135deg,#0f766e,#10b981);padding:12px 16px;">
          <h4 style="margin:0;color:#fff;font-size:13px;font-weight:800;">📊 Project Delivery Timeline</h4>
        </div>
        <div style="padding:14px;background:${isRateLimit ? '#fffbeb' : '#fef2f2'};color:${isRateLimit ? '#92400e' : '#b91c1c'};font-size:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span>${isRateLimit ? '⏱️' : '❌'} ${esc(err.message)}</span>
          <button onclick="_ganttSvgStr='';openGanttPanel()" style="padding:3px 10px;border:1px solid ${isRateLimit ? '#fcd34d' : '#fca5a5'};border-radius:6px;background:#fff;color:${isRateLimit ? '#92400e' : '#b91c1c'};font-size:11px;font-weight:700;cursor:pointer;">Retry</button>
        </div>
      </div>`;
  }
}

function _renderGanttPanel(unit, phases, svgStr) {
  const panel = document.getElementById('ganttPanel');
  if (!panel) return;
  panel.style.display = 'block';

  const ganttCache = _lastProposal?.gantt || {};
  const subDeadline = _ganttSubmissionDeadline || ganttCache.submission_deadline || '';
  const totalUnits = _ganttTotalUnits || ganttCache.total_units || Math.max(...phases.map(p => (p.start || 1) + (p.duration || 1) - 1), 8);
  const startDate = _ganttStartDate(subDeadline, unit, phases);

  _renderGanttTable(unit, phases, startDate, totalUnits, svgStr);
}

function _renderGanttTable(unit, phases, startDate, totalUnits, svgStr) {
  const panel = document.getElementById('ganttPanel');
  if (!panel) return;

  // Compute per-phase date objects for the table
  function phDates(ph) {
    const s = _ganttPhaseDate(startDate, unit, (ph.start || 1) - 1);
    const e = _ganttPhaseDate(startDate, unit, (ph.start || 1) - 1 + (ph.duration || 1));
    return { start: s, end: e };
  }
  function toInputDate(d) {
    return d ? d.toISOString().slice(0, 10) : '';
  }

  const timelineLabel = `${totalUnits} ${unit}`;

  // Role-based owner badge colour palette (matches screenshot)
  const _ownerPalette = {
    pm: { bg: '#dbeafe', text: '#1d4ed8', border: '#93c5fd' },
    team: { bg: '#dcfce7', text: '#15803d', border: '#86efac' },
    analyst: { bg: '#ffedd5', text: '#c2410c', border: '#fdba74' },
    qa: { bg: '#ede9fe', text: '#7c3aed', border: '#c4b5fd' },
    lead: { bg: '#fce7f3', text: '#be185d', border: '#f9a8d4' },
    dev: { bg: '#e0f2fe', text: '#0369a1', border: '#7dd3fc' },
    manager: { bg: '#dbeafe', text: '#1d4ed8', border: '#93c5fd' },
  };
  function _ownerBadgeStyle(assignee) {
    if (!assignee || assignee === '—') return { bg: '#f1f5f9', text: '#94a3b8', border: '#e2e8f0' };
    const key = assignee.toLowerCase().replace(/[^a-z]/g, '');
    for (const [k, v] of Object.entries(_ownerPalette)) {
      if (key.includes(k)) return v;
    }
    // fallback: hash to a palette slot
    const slots = Object.values(_ownerPalette);
    let hash = 0; for (let i = 0; i < assignee.length; i++) hash = (hash * 31 + assignee.charCodeAt(i)) & 0xff;
    return slots[hash % slots.length];
  }

  // Build phase rows HTML
  const rowsHtml = phases.map((ph, idx) => {
    const { start: phS, end: phE } = phDates(ph);
    const barPct = ((ph.start - 1) / totalUnits * 100).toFixed(1);
    const barW = (ph.duration / totalUnits * 100).toFixed(1);
    const colour = ph.colour || '#3b82f6';
    const durLbl = unit === 'months' ? `${ph.duration}mo` : `${ph.duration}wk`;
    const ownerStyle = _ownerBadgeStyle(ph.assignee);
    return `
      <tr data-idx="${idx}" style="border-bottom:1px solid #f1f5f9;">
        <td style="padding:10px 6px;cursor:grab;color:#cbd5e1;font-size:15px;width:24px;user-select:none;">⠿</td>
        <td style="padding:10px 8px;min-width:160px;">
          <div style="font-weight:600;font-size:12px;color:#1e293b;">${esc(ph.label || 'Phase')}</div>
          <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${_fmtShortDate(phS)} — ${_fmtShortDate(phE)}</div>
        </td>
        <td style="padding:10px 8px;">
          <input type="date" class="gantt-start-input" data-idx="${idx}" value="${toInputDate(phS)}"
            style="font-size:11px;border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;width:140px;color:#1e293b;background:#fff;cursor:pointer;">
        </td>
        <td style="padding:10px 8px;">
          <input type="date" class="gantt-end-input" data-idx="${idx}" value="${toInputDate(phE)}"
            style="font-size:11px;border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;width:140px;color:#1e293b;background:#fff;cursor:pointer;">
        </td>
        <td style="padding:10px 8px;">
          <span style="display:inline-block;background:${ownerStyle.bg};color:${ownerStyle.text};font-size:11px;font-weight:700;padding:3px 10px;border-radius:20px;border:1px solid ${ownerStyle.border};white-space:nowrap;">${esc(ph.assignee || '—')}</span>
        </td>
        <td style="padding:10px 8px;min-width:200px;">
          <div style="position:relative;background:#f1f5f9;border-radius:6px;height:28px;overflow:hidden;">
            <div style="position:absolute;left:${barPct}%;width:${barW}%;height:100%;background:${colour};border-radius:6px;display:flex;align-items:center;justify-content:center;min-width:32px;">
              <span style="font-size:10px;font-weight:700;color:#fff;white-space:nowrap;padding:0 6px;">${durLbl}</span>
            </div>
          </div>
        </td>
        <td style="padding:10px 6px;text-align:center;">
          <button class="gantt-del-btn" data-idx="${idx}" style="background:none;border:none;color:#cbd5e1;cursor:pointer;font-size:15px;padding:2px 4px;transition:color 0.15s;" title="Remove phase" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='#cbd5e1'">🗑</button>
        </td>
      </tr>`;
  }).join('');

  panel.innerHTML = `
    <div style="background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.07);">
      <!-- Header -->
      <div style="padding:16px 20px;border-bottom:1px solid #f3f4f6;display:flex;align-items:center;gap:10px;">
        <span style="font-size:18px;">📅</span>
        <h4 style="margin:0;font-size:15px;font-weight:800;color:#111827;">Project Delivery Timeline</h4>
        <span style="background:#dcfce7;color:#166534;font-size:10px;font-weight:700;padding:3px 9px;border-radius:20px;border:1px solid #bbf7d0;">Editable</span>
        <span style="margin-left:2px;font-size:11px;color:#9ca3af;">Edit individual phases without regenerating the full bid</span>
      </div>

      <!-- Toolbar -->
      <div style="padding:12px 20px;border-bottom:1px solid #f3f4f6;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button id="ganttAddPhase" style="padding:7px 14px;border:1.5px solid #d1d5db;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:5px;color:#374151;">+ Add phase</button>
        <button id="ganttAiResuggest" style="padding:7px 14px;border:1.5px solid #d1d5db;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:5px;color:#374151;">↺ AI re-suggest</button>
        <button id="ganttExportSvg" style="padding:7px 14px;border:1.5px solid #d1d5db;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer;color:#374151;display:flex;align-items:center;gap:5px;">↓ SVG</button>
        <button id="ganttExportPng" style="padding:7px 14px;border:1.5px solid #d1d5db;border-radius:8px;background:#fff;font-size:12px;font-weight:600;cursor:pointer;color:#374151;display:flex;align-items:center;gap:5px;">↓ PNG</button>
      </div>

      <!-- Table -->
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-family:Inter,sans-serif;">
          <thead>
            <tr style="background:#f9fafb;border-bottom:1px solid #e5e7eb;">
              <th style="width:28px;"></th>
              <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">Phase</th>
              <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">Start</th>
              <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">End</th>
              <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">Owner</th>
              <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.04em;">Timeline (${esc(timelineLabel)})</th>
              <th style="width:32px;"></th>
            </tr>
          </thead>
          <tbody id="ganttTableBody">${rowsHtml}</tbody>
        </table>
      </div>

      <!-- Save footer -->
      <div style="padding:14px 20px;border-top:1px solid #f3f4f6;display:flex;align-items:center;gap:14px;background:#f9fafb;">
        <button id="ganttSaveChanges" style="padding:10px 22px;border:none;border-radius:9px;background:#111827;color:#fff;font-size:13px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:7px;letter-spacing:0.01em;">💾 Save changes</button>
        <span style="font-size:11px;color:#9ca3af;">Only this Gantt section is saved — rest of bid unchanged.</span>
      </div>
    </div>`;

  // ── Wire buttons ────────────────────────────────────────────────────────────

  // Add phase
  document.getElementById('ganttAddPhase')?.addEventListener('click', () => {
    const lastPh = _ganttPhases[_ganttPhases.length - 1] || { start: 1, duration: 2 };
    const newStart = (lastPh.start || 1) + (lastPh.duration || 2);
    const palette = ['#2563eb', '#0f766e', '#7c3aed', '#d97706', '#dc2626', '#0891b2'];
    _ganttPhases.push({
      id: _ganttPhases.length + 1,
      label: 'New Phase',
      start: newStart,
      duration: 2,
      assignee: '',
      colour: palette[_ganttPhases.length % palette.length],
      is_milestone: false,
    });
    const title = _bidRow ? (_bidRow.title || 'Project Delivery Timeline') : 'Project Delivery Timeline';
    _ganttSvgStr = _buildGanttSvg(_ganttUnit, _ganttPhases, title);
    _renderGanttTable(_ganttUnit, _ganttPhases, startDate, totalUnits, _ganttSvgStr);
  });

  // AI re-suggest
  document.getElementById('ganttAiResuggest')?.addEventListener('click', async () => {
    const btn = document.getElementById('ganttAiResuggest');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating…'; }
    _ganttSvgStr = ''; _ganttPhases = [];
    await openGanttPanel();
  });

  // Delete phase
  panel.querySelectorAll('.gantt-del-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      _ganttPhases.splice(idx, 1);
      // Re-number sequentially
      let pos = 1;
      _ganttPhases.forEach(p => { p.start = pos; pos += p.duration; });
      const title = _bidRow ? (_bidRow.title || 'Project Delivery Timeline') : 'Project Delivery Timeline';
      _ganttSvgStr = _buildGanttSvg(_ganttUnit, _ganttPhases, title);
      _renderGanttTable(_ganttUnit, _ganttPhases, startDate, totalUnits, _ganttSvgStr);
    });
  });

  // Save changes
  document.getElementById('ganttSaveChanges')?.addEventListener('click', async () => {
    const btn = document.getElementById('ganttSaveChanges');
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Saving…'; }
    _autoSaveGantt();
    setTimeout(() => {
      if (btn) { btn.disabled = false; btn.innerHTML = '✅ Saved!'; }
      setTimeout(() => { if (btn) btn.innerHTML = '💾 Save changes'; }, 2000);
    }, 1000);
  });

  // Export SVG
  document.getElementById('ganttExportSvg')?.addEventListener('click', () => {
    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'gantt_chart.svg';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  });

  // Export PNG
  document.getElementById('ganttExportPng')?.addEventListener('click', async () => {
    // Render SVG to canvas for PNG export
    const svgEl = document.createElement('div');
    svgEl.innerHTML = svgStr;
    const svgNode = svgEl.querySelector('svg');
    if (!svgNode) { await showAlert('Generate the chart first to export PNG'); return; }
    const serialized = new XMLSerializer().serializeToString(svgNode);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = svgNode.viewBox.baseVal.width || 900;
      cv.height = svgNode.viewBox.baseVal.height || 400;
      const ctx2 = cv.getContext('2d');
      ctx2.fillStyle = '#ffffff'; ctx2.fillRect(0, 0, cv.width, cv.height);
      ctx2.drawImage(img, 0, 0);
      const a = document.createElement('a'); a.download = 'gantt_chart.png';
      a.href = cv.toDataURL('image/png');
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(serialized)));
  });
}

function _buildGanttSvg(unit, phases, chartTitle) {
  // ── Layout constants ────────────────────────────────────────────────────────
  const LBL_W = 190;   // phase label column width
  const ROW_H = 40;    // height per phase row
  const HDR1_H = 28;    // top header row: year groupings
  const HDR2_H = 24;    // second header row: quarter or month labels
  const HDR3_H = 20;    // third header row: unit numbers (M1, W1...)
  const HDR_H = HDR1_H + HDR2_H + HDR3_H;
  const FOOT_H = 32;
  const PAD = 0;

  // Fixed pixels per unit — ensures bars are always readable
  const PX_PER = unit === 'months' ? 36 : 30;  // px per month / px per week

  // Derive start date
  const subDeadline = _ganttSubmissionDeadline || (_lastProposal?.gantt?.submission_deadline) || '';
  const startDate = _ganttStartDate(subDeadline, unit, phases);

  // Total span = last phase end, minimum 6 units
  const maxEnd = Math.max(...phases.map(p => (p.start || 1) + (p.duration || 1) - 1), 6);
  const endDate = _ganttPhaseDate(startDate, unit, maxEnd);

  const CHART_W = maxEnd * PX_PER;  // width of the bars area (no padding)
  const W = LBL_W + CHART_W;
  const H = HDR_H + phases.length * ROW_H + FOOT_H;
  const palette = ['#2563eb', '#0f766e', '#7c3aed', '#d97706', '#dc2626', '#0891b2', '#ea580c', '#16a34a', '#db2777', '#0284c7'];

  let s = '';

  // ── Background ──────────────────────────────────────────────────────────────
  s += `<rect width="${W}" height="${H}" fill="#ffffff"/>`;

  // ── Header gradient bar (full width) ───────────────────────────────────────
  s += `<defs>
    <linearGradient id="gHdr" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#0f766e"/>
      <stop offset="100%" stop-color="#10b981"/>
    </linearGradient>
    <linearGradient id="gHdr2" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f0fdf4"/>
      <stop offset="100%" stop-color="#dcfce7"/>
    </linearGradient>
  </defs>`;
  s += `<rect width="${W}" height="${HDR_H}" fill="url(#gHdr)"/>`;

  // Title + date range in header
  s += `<text x="${LBL_W / 2}" y="17" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="800" fill="#fff">${esc(chartTitle.slice(0, 30))}</text>`;
  s += `<text x="${LBL_W / 2}" y="${HDR_H - 6}" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" fill="rgba(255,255,255,0.8)">${_fmtDate(startDate)} → ${_fmtDate(endDate)}</text>`;

  // ── Build time axis: group columns by year, then by quarter/month ──────────
  // Collect all column start dates
  const unitCols = [];
  for (let i = 0; i < maxEnd; i++) {
    unitCols.push(_ganttPhaseDate(startDate, unit, i));
  }

  // Year groupings for HDR1
  const yearGroups = {};
  unitCols.forEach((d, i) => {
    const yr = d.getFullYear();
    if (!yearGroups[yr]) yearGroups[yr] = { start: i, count: 0 };
    yearGroups[yr].count++;
  });

  // Draw year labels (HDR1)
  Object.entries(yearGroups).forEach(([yr, g]) => {
    const x1 = LBL_W + g.start * PX_PER;
    const w = g.count * PX_PER;
    s += `<rect x="${x1}" y="0" width="${w}" height="${HDR1_H}" fill="none"/>`;
    s += `<text x="${x1 + w / 2}" y="${HDR1_H - 8}" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" font-weight="800" fill="#fff">${yr}</text>`;
    if (g.start > 0) s += `<line x1="${x1}" y1="0" x2="${x1}" y2="${HDR_H}" stroke="rgba(255,255,255,0.3)" stroke-width="1"/>`;
  });

  // Quarter groupings for HDR2 (months only) or month-of-year for weeks
  if (unit === 'months') {
    const qGroups = {};
    unitCols.forEach((d, i) => {
      const qKey = `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
      if (!qGroups[qKey]) qGroups[qKey] = { label: `Q${Math.floor(d.getMonth() / 3) + 1}`, start: i, count: 0 };
      qGroups[qKey].count++;
    });
    Object.entries(qGroups).forEach(([, g]) => {
      const x1 = LBL_W + g.start * PX_PER;
      const w = g.count * PX_PER;
      s += `<text x="${x1 + w / 2}" y="${HDR1_H + HDR2_H - 7}" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="rgba(255,255,255,0.9)">${g.label}</text>`;
      if (g.start > 0) s += `<line x1="${x1}" y1="${HDR1_H}" x2="${x1}" y2="${HDR_H}" stroke="rgba(255,255,255,0.2)" stroke-width="0.8"/>`;
    });
  } else {
    // Weeks: group by month
    const mGroups = {};
    unitCols.forEach((d, i) => {
      const mKey = `${d.getFullYear()}-${d.getMonth()}`;
      if (!mGroups[mKey]) mGroups[mKey] = { label: d.toLocaleDateString('en-GB', { month: 'short' }), start: i, count: 0 };
      mGroups[mKey].count++;
    });
    Object.entries(mGroups).forEach(([, g]) => {
      const x1 = LBL_W + g.start * PX_PER;
      const w = g.count * PX_PER;
      s += `<text x="${x1 + w / 2}" y="${HDR1_H + HDR2_H - 7}" text-anchor="middle" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="rgba(255,255,255,0.9)">${g.label}</text>`;
      if (g.start > 0) s += `<line x1="${x1}" y1="${HDR1_H}" x2="${x1}" y2="${HDR_H}" stroke="rgba(255,255,255,0.2)" stroke-width="0.8"/>`;
    });
  }

  // Unit column stripes + HDR3 labels
  for (let i = 0; i < maxEnd; i++) {
    const x = LBL_W + i * PX_PER;
    const d = unitCols[i];
    const bg = i % 2 === 0 ? '#f8fafc' : '#f1f5f9';

    // Column stripe (body area only)
    s += `<rect x="${x}" y="${HDR_H}" width="${PX_PER}" height="${H - HDR_H - FOOT_H}" fill="${bg}"/>`;

    // HDR3: unit number + short date
    const unitNum = unit === 'months'
      ? d.toLocaleDateString('en-GB', { month: 'short' })
      : `W${i + 1}`;
    s += `<text x="${x + PX_PER / 2}" y="${HDR_H - 6}" text-anchor="middle" font-family="Inter,sans-serif" font-size="8" fill="rgba(255,255,255,0.85)">${esc(unitNum)}</text>`;

    // Vertical grid line
    if (i > 0) s += `<line x1="${x}" y1="${HDR_H}" x2="${x}" y2="${H - FOOT_H}" stroke="#e2e8f0" stroke-width="0.7"/>`;
  }

  // ── Horizontal dividers ────────────────────────────────────────────────────
  s += `<line x1="0" y1="${HDR_H}" x2="${W}" y2="${HDR_H}" stroke="#0f766e" stroke-width="1.5"/>`;
  s += `<line x1="${LBL_W}" y1="0" x2="${LBL_W}" y2="${H}" stroke="rgba(255,255,255,0.4)" stroke-width="1"/>`;
  s += `<line x1="${LBL_W}" y1="${HDR_H}" x2="${LBL_W}" y2="${H - FOOT_H}" stroke="#cbd5e1" stroke-width="1"/>`;

  // ── Today line ─────────────────────────────────────────────────────────────
  const todayOffset = unit === 'months'
    ? (new Date() - startDate) / (30.44 * 86400000)
    : (new Date() - startDate) / (7 * 86400000);
  if (todayOffset > 0 && todayOffset < maxEnd) {
    const tx = LBL_W + todayOffset * PX_PER;
    s += `<line x1="${tx}" y1="${HDR_H}" x2="${tx}" y2="${H - FOOT_H}" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="4,3"/>`;
    s += `<text x="${tx + 3}" y="${HDR_H + 11}" font-family="Inter,sans-serif" font-size="8" font-weight="700" fill="#ef4444">Today</text>`;
  }

  // ── Phase rows ─────────────────────────────────────────────────────────────
  phases.forEach((ph, idx) => {
    const y = HDR_H + idx * ROW_H;
    const start = Math.max(1, ph.start || 1);
    const dur = Math.max(1, ph.duration || 1);
    const barX = LBL_W + (start - 1) * PX_PER + 2;
    const barW = Math.max(dur * PX_PER - 4, 8);
    const barY = y + 9;
    const barH = ROW_H - 18;
    const colour = ph.colour || palette[idx % palette.length];
    const rowBg = idx % 2 === 0 ? '#ffffff' : '#fafafa';

    // Phase start/end calendar dates
    const phStartD = _ganttPhaseDate(startDate, unit, start - 1);
    const phEndD = _ganttPhaseDate(startDate, unit, start - 1 + dur);
    const dateRange = `${_fmtShortDate(phStartD)} – ${_fmtShortDate(phEndD)}`;
    const lbl = (ph.label || 'Phase').slice(0, 28);

    // Row background (label side)
    s += `<rect x="0" y="${y}" width="${LBL_W}" height="${ROW_H}" fill="${rowBg}"/>`;
    // Row background (chart side)
    s += `<rect x="${LBL_W}" y="${y}" width="${CHART_W}" height="${ROW_H}" fill="${rowBg}" opacity="0"/>`;

    // Phase label
    s += `<text x="8" y="${y + ROW_H / 2 - 2}" font-family="Inter,sans-serif" font-size="10.5" font-weight="600" fill="#1e293b">${esc(lbl)}</text>`;
    // Date range below label
    s += `<text x="8" y="${y + ROW_H / 2 + 10}" font-family="Inter,sans-serif" font-size="8" fill="#94a3b8">${esc(dateRange)}</text>`;

    // Milestone diamond vs. bar
    if (ph.is_milestone) {
      const mx = barX + barW / 2, my = barY + barH / 2;
      s += `<polygon points="${mx},${my - 9} ${mx + 9},${my} ${mx},${my + 9} ${mx - 9},${my}" fill="${colour}" stroke="#fff" stroke-width="1.5"/>`;
      s += `<text x="${mx + 14}" y="${my + 4}" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="${colour}">◆ ${esc((ph.label || '').slice(0, 20))}</text>`;
    } else {
      // Bar fill (translucent bg)
      s += `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="5" fill="${colour}" opacity="0.18"/>`;
      // Solid left accent
      s += `<rect x="${barX}" y="${barY}" width="5" height="${barH}" rx="3" fill="${colour}"/>`;
      // Top line
      s += `<rect x="${barX}" y="${barY}" width="${barW}" height="3" rx="1" fill="${colour}"/>`;
      // Duration label inside bar (if wide enough)
      if (barW > 36) {
        const durLabel = unit === 'months' ? `${dur} mo` : `${dur} wk`;
        s += `<text x="${barX + 10}" y="${barY + barH / 2 + 4}" font-family="Inter,sans-serif" font-size="9" font-weight="700" fill="${colour}">${esc(durLabel)}</text>`;
      }
      // Assignee chip (right-aligned, if wide enough)
      if (ph.assignee && barW > 80) {
        const chip = ph.assignee.slice(0, 16);
        s += `<text x="${barX + barW - 6}" y="${barY + barH / 2 + 4}" text-anchor="end" font-family="Inter,sans-serif" font-size="8" fill="#475569">${esc(chip)}</text>`;
      }
    }

    // Row divider
    s += `<line x1="0" y1="${y + ROW_H}" x2="${W}" y2="${y + ROW_H}" stroke="#e2e8f0" stroke-width="0.7"/>`;
  });

  // ── Footer ─────────────────────────────────────────────────────────────────
  const footY = HDR_H + phases.length * ROW_H;
  s += `<rect x="0" y="${footY}" width="${W}" height="${FOOT_H}" fill="#f8fafc"/>`;
  s += `<line x1="0" y1="${footY}" x2="${W}" y2="${footY}" stroke="#e2e8f0" stroke-width="1"/>`;
  s += `<text x="8" y="${footY + 20}" font-family="Inter,sans-serif" font-size="9" fill="#94a3b8">📊 TenderFlow AI · ${phases.length} phases · ${maxEnd} ${unit} total · Generated ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</text>`;
  if (todayOffset > 0 && todayOffset < maxEnd) {
    s += `<text x="${W - 8}" y="${footY + 20}" text-anchor="end" font-family="Inter,sans-serif" font-size="9" fill="#ef4444">— Today</text>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="font-family:Inter,sans-serif;">${s}</svg>`;
}

// ── Date helpers ──────────────────────────────────────────────────────────────

// Determine the project start date.
// Contract delivery starts ~5 weeks after submission deadline (award period).
// If no deadline known, start from today.
function _ganttStartDate(deadlineStr, unit, phases) {
  if (deadlineStr) {
    const d = _parseFlexDate(deadlineStr);
    if (d) {
      // Add ~5 weeks for award/mobilisation period
      const contractStart = new Date(d.getTime() + 5 * 7 * 86400000);
      return contractStart;
    }
  }
  return new Date(); // default: start today
}

// Get the calendar date at a given unit offset from the start date
function _ganttPhaseDate(startDate, unit, unitOffset) {
  const d = new Date(startDate);
  if (unit === 'months') {
    d.setMonth(d.getMonth() + Math.round(unitOffset));
  } else {
    d.setDate(d.getDate() + Math.round(unitOffset * 7));
  }
  return d;
}

function _fmtDate(d) {
  if (!d) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function _fmtShortDate(d) {
  if (!d) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function _parseFlexDate(str) {
  if (!str) return null;
  // Try YYYY-MM-DD
  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  // Try DD/MM/YYYY or DD-MM-YYYY
  m = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  // Fallback: native parse
  const d = new Date(str);
  return isNaN(d) ? null : d;
}

let _ganttSaveTimer = null;
function _autoSaveGantt() {
  if (_lastProposal) _lastProposal.gantt = { unit: _ganttUnit, phases: _ganttPhases };
  clearTimeout(_ganttSaveTimer);
  _ganttSaveTimer = setTimeout(async () => {
    const tender = _bidRow ? { source: _bidRow.source, resource_id: _bidRow.resource_id, title: _bidRow.title } : {};
    const company = (_lastProposal && _lastProposal.company) || (state && state.company) || '';
    try { await fetch('/api/save-gantt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tender, company, unit: _ganttUnit, phases: _ganttPhases }) }); } catch (e) { }
  }, 1200);
}

