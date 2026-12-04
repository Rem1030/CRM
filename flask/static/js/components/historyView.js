import { fetchBatchAnalytics, fetchBatchDiff } from '../utils/api.js';
import { buildSmoothPath, escapeHtml, getNiceMax } from '../utils/dom.js';
import { svgIcon } from '../utils/icons.js';

function formatDelta(n, suffix = '') {
  if (n > 0) return `+${n.toLocaleString()}${suffix}`;
  if (n < 0) return `${n.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

export function createHistoryViewController(container, callbacks) {
  const state = {
    batches: [],
    activeBatchId: null,
    searchQuery: '',
    selectedGraphBatchId: '',
    graphType: 'line',
    granularity: 'monthly',
    yearFilter: '',
    visibleSeries: { total: true, onTime: true, overdue: true },
    baselineId: '',
    targetId: '',
    diffResult: null,
    diffLoading: false,
    dynamicAnalytics: null,
    dynamicLoading: false,
  };

  let diffKeyLoaded = '';
  let timelineKeyLoaded = '';

  function syncDefaults() {
    const batches = state.batches;
    if (batches.length >= 2) {
      if (!state.targetId || !batches.some((b) => b.id === state.targetId)) state.targetId = batches[0].id;
      if (!state.baselineId || !batches.some((b) => b.id === state.baselineId)) state.baselineId = batches[1].id;
    } else if (batches.length === 1) {
      state.targetId = batches[0].id;
      state.baselineId = batches[0].id;
    } else {
      state.targetId = '';
      state.baselineId = '';
    }
  }

  async function ensureDiffLoaded() {
    if (state.batches.length < 2 || !state.baselineId || !state.targetId) {
      state.diffResult = null;
      diffKeyLoaded = '';
      return;
    }
    const key = `${state.baselineId}::${state.targetId}`;
    if (diffKeyLoaded === key) return;
    diffKeyLoaded = key;
    state.diffLoading = true;
    render();
    try {
      state.diffResult = await fetchBatchDiff(state.baselineId, state.targetId);
    } catch {
      state.diffResult = null;
    } finally {
      state.diffLoading = false;
      render();
    }
  }

  async function ensureTimelineLoaded() {
    const targetBatch =
      state.batches.length === 0
        ? null
        : state.batches.find((b) => b.id === state.selectedGraphBatchId) ||
          state.batches.find((b) => b.id === state.activeBatchId) ||
          state.batches[0];

    if (!targetBatch) {
      state.dynamicAnalytics = null;
      timelineKeyLoaded = '';
      return;
    }
    const reqYear = state.yearFilter || 'ALL';
    const key = `${targetBatch.id}::${reqYear}`;
    if (timelineKeyLoaded === key) return;
    timelineKeyLoaded = key;
    state.dynamicLoading = true;
    render();
    try {
      const an = await fetchBatchAnalytics(targetBatch.id, reqYear);
      if (!state.yearFilter && an.availableYears?.length > 0) {
        const latestYr = an.availableYears[0];
        state.yearFilter = latestYr;
        timelineKeyLoaded = `${targetBatch.id}::${latestYr}`;
        state.dynamicAnalytics = await fetchBatchAnalytics(targetBatch.id, latestYr);
      } else {
        state.dynamicAnalytics = an;
      }
    } catch {
      state.dynamicAnalytics = null;
    } finally {
      state.dynamicLoading = false;
      render();
    }
  }

  function render() {
    syncDefaults();
    const batches = state.batches;
    const q = state.searchQuery.trim().toLowerCase();
    const visibleBatches = q
      ? batches.filter(
          (b) =>
            b.fileName.toLowerCase().includes(q) ||
            b.sheetName.toLowerCase().includes(q) ||
            String(b.rowCount).includes(q),
        )
      : batches;

    const now = Date.now();
    const dayMs = 86400 * 1000;
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayBatches = batches.filter((b) => b.uploadedAt.slice(0, 10) === todayStr);
    const weekBatches = batches.filter((b) => now - new Date(b.uploadedAt).getTime() <= 7 * dayMs);
    const monthBatches = batches.filter((b) => now - new Date(b.uploadedAt).getTime() <= 30 * dayMs);
    const sumRows = (arr) => arr.reduce((s, b) => s + b.rowCount, 0);

    const diffResult = state.diffResult;

    const staticSummaries = batches.slice(0, 8).map((b) => ({
      id: b.id,
      name: b.fileName.replace(/\.[^.]+$/, ''),
      date: new Date(b.uploadedAt).toLocaleDateString(),
      total: b.summary?.totalRows ?? b.rowCount,
      onTime: b.summary?.onTimeCount ?? 0,
      overdue: b.summary?.overdueCount ?? 0,
    }));

    const targetBatch =
      batches.length === 0
        ? null
        : batches.find((b) => b.id === state.selectedGraphBatchId) ||
          batches.find((b) => b.id === state.activeBatchId) ||
          batches[0];

    const dynamicAnalytics = state.dynamicAnalytics;
    const years = dynamicAnalytics?.availableYears || [];
    const effectiveYear =
      state.yearFilter && (state.yearFilter === 'ALL' || years.includes(state.yearFilter))
        ? state.yearFilter
        : years[0] || 'ALL';

    const seriesData = !dynamicAnalytics
      ? []
      : state.granularity === 'lastWeek'
        ? dynamicAnalytics.dailySeries.length > 0
          ? dynamicAnalytics.dailySeries.slice(-7)
          : dynamicAnalytics.weeklySeries.slice(-1)
        : state.granularity === 'lastMonth'
          ? dynamicAnalytics.weeklySeries.slice(-5)
          : dynamicAnalytics.monthlySeries;

    const width = 620;
    const height = 260;
    const pad = { top: 24, right: 20, bottom: 38, left: 54 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const staticMaxY = getNiceMax(staticSummaries.reduce((m, s) => Math.max(m, s.total), 0));
    const dynPeak = seriesData.reduce(
      (m, d) =>
        Math.max(
          m,
          state.visibleSeries.total ? d.total : 0,
          state.visibleSeries.onTime ? d.onTime : 0,
          state.visibleSeries.overdue ? d.overdue : 0,
        ),
      0,
    );
    const dynMaxY = getNiceMax(dynPeak);
    const labelStep = Math.max(1, Math.ceil(seriesData.length / 7));

    container.innerHTML = `
      <div class="lg-animate-in space-y-6">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Batch Upload History &amp; Report Exports
          </h1>
          <p class="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Review uploaded Excel files, compare two batches side by side, print PDF reports, convert to Excel, and inspect trend graphs.
          </p>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          ${[
            { title: 'Uploaded Today', count: todayBatches.length, rows: sumRows(todayBatches) },
            { title: 'Past 7 Days', count: weekBatches.length, rows: sumRows(weekBatches) },
            { title: 'Past 30 Days', count: monthBatches.length, rows: sumRows(monthBatches) },
          ]
            .map(
              (k) => `
              <div class="lg-card-hover rounded-xl border-2 border-zinc-200 bg-white p-5 hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
                <div class="text-xs font-semibold text-zinc-500 dark:text-zinc-400">${k.title}</div>
                <div class="mt-1 font-mono text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">${k.count}</div>
                <div class="mt-1 font-mono text-xs font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">${k.rows.toLocaleString()} total rows</div>
              </div>`,
            )
            .join('')}
        </div>

        <section class="rounded-xl border-2 border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
            <div class="flex items-center gap-2.5">
              <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                ${svgIcon('git-compare', 'h-4 w-4')}
              </div>
              <div>
                <h2 class="text-base font-bold text-zinc-950 dark:text-white">Batch-to-Batch Diff Comparison</h2>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">Compare two uploaded workbooks side by side to track added notifications, closures, and SLA changes</p>
              </div>
            </div>

            ${
              batches.length >= 2
                ? `
              <div class="flex flex-wrap items-center gap-2">
                <div class="flex items-center gap-1.5">
                  <span class="text-[11px] font-bold uppercase text-zinc-500">Before</span>
                  <select id="hv-base-select" class="h-8 max-w-[200px] rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                    ${batches.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === state.baselineId ? 'selected' : ''}>${escapeHtml(b.fileName)} (${b.rowCount.toLocaleString()})</option>`).join('')}
                  </select>
                </div>
                <button type="button" id="hv-swap-btn" title="Swap Baseline and Target"
                  class="lg-transition inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
                  ${svgIcon('arrow-left-right', 'h-3.5 w-3.5')}
                </button>
                <div class="flex items-center gap-1.5">
                  <span class="text-[11px] font-bold uppercase text-zinc-500">After</span>
                  <select id="hv-targ-select" class="h-8 max-w-[200px] rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                    ${batches.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === state.targetId ? 'selected' : ''}>${escapeHtml(b.fileName)} (${b.rowCount.toLocaleString()})</option>`).join('')}
                  </select>
                </div>
              </div>`
                : ''
            }
          </div>

          ${
            batches.length < 2
              ? `<div class="py-8 text-center text-xs font-medium text-zinc-500 dark:text-zinc-400">Upload at least 2 Excel or CSV workbooks to run side-by-side Batch-to-Batch Diff Comparisons.</div>`
              : state.diffLoading || !diffResult
                ? `<div class="py-8 text-center text-xs font-medium text-zinc-500 dark:text-zinc-400">Calculating batch diff comparison...</div>`
                : `
            <div class="mt-4 space-y-4">
              <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
                ${[
                  { label: 'Total Items', before: diffResult.baselineTotal.toLocaleString(), after: diffResult.targetTotal.toLocaleString(), delta: formatDelta(diffResult.deltaTotal), positiveIsGood: null, rawDelta: diffResult.deltaTotal },
                  { label: 'Closed Orders', before: diffResult.baselineClosed.toLocaleString(), after: diffResult.targetClosed.toLocaleString(), delta: formatDelta(diffResult.deltaClosed), positiveIsGood: true, rawDelta: diffResult.deltaClosed },
                  { label: 'Open Backlog', before: diffResult.baselineOpen.toLocaleString(), after: diffResult.targetOpen.toLocaleString(), delta: formatDelta(diffResult.deltaOpen), positiveIsGood: false, rawDelta: diffResult.deltaOpen },
                  { label: 'Overdue SLA', before: diffResult.baselineOverdue.toLocaleString(), after: diffResult.targetOverdue.toLocaleString(), delta: formatDelta(diffResult.deltaOverdue), positiveIsGood: false, rawDelta: diffResult.deltaOverdue },
                  { label: 'SLA Compliance', before: `${diffResult.baselineCompliancePct}%`, after: `${diffResult.targetCompliancePct}%`, delta: formatDelta(diffResult.deltaCompliancePct, '%'), positiveIsGood: true, rawDelta: diffResult.deltaCompliancePct },
                ]
                  .map((card) => {
                    const isGood =
                      card.positiveIsGood === null || card.rawDelta === 0
                        ? null
                        : card.positiveIsGood
                          ? card.rawDelta > 0
                          : card.rawDelta < 0;
                    const deltaColor =
                      isGood === null ? 'text-zinc-600 dark:text-zinc-400' : isGood ? 'text-teal-600 dark:text-teal-400' : 'text-rose-600 dark:text-rose-400';
                    return `
                    <div class="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                      <div class="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">${card.label}</div>
                      <div class="mt-1 flex items-baseline justify-between gap-2">
                        <span class="font-mono text-lg font-bold tabular-nums text-zinc-950 dark:text-white">${card.after}</span>
                        <span class="font-mono text-xs font-bold tabular-nums ${deltaColor}">${card.delta}</span>
                      </div>
                      <div class="mt-1 font-mono text-[10.5px] text-zinc-500 dark:text-zinc-400">Before: ${card.before}</div>
                    </div>`;
                  })
                  .join('')}
              </div>

              ${
                diffResult.hasNotificationIds
                  ? `
                <div class="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-900/40">
                  <div><div class="text-[11px] font-semibold text-zinc-500">Newly Added Notifications</div><div class="font-mono text-base font-bold tabular-nums text-blue-600 dark:text-blue-400">+${diffResult.addedNotifications.toLocaleString()}</div></div>
                  <div><div class="text-[11px] font-semibold text-zinc-500">Newly Closed Since Before</div><div class="font-mono text-base font-bold tabular-nums text-teal-600 dark:text-teal-400">${diffResult.newlyClosedCount.toLocaleString()}</div></div>
                  <div><div class="text-[11px] font-semibold text-zinc-500">Newly Flagged Overdue</div><div class="font-mono text-base font-bold tabular-nums text-rose-600 dark:text-rose-400">${diffResult.newlyOverdueCount.toLocaleString()}</div></div>
                  <div><div class="text-[11px] font-semibold text-zinc-500">Removed / Archived</div><div class="font-mono text-base font-bold tabular-nums text-zinc-700 dark:text-zinc-300">${diffResult.removedNotifications.toLocaleString()}</div></div>
                </div>`
                  : ''
              }

              ${
                diffResult.workCenterDiffs.length > 0
                  ? `
                <div class="lg-scrollbar overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table class="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr class="border-b border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                        <th class="px-4 py-2.5 font-bold">Main WorkCtr</th>
                        <th class="px-4 py-2.5 text-right font-bold">Before Rows</th>
                        <th class="px-4 py-2.5 text-right font-bold">After Rows</th>
                        <th class="px-4 py-2.5 text-right font-bold">Volume Δ</th>
                        <th class="px-4 py-2.5 text-right font-bold">Before Overdue</th>
                        <th class="px-4 py-2.5 text-right font-bold">After Overdue</th>
                        <th class="px-4 py-2.5 text-right font-bold">SLA Compliance Shift</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-zinc-100 font-mono tabular-nums dark:divide-zinc-800">
                      ${diffResult.workCenterDiffs
                        .map(
                          (row) => `
                        <tr class="lg-transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60">
                          <td class="px-4 py-2 font-sans font-bold text-zinc-950 dark:text-white">${escapeHtml(row.name)}</td>
                          <td class="px-4 py-2 text-right text-zinc-600 dark:text-zinc-400">${row.baselineTotal.toLocaleString()}</td>
                          <td class="px-4 py-2 text-right font-bold text-zinc-950 dark:text-white">${row.targetTotal.toLocaleString()}</td>
                          <td class="px-4 py-2 text-right font-bold text-zinc-700 dark:text-zinc-300">${formatDelta(row.deltaTotal)}</td>
                          <td class="px-4 py-2 text-right text-zinc-600 dark:text-zinc-400">${row.baselineOverdue.toLocaleString()}</td>
                          <td class="px-4 py-2 text-right font-bold text-rose-600 dark:text-rose-400">${row.targetOverdue.toLocaleString()}</td>
                          <td class="px-4 py-2 text-right font-bold ${row.deltaCompliancePct > 0 ? 'text-teal-600 dark:text-teal-400' : row.deltaCompliancePct < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500'}">
                            ${row.targetCompliancePct}% (${formatDelta(row.deltaCompliancePct, '%')})
                          </td>
                        </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
                  : ''
              }
            </div>`
          }
        </section>

        <div class="overflow-hidden rounded-xl border-2 border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
          <div class="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
            <h2 class="text-base font-bold text-zinc-950 dark:text-white">Stored Excel &amp; CSV Batches (${visibleBatches.length})</h2>
          </div>

          <div class="lg-scrollbar overflow-x-auto">
            <table class="w-full border-collapse text-left text-xs">
              <thead>
                <tr class="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                  <th class="px-4 py-3 font-bold">File Name</th>
                  <th class="px-4 py-3 font-bold">Sheet</th>
                  <th class="px-4 py-3 text-right font-bold">Rows</th>
                  <th class="px-4 py-3 text-right font-bold">Cols</th>
                  <th class="px-4 py-3 font-bold">Uploaded At</th>
                  <th class="px-4 py-3 text-right font-bold">Report Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-zinc-100 dark:divide-zinc-800">
                ${
                  visibleBatches.length === 0
                    ? `<tr><td colspan="6" class="px-5 py-10 text-center text-zinc-500 dark:text-zinc-400">${q ? `No batches matched "${escapeHtml(state.searchQuery)}".` : 'No Excel files uploaded yet. Upload a workbook in Workspace to view history and generate reports.'}</td></tr>`
                    : visibleBatches
                        .map((b) => {
                          const isActive = b.id === state.activeBatchId;
                          return `
                          <tr class="lg-transition hover:bg-zinc-50 dark:hover:bg-zinc-900/70 ${isActive ? 'bg-zinc-100/70 dark:bg-zinc-900' : ''}">
                            <td class="px-4 py-3 font-semibold text-zinc-950 dark:text-white">
                              <div class="flex items-center gap-2">
                                <span>${escapeHtml(b.fileName)}</span>
                                ${isActive ? '<span class="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">Active</span>' : ''}
                              </div>
                            </td>
                            <td class="px-4 py-3 text-zinc-600 dark:text-zinc-300">${escapeHtml(b.sheetName)}</td>
                            <td class="px-4 py-3 text-right font-mono font-bold tabular-nums text-zinc-950 dark:text-white">${b.rowCount.toLocaleString()}</td>
                            <td class="px-4 py-3 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">${b.columnCount}</td>
                            <td class="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">${escapeHtml(new Date(b.uploadedAt).toLocaleString())}</td>
                            <td class="px-4 py-3">
                              <div class="flex items-center justify-end gap-2">
                                <button type="button" data-open-id="${escapeHtml(b.id)}" class="hv-open lg-transition inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800">
                                  ${svgIcon('arrow-up-right', 'h-3.5 w-3.5')} Open
                                </button>
                                <button type="button" data-pdf-id="${escapeHtml(b.id)}" class="hv-pdf lg-transition inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-900 hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800">
                                  ${svgIcon('printer', 'h-3.5 w-3.5')} Print PDF
                                </button>
                                <button type="button" data-xl-id="${escapeHtml(b.id)}" class="hv-xl lg-transition inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-950 px-2.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
                                  ${svgIcon('file-spreadsheet', 'h-3.5 w-3.5')} Convert to Excel Report
                                </button>
                                <button type="button" data-del-id="${escapeHtml(b.id)}" title="Delete batch" class="hv-del lg-transition inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40">
                                  ${svgIcon('trash', 'h-3.5 w-3.5')}
                                </button>
                              </div>
                            </td>
                          </tr>`;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>

        ${
          batches.length > 0
            ? `
          <div class="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div class="lg-card-hover rounded-2xl border-2 border-zinc-200 bg-white p-5 transition-all duration-200 hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
              <div class="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
                <div>
                  <h3 class="text-base font-bold text-zinc-950 dark:text-white">Uploaded Reports Comparison — Static Bar Graph</h3>
                  <p id="hv-static-sub" class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Side-by-side volume and SLA totals across submitted Excel files</p>
                </div>
                <div class="flex items-center gap-2 text-xs font-bold">
                  <span class="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"><span class="h-2.5 w-2.5 rounded-xs bg-blue-600"></span> Total</span>
                  <span class="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"><span class="h-2.5 w-2.5 rounded-xs bg-teal-600"></span> On Time</span>
                  <span class="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"><span class="h-2.5 w-2.5 rounded-xs bg-rose-600"></span> Overdue</span>
                </div>
              </div>

              <svg id="hv-static-svg" viewBox="0 0 ${width} ${height}" class="h-60 w-full overflow-visible select-none">
                ${[0, 0.25, 0.5, 0.75, 1]
                  .map((t) => {
                    const v = Math.round(staticMaxY * t);
                    const y = pad.top + plotH - (v / staticMaxY) * plotH;
                    return `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="currentColor" ${t > 0 ? 'stroke-dasharray="4 4"' : ''} stroke-width="${t === 0 ? 1.5 : 1}" class="text-zinc-200 dark:text-zinc-800"/>
                            <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="fill-zinc-700 font-mono text-[11px] font-bold dark:fill-zinc-300">${v.toLocaleString()}</text>`;
                  })
                  .join('')}
                ${staticSummaries
                  .map((s, i) => {
                    const slotW = plotW / Math.max(1, staticSummaries.length);
                    const groupW = Math.min(54, slotW * 0.7);
                    const subW = Math.max(6, (groupW - 6) / 3);
                    const startX = pad.left + i * slotW + (slotW - groupW) / 2;
                    const bars = [
                      { val: s.total, color: '#2563EB' },
                      { val: s.onTime, color: '#0D9488' },
                      { val: s.overdue, color: '#E11D48' },
                    ];
                    return `<g class="hv-static-col cursor-pointer" data-idx="${i}">
                      ${bars
                        .map((b, bi) => {
                          const bh = (b.val / staticMaxY) * plotH;
                          return `<rect x="${startX + bi * (subW + 3)}" y="${pad.top + plotH - bh}" width="${subW}" height="${Math.max(1, bh)}" fill="${b.color}" rx="3" class="lg-bar-animate"/>`;
                        })
                        .join('')}
                      <text x="${pad.left + i * slotW + slotW / 2}" y="${height - 14}" text-anchor="middle" class="fill-zinc-700 text-[10.5px] font-bold dark:fill-zinc-300">${escapeHtml(s.name.length > 12 ? `${s.name.slice(0, 11)}…` : s.name)}</text>
                    </g>`;
                  })
                  .join('')}
              </svg>
            </div>

            <div class="lg-card-hover rounded-2xl border-2 border-zinc-200 bg-white p-5 transition-all duration-200 hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-500">
              <div class="mb-3 flex flex-wrap items-start justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
                <div>
                  <h3 class="text-base font-bold text-zinc-950 dark:text-white">Report Timeline — Dynamic ${state.graphType === 'line' ? 'Line' : 'Bar'} Graph</h3>
                  <p id="hv-dyn-sub" class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Exact dates from ${escapeHtml(targetBatch?.fileName || 'selected report')}</p>
                </div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <select id="hv-dyn-batch" class="max-w-[140px] rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs font-bold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                    ${batches.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === targetBatch?.id ? 'selected' : ''}>${escapeHtml(b.fileName)}</option>`).join('')}
                  </select>
                  ${
                    years.length > 0
                      ? `<select id="hv-dyn-year" class="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs font-bold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
                          ${years.map((y) => `<option value="${y}" ${y === effectiveYear ? 'selected' : ''}>Year ${y}</option>`).join('')}
                        </select>`
                      : ''
                  }
                  <div class="flex rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                    ${['line', 'bar'].map((t) => `<button type="button" data-gtype="${t}" class="hv-gtype rounded px-2 py-0.5 text-[11px] font-bold ${state.graphType === t ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'text-zinc-500 dark:text-zinc-400'}">${t === 'line' ? 'Line' : 'Bar'}</button>`).join('')}
                  </div>
                  <div class="flex rounded-md border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                    ${[
                      { id: 'lastWeek', label: 'Last Week' },
                      { id: 'lastMonth', label: 'Last Month' },
                      { id: 'monthly', label: 'Full Year' },
                    ]
                      .map((g) => `<button type="button" data-gran="${g.id}" class="hv-gran rounded px-2 py-0.5 text-[11px] font-bold ${state.granularity === g.id ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'text-zinc-500 dark:text-zinc-400'}">${g.label}</button>`)
                      .join('')}
                  </div>
                </div>
              </div>

              <div class="mb-3 flex flex-wrap items-center gap-2 text-xs">
                ${[
                  { key: 'total', label: 'Total', color: '#2563EB' },
                  { key: 'onTime', label: 'On Time', color: '#0D9488' },
                  { key: 'overdue', label: 'Overdue', color: '#E11D48' },
                ]
                  .map(
                    (item) => `
                  <button type="button" data-series="${item.key}" class="hv-leg lg-transition inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-bold ${state.visibleSeries[item.key] ? 'border-zinc-300 bg-zinc-50 text-zinc-950 hover:border-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white' : 'border-transparent text-zinc-400 opacity-45'}">
                    <span class="h-2.5 w-2.5 rounded-full" style="background:${item.color}"></span>${item.label}
                  </button>`,
                  )
                  .join('')}
              </div>

              ${
                state.dynamicLoading
                  ? `<div class="flex h-52 items-center justify-center text-xs font-semibold text-zinc-400">Loading timeline chart...</div>`
                  : seriesData.length === 0
                    ? `<div class="flex h-52 items-center justify-center text-xs font-semibold text-zinc-400">No dated records found for this scope.</div>`
                    : `<svg id="hv-dyn-svg" viewBox="0 0 ${width} ${height}" class="lg-line-animate h-56 w-full overflow-visible select-none">
                        ${[0, 0.25, 0.5, 0.75, 1]
                          .map((t) => {
                            const v = Math.round(dynMaxY * t);
                            const y = pad.top + plotH - (v / dynMaxY) * plotH;
                            return `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="currentColor" ${t > 0 ? 'stroke-dasharray="4 4"' : ''} stroke-width="${t === 0 ? 1.5 : 1}" class="text-zinc-200 dark:text-zinc-800"/>
                                    <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="fill-zinc-700 font-mono text-[11px] font-bold dark:fill-zinc-300">${v.toLocaleString()}</text>`;
                          })
                          .join('')}
                        ${
                          state.graphType === 'line'
                            ? `
                              ${seriesData.length > 1 && state.visibleSeries.total ? `<path d="${buildSmoothPath(seriesData.map((d, i) => ({ x: pad.left + (i / Math.max(1, seriesData.length - 1)) * plotW, y: pad.top + plotH - (d.total / dynMaxY) * plotH })))}" fill="none" stroke="#2563EB" stroke-width="3"/>` : ''}
                              ${seriesData.length > 1 && state.visibleSeries.onTime ? `<path d="${buildSmoothPath(seriesData.map((d, i) => ({ x: pad.left + (i / Math.max(1, seriesData.length - 1)) * plotW, y: pad.top + plotH - (d.onTime / dynMaxY) * plotH })))}" fill="none" stroke="#0D9488" stroke-width="2.25"/>` : ''}
                              ${seriesData.length > 1 && state.visibleSeries.overdue ? `<path d="${buildSmoothPath(seriesData.map((d, i) => ({ x: pad.left + (i / Math.max(1, seriesData.length - 1)) * plotW, y: pad.top + plotH - (d.overdue / dynMaxY) * plotH })))}" fill="none" stroke="#E11D48" stroke-width="2.25"/>` : ''}
                              ${seriesData
                                .map((d, i) => {
                                  const cx = seriesData.length <= 1 ? pad.left + plotW / 2 : pad.left + (i / (seriesData.length - 1)) * plotW;
                                  const showLabel = i % labelStep === 0 || i === seriesData.length - 1;
                                  return `<g class="hv-dyn-col cursor-pointer" data-idx="${i}">
                                    ${showLabel ? `<text x="${cx}" y="${height - 14}" text-anchor="middle" class="fill-zinc-700 font-mono text-[10.5px] font-bold dark:fill-zinc-300">${escapeHtml(d.label)}</text>` : ''}
                                    ${state.visibleSeries.total ? `<circle cx="${cx}" cy="${pad.top + plotH - (d.total / dynMaxY) * plotH}" r="3.25" fill="#2563EB" stroke="#fff" stroke-width="1.5"/>` : ''}
                                    <rect x="${cx - plotW / Math.max(2, seriesData.length * 2)}" y="${pad.top}" width="${plotW / Math.max(1, seriesData.length)}" height="${plotH}" fill="transparent"/>
                                  </g>`;
                                })
                                .join('')}
                            `
                            : seriesData
                                .map((d, i) => {
                                  const slotW = plotW / seriesData.length;
                                  const barW = Math.max(6, Math.min(28, slotW * 0.6));
                                  const x = pad.left + i * slotW + (slotW - barW) / 2;
                                  const hTot = (d.total / dynMaxY) * plotH;
                                  const hOv = (d.overdue / dynMaxY) * plotH;
                                  const showLabel = i % labelStep === 0 || i === seriesData.length - 1;
                                  return `<g class="hv-dyn-col cursor-pointer" data-idx="${i}">
                                    ${state.visibleSeries.total ? `<rect x="${x}" y="${pad.top + plotH - hTot}" width="${barW}" height="${Math.max(1, hTot)}" fill="#2563EB" rx="3" class="lg-bar-animate"/>` : ''}
                                    ${state.visibleSeries.overdue ? `<rect x="${x}" y="${pad.top + plotH - hOv}" width="${barW}" height="${Math.max(1, hOv)}" fill="#E11D48" rx="2" class="lg-bar-animate"/>` : ''}
                                    ${showLabel ? `<text x="${x + barW / 2}" y="${height - 14}" text-anchor="middle" class="fill-zinc-700 font-mono text-[10.5px] font-bold dark:fill-zinc-300">${escapeHtml(d.label)}</text>` : ''}
                                  </g>`;
                                })
                                .join('')
                        }
                      </svg>`
              }
            </div>
          </div>`
            : ''
        }
      </div>
    `;

    container.querySelector('#hv-base-select')?.addEventListener('change', (e) => { state.baselineId = e.target.value; diffKeyLoaded = ''; ensureDiffLoaded(); });
    container.querySelector('#hv-targ-select')?.addEventListener('change', (e) => { state.targetId = e.target.value; diffKeyLoaded = ''; ensureDiffLoaded(); });
    container.querySelector('#hv-swap-btn')?.addEventListener('click', () => {
      const prev = state.baselineId;
      state.baselineId = state.targetId;
      state.targetId = prev;
      diffKeyLoaded = '';
      ensureDiffLoaded();
    });

    container.querySelectorAll('.hv-open').forEach((btn) => btn.addEventListener('click', () => callbacks.onOpenBatch(btn.dataset.openId)));
    container.querySelectorAll('.hv-pdf').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = batches.find((x) => x.id === btn.dataset.pdfId);
        if (b) callbacks.onPrintPdf(b);
      });
    });
    container.querySelectorAll('.hv-xl').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = batches.find((x) => x.id === btn.dataset.xlId);
        if (b) callbacks.onExportExcel(b);
      });
    });
    container.querySelectorAll('.hv-del').forEach((btn) => btn.addEventListener('click', () => callbacks.onDeleteBatch(btn.dataset.delId)));

    container.querySelector('#hv-dyn-batch')?.addEventListener('change', (e) => {
      state.selectedGraphBatchId = e.target.value;
      state.yearFilter = '';
      timelineKeyLoaded = '';
      ensureTimelineLoaded();
    });
    container.querySelector('#hv-dyn-year')?.addEventListener('change', (e) => {
      state.yearFilter = e.target.value;
      timelineKeyLoaded = '';
      ensureTimelineLoaded();
    });
    container.querySelectorAll('.hv-gtype').forEach((btn) => btn.addEventListener('click', () => { state.graphType = btn.dataset.gtype; render(); }));
    container.querySelectorAll('.hv-gran').forEach((btn) => btn.addEventListener('click', () => { state.granularity = btn.dataset.gran; render(); }));
    container.querySelectorAll('.hv-leg').forEach((btn) => btn.addEventListener('click', () => { const k = btn.dataset.series; state.visibleSeries[k] = !state.visibleSeries[k]; render(); }));

    const staticSub = container.querySelector('#hv-static-sub');
    container.querySelectorAll('.hv-static-col').forEach((g) => g.addEventListener('mouseenter', () => {
      const s = staticSummaries[Number(g.dataset.idx)];
      if (s && staticSub) staticSub.textContent = `${s.name} (${s.date}): ${s.total.toLocaleString()} Total · ${s.onTime.toLocaleString()} On Time · ${s.overdue.toLocaleString()} Overdue`;
    }));
    container.querySelector('#hv-static-svg')?.addEventListener('mouseleave', () => {
      if (staticSub) staticSub.textContent = 'Side-by-side volume and SLA totals across submitted Excel files';
    });

    const dynSub = container.querySelector('#hv-dyn-sub');
    container.querySelectorAll('.hv-dyn-col').forEach((g) => g.addEventListener('mouseenter', () => {
      const d = seriesData[Number(g.dataset.idx)];
      if (d && dynSub) dynSub.textContent = `${d.label}: ${d.total.toLocaleString()} Total · ${d.onTime.toLocaleString()} On Time · ${d.overdue.toLocaleString()} Overdue`;
    }));
    container.querySelector('#hv-dyn-svg')?.addEventListener('mouseleave', () => {
      if (dynSub) dynSub.textContent = `Exact dates from ${targetBatch?.fileName || 'selected report'}`;
    });
  }

  return {
    update({ batches, activeBatchId, searchQuery }) {
      state.batches = batches;
      state.activeBatchId = activeBatchId;
      state.searchQuery = searchQuery || '';
      syncDefaults();
      render();
      ensureDiffLoaded();
      ensureTimelineLoaded();
    },
  };
}
