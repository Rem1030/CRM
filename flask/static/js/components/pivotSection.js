import { fetchCustomPivot } from '../utils/api.js';
import { resolveSchemaKeys } from '../utils/categories.js';
import { escapeHtml } from '../utils/dom.js';

export function createPivotSectionController(container) {
  const state = {
    batch: null,
    analytics: null,
    activeTab: 'workcenter',
    customRowKey: '',
    customColKey: '',
    customMetric: 'count',
    customPivotData: null,
    loadingCustom: false,
  };

  async function loadCustomPivot() {
    if (!state.batch) return;
    state.loadingCustom = true;
    render();
    try {
      state.customPivotData = await fetchCustomPivot(
        state.batch.id,
        state.customRowKey,
        state.customColKey,
        state.customMetric,
      );
    } finally {
      state.loadingCustom = false;
      render();
    }
  }

  function getActivePivot() {
    const { batch, analytics, activeTab } = state;
    if (!batch || !analytics) return null;
    if (activeTab === 'workcenter') return analytics.workCenterPivot;
    if (activeTab === 'prioritySla') return analytics.prioritySlaPivot;
    if (activeTab === 'priorityAgeing') return analytics.priorityAgeingPivot;
    if (activeTab === 'planner') return analytics.plannerCodingPivot;
    return state.customPivotData || analytics.workCenterPivot;
  }

  function render() {
    if (!state.batch || !state.analytics) {
      container.innerHTML = '';
      return;
    }

    const activePivot = getActivePivot();
    if (!activePivot) {
      container.innerHTML = '';
      return;
    }

    const totalOv = activePivot.rows.reduce((s, r) => s + r.overdueCount, 0);
    const grandOverdueRate = state.analytics.totalRows > 0 ? Number(((totalOv / state.analytics.totalRows) * 100).toFixed(1)) : 0;
    const tabs = [
      { id: 'workcenter', label: 'WorkCtr × SLA' },
      { id: 'prioritySla', label: 'Priority × SLA' },
      { id: 'priorityAgeing', label: 'Priority × Ageing' },
      { id: 'planner', label: 'Planner × Coding' },
      { id: 'custom', label: 'Custom Pivot' },
    ];

    container.innerHTML = `
      <section class="rounded-xl border-2 border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 class="text-base font-bold text-zinc-950 dark:text-white">Converted Pivot Summary Tables</h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400">
              ${escapeHtml(activePivot.rowFieldLabel)} × ${escapeHtml(activePivot.colFieldLabel)} · ${escapeHtml(activePivot.metricLabel)} · Exact count across ${state.analytics.totalRows.toLocaleString()} rows
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
            ${tabs.map((t) => `
              <button type="button" data-pivot="${t.id}" class="pv-tab lg-transition whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${state.activeTab === t.id ? 'bg-zinc-950 text-white shadow-xs dark:bg-white dark:text-zinc-950' : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'}">
                ${escapeHtml(t.label)}
              </button>
            `).join('')}
          </div>
        </div>

        ${state.activeTab === 'custom' ? `
          <div class="flex flex-wrap items-center gap-4 border-b border-zinc-200 bg-zinc-50 px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
            <div class="flex items-center gap-2">
              <label class="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Rows</label>
              <select id="pv-row-key" class="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                ${state.batch.columns.map((c) => `<option value="${escapeHtml(c.key)}" ${c.key === state.customRowKey ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
              </select>
            </div>
            <div class="flex items-center gap-2">
              <label class="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Columns</label>
              <select id="pv-col-key" class="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                ${state.batch.columns.map((c) => `<option value="${escapeHtml(c.key)}" ${c.key === state.customColKey ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
              </select>
            </div>
            <div class="flex items-center gap-2">
              <label class="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Value</label>
              <select id="pv-metric" class="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                <option value="count" ${state.customMetric === 'count' ? 'selected' : ''}>Record Count</option>
                <option value="avgElapsed" ${state.customMetric === 'avgElapsed' ? 'selected' : ''}>Avg Elapsed to Closure (d)</option>
                <option value="avgAge" ${state.customMetric === 'avgAge' ? 'selected' : ''}>Avg Request Age (d)</option>
              </select>
            </div>
          </div>
        ` : ''}

        <div class="lg-scrollbar overflow-x-auto">
          ${state.loadingCustom ? `
            <div class="px-5 py-8 text-center text-xs text-zinc-500">Computing custom pivot table...</div>
          ` : activePivot.rows.length === 0 ? `
            <div class="px-5 py-8 text-center text-xs text-zinc-500">No matching columns found for this pivot preset. Use Custom Pivot to pick any uploaded column.</div>
          ` : `
            <table class="w-full border-collapse text-left text-xs">
              <thead>
                <tr class="border-b border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                  <th class="whitespace-nowrap px-4 py-2.5 font-bold">${escapeHtml(activePivot.rowFieldLabel)}</th>
                  ${activePivot.colValues.map((cv) => `<th class="whitespace-nowrap px-4 py-2.5 text-right font-bold">${escapeHtml(cv)}</th>`).join('')}
                  <th class="whitespace-nowrap px-4 py-2.5 text-right font-bold">${activePivot.isAverageMetric ? escapeHtml(activePivot.metricLabel) : 'Row Total'}</th>
                  ${activePivot.isAverageMetric ? '' : '<th class="whitespace-nowrap px-4 py-2.5 text-right font-bold">% of Total</th><th class="whitespace-nowrap px-4 py-2.5 text-right font-bold">Overdue %</th>'}
                </tr>
              </thead>
              <tbody class="divide-y divide-zinc-100 font-mono tabular-nums dark:divide-zinc-800/80">
                ${activePivot.rows.map((row) => `
                  <tr class="lg-transition hover:bg-zinc-50 dark:hover:bg-zinc-900/70">
                    <td class="whitespace-nowrap px-4 py-2.5 font-sans font-semibold text-zinc-950 dark:text-zinc-100">${escapeHtml(row.rowValue)}</td>
                    ${activePivot.colValues.map((cv) => `<td class="whitespace-nowrap px-4 py-2.5 text-right">${(row.cells[cv] ?? 0).toLocaleString()}${activePivot.isAverageMetric ? 'd' : ''}</td>`).join('')}
                    <td class="whitespace-nowrap px-4 py-2.5 text-right font-bold text-zinc-950 dark:text-white">${row.total.toLocaleString()}${activePivot.isAverageMetric ? 'd' : ''}</td>
                    ${activePivot.isAverageMetric ? '' : `<td class="whitespace-nowrap px-4 py-2.5 text-right text-zinc-600 dark:text-zinc-400">${row.sharePct}%</td><td class="whitespace-nowrap px-4 py-2.5 text-right font-semibold">${row.overdueRate}%</td>`}
                  </tr>
                `).join('')}
              </tbody>
              <tfoot>
                <tr class="border-t-2 border-zinc-300 bg-zinc-100 font-mono font-bold tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
                  <td class="px-4 py-2.5 font-sans">Grand Total</td>
                  ${activePivot.colValues.map((cv) => `<td class="px-4 py-2.5 text-right">${(activePivot.colTotals[cv] ?? 0).toLocaleString()}${activePivot.isAverageMetric ? 'd' : ''}</td>`).join('')}
                  <td class="px-4 py-2.5 text-right">${activePivot.grandTotal.toLocaleString()}${activePivot.isAverageMetric ? 'd' : ''}</td>
                  ${activePivot.isAverageMetric ? '' : `<td class="px-4 py-2.5 text-right">100.0%</td><td class="px-4 py-2.5 text-right">${grandOverdueRate}%</td>`}
                </tr>
              </tfoot>
            </table>
          `}
        </div>
      </section>
    `;

    container.querySelectorAll('.pv-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.pivot;
        if (state.activeTab === 'custom' && !state.customPivotData) {
          loadCustomPivot();
        } else {
          render();
        }
      });
    });
    container.querySelector('#pv-row-key')?.addEventListener('change', (e) => { state.customRowKey = e.target.value; loadCustomPivot(); });
    container.querySelector('#pv-col-key')?.addEventListener('change', (e) => { state.customColKey = e.target.value; loadCustomPivot(); });
    container.querySelector('#pv-metric')?.addEventListener('change', (e) => { state.customMetric = e.target.value; loadCustomPivot(); });
  }

  return {
    update(batch, analytics) {
      const changed = state.batch?.id !== batch?.id;
      state.batch = batch;
      state.analytics = analytics;
      if (batch && changed) {
        const keys = resolveSchemaKeys(batch.columns);
        state.customRowKey = keys.workCenterKey || batch.columns[0]?.key || '';
        state.customColKey = keys.slaStatusKey || batch.columns[1]?.key || '';
        state.customPivotData = null;
      }
      render();
    },
  };
}
