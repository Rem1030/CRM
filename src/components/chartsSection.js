import { buildAreaPath, buildSmoothPath, escapeHtml, getNiceMax } from '../utils/dom.js';

export function createChartsSectionController(container, onYearFilterChange) {
  const state = {
    analytics: null,
    yearFilter: 'ALL',
    lineRange: 'fullYear',
    lineVisible: { total: true, closed: true, overdue: true },
    lineHover: null,
    barDimension: 'workcenter',
    barVisible: { onTime: true, overdue: true, other: true },
    barHover: null,
    weeklyRange: 'lastMonth',
    weeklyVisible: { intake: true, overdue: true, closed: true },
    weeklyHover: null,
    slaRange: 'fullYear',
    slaVisible: { onTime: true, overdue: true, pct: true },
    slaHover: null,
  };

  function getLineData() {
    const an = state.analytics;
    if (!an) return [];
    if (state.lineRange === 'lastMonth') return an.dailySeries.length > 0 ? an.dailySeries.slice(-30) : an.monthlySeries.slice(-1);
    if (state.lineRange === 'sixMonths') return an.monthlySeries.slice(-6);
    return an.monthlySeries;
  }

  function getWeeklyData() {
    const an = state.analytics;
    if (!an) return [];
    if (state.weeklyRange === 'lastWeek') return an.dailySeries.length > 0 ? an.dailySeries.slice(-7) : an.weeklySeries.slice(-1);
    if (state.weeklyRange === 'lastMonth') return an.weeklySeries.slice(-5);
    if (state.weeklyRange === 'threeMonths') return an.weeklySeries.slice(-13);
    return an.weeklySeries;
  }

  function getSlaData() {
    const an = state.analytics;
    if (!an) return [];
    if (state.slaRange === 'lastMonth') return an.dailySeries.length > 0 ? an.dailySeries.slice(-30) : an.monthlySeries.slice(-1);
    if (state.slaRange === 'sixMonths') return an.monthlySeries.slice(-6);
    return an.monthlySeries;
  }

  function renderMonthlyLineSvg() {
    const data = getLineData();
    if (data.length === 0) return '<div class="flex h-64 items-center justify-center text-xs font-semibold text-zinc-400">No dated records in this scope.</div>';
    const w = 640, h = 285, pad = { top: 24, right: 20, bottom: 38, left: 54 };
    const plotW = w - pad.left - pad.right, plotH = h - pad.top - pad.bottom;
    const peak = data.reduce((m, d) => Math.max(m, state.lineVisible.total ? d.total : 0, state.lineVisible.closed ? d.closed : 0, state.lineVisible.overdue ? d.overdue : 0), 0);
    const maxY = getNiceMax(peak);
    const getX = (i) => (data.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (data.length - 1)) * plotW);
    const getY = (v) => pad.top + plotH - (v / maxY) * plotH;
    const ptsT = data.map((d, i) => ({ x: getX(i), y: getY(d.total) }));
    const ptsC = data.map((d, i) => ({ x: getX(i), y: getY(d.closed) }));
    const ptsO = data.map((d, i) => ({ x: getX(i), y: getY(d.overdue) }));
    const step = Math.max(1, Math.ceil(data.length / 7));

    return `
      <svg id="svg-line-chart" viewBox="0 0 ${w} ${h}" class="lg-line-animate h-68 w-full overflow-visible select-none">
        <defs>
          <linearGradient id="gT" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2563EB" stop-opacity="0.24"/><stop offset="100%" stop-color="#2563EB" stop-opacity="0.01"/></linearGradient>
          <linearGradient id="gC" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0D9488" stop-opacity="0.18"/><stop offset="100%" stop-color="#0D9488" stop-opacity="0.01"/></linearGradient>
          <linearGradient id="gO" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#E11D48" stop-opacity="0.18"/><stop offset="100%" stop-color="#E11D48" stop-opacity="0.01"/></linearGradient>
        </defs>
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = Math.round(maxY * t);
          const y = getY(val);
          return `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="currentColor" ${t > 0 ? 'stroke-dasharray="4 4"' : ''} class="text-zinc-200 dark:text-zinc-800" stroke-width="${t === 0 ? 1.5 : 1}"/>
                  <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="fill-zinc-700 font-mono text-[11px] font-bold dark:fill-zinc-300">${val.toLocaleString()}</text>`;
        }).join('')}
        ${data.length > 1 && state.lineVisible.total ? `<path d="${buildAreaPath(ptsT, pad.top + plotH)}" fill="url(#gT)"/><path d="${buildSmoothPath(ptsT)}" fill="none" stroke="#2563EB" stroke-width="3" stroke-linecap="round"/>` : ''}
        ${data.length > 1 && state.lineVisible.closed ? `<path d="${buildAreaPath(ptsC, pad.top + plotH)}" fill="url(#gC)"/><path d="${buildSmoothPath(ptsC)}" fill="none" stroke="#0D9488" stroke-width="2.5" stroke-linecap="round"/>` : ''}
        ${data.length > 1 && state.lineVisible.overdue ? `<path d="${buildAreaPath(ptsO, pad.top + plotH)}" fill="url(#gO)"/><path d="${buildSmoothPath(ptsO)}" fill="none" stroke="#E11D48" stroke-width="2.5" stroke-linecap="round"/>` : ''}
        ${data.map((d, i) => {
          const cx = getX(i);
          const slotW = Math.max(14, plotW / Math.max(1, data.length));
          const showLbl = i % step === 0 || i === data.length - 1;
          return `
            <g class="ch-line-col cursor-pointer" data-idx="${i}">
              <rect x="${cx - slotW / 2}" y="${pad.top}" width="${slotW}" height="${plotH}" fill="transparent"/>
              ${state.lineVisible.total ? `<circle cx="${cx}" cy="${ptsT[i].y}" r="${state.lineHover === i ? 5.5 : 3}" fill="#2563EB" stroke="#fff" stroke-width="1.5"/>` : ''}
              ${state.lineVisible.closed ? `<circle cx="${cx}" cy="${ptsC[i].y}" r="${state.lineHover === i ? 5 : 2.5}" fill="#0D9488" stroke="#fff" stroke-width="1.5"/>` : ''}
              ${state.lineVisible.overdue ? `<circle cx="${cx}" cy="${ptsO[i].y}" r="${state.lineHover === i ? 5 : 2.5}" fill="#E11D48" stroke="#fff" stroke-width="1.5"/>` : ''}
              ${showLbl ? `<text x="${cx}" y="${h - 10}" text-anchor="middle" class="fill-zinc-700 font-mono text-[10px] font-bold dark:fill-zinc-300">${escapeHtml(d.label)}</text>` : ''}
            </g>`;
        }).join('')}
      </svg>`;
  }

  function renderCategoryBarSvg() {
    const an = state.analytics;
    const data = state.barDimension === 'workcenter' ? an.workCenterBars : state.barDimension === 'priority' ? an.priorityBars : an.ageingBars;
    if (data.length === 0) return '<div class="flex h-64 items-center justify-center text-xs font-semibold text-zinc-400">No grouped data available.</div>';
    const w = 640, h = 285, pad = { top: 24, right: 16, bottom: 52, left: 54 };
    const plotW = w - pad.left - pad.right, plotH = h - pad.top - pad.bottom;
    const peak = data.reduce((m, d) => Math.max(m, (state.barVisible.onTime ? d.onTime : 0) + (state.barVisible.overdue ? d.overdue : 0) + (state.barVisible.other ? d.other : 0)), 0);
    const maxY = getNiceMax(peak);
    const slotW = plotW / data.length;
    const barW = Math.min(36, Math.max(12, slotW * 0.56));

    return `
      <svg id="svg-bar-chart" viewBox="0 0 ${w} ${h}" class="h-68 w-full overflow-visible select-none">
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = Math.round(maxY * t);
          const y = pad.top + plotH - (val / maxY) * plotH;
          return `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="currentColor" ${t > 0 ? 'stroke-dasharray="4 4"' : ''} class="text-zinc-200 dark:text-zinc-800" stroke-width="${t === 0 ? 1.5 : 1}"/>
                  <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="fill-zinc-700 font-mono text-[11px] font-bold dark:fill-zinc-300">${val.toLocaleString()}</text>`;
        }).join('')}
        ${data.map((d, i) => {
          const cx = pad.left + i * slotW + slotW / 2;
          const x = cx - barW / 2;
          const hOn = state.barVisible.onTime ? (d.onTime / maxY) * plotH : 0;
          const hOv = state.barVisible.overdue ? (d.overdue / maxY) * plotH : 0;
          const hOt = state.barVisible.other ? (d.other / maxY) * plotH : 0;
          const yOn = pad.top + plotH - hOn;
          const yOv = yOn - hOv;
          const yOt = yOv - hOt;
          const totalH = hOn + hOv + hOt;
          return `
            <g class="ch-bar-col cursor-pointer" data-idx="${i}">
              <rect x="${cx - slotW / 2}" y="${pad.top}" width="${slotW}" height="${plotH}" fill="transparent"/>
              ${hOn > 0 ? `<rect x="${x}" y="${yOn}" width="${barW}" height="${hOn}" rx="2" fill="#0D9488" class="lg-bar-animate"/>` : ''}
              ${hOv > 0 ? `<rect x="${x}" y="${yOv}" width="${barW}" height="${hOv}" rx="2" fill="#E11D48" class="lg-bar-animate"/>` : ''}
              ${hOt > 0 ? `<rect x="${x}" y="${yOt}" width="${barW}" height="${hOt}" rx="2" fill="#52525B" class="lg-bar-animate"/>` : ''}
              ${totalH > 0 ? `<text x="${cx}" y="${Math.max(14, yOt - 5)}" text-anchor="middle" class="fill-zinc-800 font-mono text-[9.5px] font-bold dark:fill-zinc-200">${(d.onTime + d.overdue + d.other).toLocaleString()}</text>` : ''}
              <text x="${cx}" y="${h - 24}" text-anchor="middle" class="fill-zinc-700 font-mono text-[9.5px] font-bold dark:fill-zinc-300">${escapeHtml(d.name.length > 9 ? `${d.name.slice(0, 8)}…` : d.name)}</text>
            </g>`;
        }).join('')}
      </svg>`;
  }

  function renderWeeklySvg() {
    const data = getWeeklyData();
    if (data.length === 0) return '<div class="flex h-64 items-center justify-center text-xs font-semibold text-zinc-400">No dated records in this range.</div>';
    const w = 640, h = 285, pad = { top: 24, right: 20, bottom: 40, left: 54 };
    const plotW = w - pad.left - pad.right, plotH = h - pad.top - pad.bottom;
    const peak = data.reduce((m, d) => Math.max(m, state.weeklyVisible.intake ? d.total : 0, state.weeklyVisible.overdue ? d.overdue : 0, state.weeklyVisible.closed ? d.closed : 0), 0);
    const maxY = getNiceMax(peak);
    const slotW = plotW / data.length;
    const barW = Math.min(34, Math.max(6, slotW * 0.56));
    const getY = (v) => pad.top + plotH - (v / maxY) * plotH;
    const closedPts = data.map((d, i) => ({ x: pad.left + i * slotW + slotW / 2, y: getY(d.closed) }));
    const step = Math.max(1, Math.ceil(data.length / 7));

    return `
      <svg id="svg-weekly-chart" viewBox="0 0 ${w} ${h}" class="h-68 w-full overflow-visible select-none">
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = Math.round(maxY * t);
          const y = getY(val);
          return `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="currentColor" ${t > 0 ? 'stroke-dasharray="4 4"' : ''} class="text-zinc-200 dark:text-zinc-800" stroke-width="${t === 0 ? 1.5 : 1}"/>
                  <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="fill-zinc-700 font-mono text-[11px] font-bold dark:fill-zinc-300">${val.toLocaleString()}</text>`;
        }).join('')}
        ${data.map((d, i) => {
          const cx = pad.left + i * slotW + slotW / 2;
          const x = cx - barW / 2;
          const hTot = (d.total / maxY) * plotH;
          const hOv = (d.overdue / maxY) * plotH;
          const showLbl = i % step === 0 || i === data.length - 1;
          return `
            <g class="ch-wk-col cursor-pointer" data-idx="${i}">
              <rect x="${cx - slotW / 2}" y="${pad.top}" width="${slotW}" height="${plotH}" fill="transparent"/>
              ${state.weeklyVisible.intake ? `<rect x="${x}" y="${pad.top + plotH - hTot}" width="${barW}" height="${hTot}" rx="3" fill="#0284C7" fill-opacity="0.88" class="lg-bar-animate"/>` : ''}
              ${state.weeklyVisible.overdue ? `<rect x="${x}" y="${pad.top + plotH - hOv}" width="${barW}" height="${hOv}" rx="2" fill="#E11D48" class="lg-bar-animate"/>` : ''}
              ${showLbl ? `<text x="${cx}" y="${h - 10}" text-anchor="middle" class="fill-zinc-700 font-mono text-[10px] font-bold dark:fill-zinc-300">${escapeHtml(d.label)}</text>` : ''}
            </g>`;
        }).join('')}
        ${state.weeklyVisible.closed && data.length > 1 ? `<path d="${buildSmoothPath(closedPts)}" fill="none" stroke="#18181B" stroke-width="2.5" stroke-linecap="round"/>` : ''}
      </svg>`;
  }

  function renderSlaSvg() {
    const data = getSlaData();
    if (data.length === 0) return '<div class="flex h-64 items-center justify-center text-xs font-semibold text-zinc-400">No dated records in this scope.</div>';
    const w = 640, h = 285, pad = { top: 24, right: 44, bottom: 38, left: 54 };
    const plotW = w - pad.left - pad.right, plotH = h - pad.top - pad.bottom;
    const peak = data.reduce((m, d) => Math.max(m, (state.slaVisible.onTime ? d.onTime : 0) + (state.slaVisible.overdue ? d.overdue : 0)), 0);
    const maxVol = getNiceMax(peak);
    const slotW = plotW / data.length;
    const barW = Math.min(28, Math.max(4, slotW * 0.56));
    const pctPts = data.map((d, i) => ({ x: pad.left + i * slotW + slotW / 2, y: pad.top + plotH - (d.slaCompliancePct / 100) * plotH }));
    const step = Math.max(1, Math.ceil(data.length / 7));

    return `
      <svg id="svg-sla-chart" viewBox="0 0 ${w} ${h}" class="h-68 w-full overflow-visible select-none">
        ${[0, 0.5, 1].map((t) => {
          const val = Math.round(maxVol * t);
          const y = pad.top + plotH - t * plotH;
          return `<line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="currentColor" ${t > 0 ? 'stroke-dasharray="4 4"' : ''} class="text-zinc-200 dark:text-zinc-800"/>
                  <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="fill-zinc-700 font-mono text-[11px] font-bold dark:fill-zinc-300">${val.toLocaleString()}</text>
                  <text x="${w - pad.right + 8}" y="${y + 4}" text-anchor="start" class="fill-amber-600 font-mono text-[11px] font-bold dark:fill-amber-400">${Math.round(t * 100)}%</text>`;
        }).join('')}
        ${data.map((d, i) => {
          const cx = pad.left + i * slotW + slotW / 2;
          const x = cx - barW / 2;
          const hOn = state.slaVisible.onTime ? (d.onTime / maxVol) * plotH : 0;
          const hOv = state.slaVisible.overdue ? (d.overdue / maxVol) * plotH : 0;
          const showLbl = i % step === 0 || i === data.length - 1;
          return `
            <g class="ch-sla-col cursor-pointer" data-idx="${i}">
              <rect x="${cx - slotW / 2}" y="${pad.top}" width="${slotW}" height="${plotH}" fill="transparent"/>
              ${hOn > 0 ? `<rect x="${x}" y="${pad.top + plotH - hOn}" width="${barW}" height="${hOn}" rx="2" fill="#10B981" class="lg-bar-animate"/>` : ''}
              ${hOv > 0 ? `<rect x="${x}" y="${pad.top + plotH - hOn - hOv}" width="${barW}" height="${hOv}" rx="2" fill="#F43F5E" class="lg-bar-animate"/>` : ''}
              ${showLbl ? `<text x="${cx}" y="${h - 10}" text-anchor="middle" class="fill-zinc-700 font-mono text-[10px] font-bold dark:fill-zinc-300">${escapeHtml(d.label)}</text>` : ''}
            </g>`;
        }).join('')}
        ${state.slaVisible.pct && data.length > 1 ? `<path d="${buildSmoothPath(pctPts)}" fill="none" stroke="#F59E0B" stroke-width="2.5" stroke-linecap="round"/>` : ''}
      </svg>`;
  }

  function render() {
    const an = state.analytics;
    if (!an) {
      container.innerHTML = '';
      return;
    }

    const lineData = getLineData();
    const wkData = getWeeklyData();
    const slaData = getSlaData();
    const lineHovered = state.lineHover !== null ? lineData[state.lineHover] : null;
    const wkHovered = state.weeklyHover !== null ? wkData[state.weeklyHover] : null;
    const slaHovered = state.slaHover !== null ? slaData[state.slaHover] : null;
    const barData = state.barDimension === 'workcenter' ? an.workCenterBars : state.barDimension === 'priority' ? an.priorityBars : an.ageingBars;
    const barHovered = state.barHover !== null ? barData[state.barHover] : null;

    const lineTotals = lineData.reduce((a, d) => ({ total: a.total + d.total, closed: a.closed + d.closed, overdue: a.overdue + d.overdue }), { total: 0, closed: 0, overdue: 0 });
    const wkTotals = wkData.reduce((a, d) => ({ intake: a.intake + d.total, overdue: a.overdue + d.overdue, closed: a.closed + d.closed }), { intake: 0, overdue: 0, closed: 0 });

    container.innerHTML = `
      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-zinc-200 bg-white px-5 py-3.5 dark:border-zinc-800 dark:bg-zinc-950">
          <div>
            <h2 class="text-base font-bold text-zinc-950 dark:text-white">Visual Operations Analytics</h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400">Exact Excel dates · Click any legend item to toggle series or switch Last Week / Last Month / Full Year</p>
          </div>
          <div class="flex items-center gap-2">
            <label class="text-xs font-bold text-zinc-600 dark:text-zinc-300">Year Scope</label>
            <select id="ch-year-select" class="h-8 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
              ${an.availableYears.map((y) => `<option value="${y}" ${state.yearFilter === y ? 'selected' : ''}>Year ${y}</option>`).join('')}
              <option value="ALL" ${state.yearFilter === 'ALL' ? 'selected' : ''}>All Years (${an.availableYears.length})</option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <!-- Card 1: Intake & Closure Line -->
          <div class="lg-card-hover rounded-2xl border-2 border-zinc-200 bg-white p-5 transition-all hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
            <div class="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h3 class="text-base font-bold text-zinc-950 dark:text-white">Intake &amp; Closure — Line Graph</h3>
                <p id="ch-line-subtitle" class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">${lineData.length} periods · Hover points for details</p>
              </div>
              <div class="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                ${[{ id: 'lastMonth', l: 'Last Month' }, { id: 'sixMonths', l: '6 Months' }, { id: 'fullYear', l: 'Full Year' }].map((t) => `<button type="button" data-line-range="${t.id}" class="ch-line-rng rounded-md px-2.5 py-1 text-xs font-bold ${state.lineRange === t.id ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}">${t.l}</button>`).join('')}
              </div>
            </div>
            <div class="mb-2 flex flex-wrap gap-2 text-xs">
              ${[{ k: 'total', l: 'Total Intake', v: lineTotals.total, c: '#2563EB' }, { k: 'closed', l: 'Closed', v: lineTotals.closed, c: '#0D9488' }, { k: 'overdue', l: 'Overdue', v: lineTotals.overdue, c: '#E11D48' }].map((it) => `
                <button type="button" data-line-leg="${it.k}" class="ch-line-leg inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-bold ${state.lineVisible[it.k] ? 'border-zinc-300 bg-zinc-50 text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white' : 'border-transparent opacity-40'}">
                  <span class="h-2.5 w-2.5 rounded-full" style="background:${it.c}"></span>${it.l} <span class="font-mono">${it.v.toLocaleString()}</span>
                </button>`).join('')}
            </div>
            ${renderMonthlyLineSvg()}
          </div>

          <!-- Card 2: Category Volume & SLA Split Bar -->
          <div class="lg-card-hover rounded-2xl border-2 border-zinc-200 bg-white p-5 transition-all hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
            <div class="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h3 class="text-base font-bold text-zinc-950 dark:text-white">Category SLA Split — Bar Graph</h3>
                <p id="ch-bar-subtitle" class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Top 12 groups stacked by SLA · Hover bars for counts</p>
              </div>
              <div class="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                ${[{ id: 'workcenter', l: 'WorkCtr' }, { id: 'priority', l: 'Priority' }, { id: 'ageing', l: 'Ageing' }].map((t) => `<button type="button" data-bar-dim="${t.id}" class="ch-bar-dim rounded-md px-2.5 py-1 text-xs font-bold ${state.barDimension === t.id ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}">${t.l}</button>`).join('')}
              </div>
            </div>
            <div class="mb-2 flex flex-wrap gap-2 text-xs">
              ${[{ k: 'onTime', l: 'On Time', c: '#0D9488' }, { k: 'overdue', l: 'Overdue', c: '#E11D48' }, { k: 'other', l: 'Open / Other', c: '#52525B' }].map((it) => `
                <button type="button" data-bar-leg="${it.k}" class="ch-bar-leg inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-bold ${state.barVisible[it.k] ? 'border-zinc-300 bg-zinc-50 text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white' : 'border-transparent opacity-40'}">
                  <span class="h-2.5 w-2.5 rounded-sm" style="background:${it.c}"></span>${it.l}
                </button>`).join('')}
            </div>
            ${renderCategoryBarSvg()}
          </div>

          <!-- Card 3: Weekly & Daily Operations (Last Week / Last Month / 3 Months / Full Year) -->
          <div class="lg-card-hover rounded-2xl border-2 border-zinc-200 bg-white p-5 transition-all hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
            <div class="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h3 class="text-base font-bold text-zinc-950 dark:text-white">Operations Volume — Weekly &amp; Daily</h3>
                <p id="ch-wk-subtitle" class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">${wkData.length} periods shown · Hover bars for split</p>
              </div>
              <div class="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                ${[{ id: 'lastWeek', l: 'Last Week' }, { id: 'lastMonth', l: 'Last Month' }, { id: 'threeMonths', l: '3 Months' }, { id: 'fullYear', l: 'Full Year' }].map((t) => `<button type="button" data-wk-range="${t.id}" class="ch-wk-rng rounded-md px-2 py-1 text-xs font-bold ${state.weeklyRange === t.id ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}">${t.l}</button>`).join('')}
              </div>
            </div>
            <div class="mb-2 flex flex-wrap gap-2 text-xs">
              ${[{ k: 'intake', l: 'Intake', v: wkTotals.intake, c: '#0284C7' }, { k: 'overdue', l: 'Overdue', v: wkTotals.overdue, c: '#E11D48' }, { k: 'closed', l: 'Closed Trend', v: wkTotals.closed, c: '#18181B' }].map((it) => `
                <button type="button" data-wk-leg="${it.k}" class="ch-wk-leg inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-bold ${state.weeklyVisible[it.k] ? 'border-zinc-300 bg-zinc-50 text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white' : 'border-transparent opacity-40'}">
                  <span class="h-2.5 w-2.5 rounded-sm" style="background:${it.c}"></span>${it.l} <span class="font-mono">${it.v.toLocaleString()}</span>
                </button>`).join('')}
            </div>
            ${renderWeeklySvg()}
          </div>

          <!-- Card 4: SLA Compliance Rate % -->
          <div class="lg-card-hover rounded-2xl border-2 border-zinc-200 bg-white p-5 transition-all hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
            <div class="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h3 class="text-base font-bold text-zinc-950 dark:text-white">SLA Compliance Rate %</h3>
                <p id="ch-sla-subtitle" class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">On Time vs. Overdue bars with Adherence %</p>
              </div>
              <div class="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                ${[{ id: 'lastMonth', l: 'Last Month' }, { id: 'sixMonths', l: '6 Months' }, { id: 'fullYear', l: 'Full Year' }].map((t) => `<button type="button" data-sla-range="${t.id}" class="ch-sla-rng rounded-md px-2.5 py-1 text-xs font-bold ${state.slaRange === t.id ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}">${t.l}</button>`).join('')}
              </div>
            </div>
            <div class="mb-2 flex flex-wrap gap-2 text-xs">
              ${[{ k: 'onTime', l: 'On Time SLA', c: '#10B981' }, { k: 'overdue', l: 'Overdue SLA', c: '#F43F5E' }, { k: 'pct', l: 'Compliance %', c: '#F59E0B' }].map((it) => `
                <button type="button" data-sla-leg="${it.k}" class="ch-sla-leg inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-bold ${state.slaVisible[it.k] ? 'border-zinc-300 bg-zinc-50 text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white' : 'border-transparent opacity-40'}">
                  <span class="h-2.5 w-2.5 rounded-sm" style="background:${it.c}"></span>${it.l}
                </button>`).join('')}
            </div>
            ${renderSlaSvg()}
          </div>
        </div>
      </section>
    `;

    container.querySelector('#ch-year-select')?.addEventListener('change', (e) => onYearFilterChange(e.target.value));
    container.querySelectorAll('.ch-line-rng').forEach((b) => b.addEventListener('click', () => { state.lineRange = b.dataset.lineRange; state.lineHover = null; render(); }));
    container.querySelectorAll('.ch-line-leg').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.lineLeg; state.lineVisible[k] = !state.lineVisible[k]; render(); }));
    container.querySelectorAll('.ch-bar-dim').forEach((b) => b.addEventListener('click', () => { state.barDimension = b.dataset.barDim; state.barHover = null; render(); }));
    container.querySelectorAll('.ch-bar-leg').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.barLeg; state.barVisible[k] = !state.barVisible[k]; render(); }));
    container.querySelectorAll('.ch-wk-rng').forEach((b) => b.addEventListener('click', () => { state.weeklyRange = b.dataset.wkRange; state.weeklyHover = null; render(); }));
    container.querySelectorAll('.ch-wk-leg').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.wkLeg; state.weeklyVisible[k] = !state.weeklyVisible[k]; render(); }));
    container.querySelectorAll('.ch-sla-rng').forEach((b) => b.addEventListener('click', () => { state.slaRange = b.dataset.slaRange; state.slaHover = null; render(); }));
    container.querySelectorAll('.ch-sla-leg').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.slaLeg; state.slaVisible[k] = !state.slaVisible[k]; render(); }));

    const lineSub = container.querySelector('#ch-line-subtitle');
    container.querySelectorAll('.ch-line-col').forEach((g) => g.addEventListener('mouseenter', () => {
      const d = lineData[Number(g.dataset.idx)];
      if (d && lineSub) lineSub.textContent = `${d.label}: ${d.total.toLocaleString()} total · ${d.closed.toLocaleString()} closed · ${d.overdue.toLocaleString()} overdue`;
    }));
    container.querySelector('#svg-line-chart')?.addEventListener('mouseleave', () => {
      if (lineSub) lineSub.textContent = `${lineData.length} periods · Hover points for details`;
    });

    const barSub = container.querySelector('#ch-bar-subtitle');
    container.querySelectorAll('.ch-bar-col').forEach((g) => g.addEventListener('mouseenter', () => {
      const d = barData[Number(g.dataset.idx)];
      if (d && barSub) barSub.textContent = `${d.name}: ${d.total.toLocaleString()} total (${d.onTime.toLocaleString()} On Time, ${d.overdue.toLocaleString()} Overdue)`;
    }));
    container.querySelector('#svg-bar-chart')?.addEventListener('mouseleave', () => {
      if (barSub) barSub.textContent = 'Top 12 groups stacked by SLA · Hover bars for counts';
    });

    const wkSub = container.querySelector('#ch-wk-subtitle');
    container.querySelectorAll('.ch-wk-col').forEach((g) => g.addEventListener('mouseenter', () => {
      const d = wkData[Number(g.dataset.idx)];
      if (d && wkSub) wkSub.textContent = `${d.label}: ${d.total.toLocaleString()} intake · ${d.closed.toLocaleString()} closed · ${d.overdue.toLocaleString()} overdue`;
    }));
    container.querySelector('#svg-weekly-chart')?.addEventListener('mouseleave', () => {
      if (wkSub) wkSub.textContent = `${wkData.length} periods shown · Hover bars for split`;
    });

    const slaSub = container.querySelector('#ch-sla-subtitle');
    container.querySelectorAll('.ch-sla-col').forEach((g) => g.addEventListener('mouseenter', () => {
      const d = slaData[Number(g.dataset.idx)];
      if (d && slaSub) slaSub.textContent = `${d.label}: ${d.slaCompliancePct}% compliance (${d.onTime.toLocaleString()} On Time, ${d.overdue.toLocaleString()} Overdue)`;
    }));
    container.querySelector('#svg-sla-chart')?.addEventListener('mouseleave', () => {
      if (slaSub) slaSub.textContent = 'On Time vs. Overdue bars with Adherence %';
    });
  }

  return {
    update(analytics, yearFilter) {
      state.analytics = analytics;
      state.yearFilter = yearFilter;
      render();
    },
  };
}
