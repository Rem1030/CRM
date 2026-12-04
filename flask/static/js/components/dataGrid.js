import { fetchBatchRows, getExportUrl } from '../utils/api.js';
import { CATEGORY_MAP, formatCellDisplay, resolveSchemaKeys, REVISED_CATEGORIES } from '../utils/categories.js';
import { escapeHtml } from '../utils/dom.js';

export function createDataGridController(container, options) {
  const state = {
    batch: null,
    selectedCategory: 'all',
    areaFilter: 'ALL',
    workCtrFilter: 'ALL',
    priorityFilter: 'ALL',
    createdByFilter: 'ALL',
    slaFilter: 'ALL',
    statusFilter: 'ALL',
    searchQuery: '',
    primarySortKey: 'ROW_INDEX',
    primarySortDir: 'asc',
    secondarySortKey: 'NONE',
    secondarySortDir: 'asc',
    page: 1,
    pageSize: 500,
    inspectRow: null,
    loadingRows: false,
    rowsData: null,
    fetchToken: 0,
  };

  let searchTimer = null;

  function buildQueryParams() {
    return {
      category: state.selectedCategory,
      q: state.searchQuery,
      area: state.areaFilter,
      workctr: state.workCtrFilter,
      priority: state.priorityFilter,
      status2: state.statusFilter,
      sla: state.slaFilter,
      created_by: state.createdByFilter,
      sort1: state.primarySortKey,
      dir1: state.primarySortDir,
      sort2: state.secondarySortKey,
      dir2: state.secondarySortDir,
      page: String(state.page),
      page_size: String(state.pageSize),
    };
  }

  async function loadRows() {
    if (!state.batch) return;
    const token = ++state.fetchToken;
    state.loadingRows = true;
    render();
    try {
      const data = await fetchBatchRows(state.batch.id, buildQueryParams());
      if (token !== state.fetchToken) return;
      state.rowsData = data;
      state.page = data.page;
    } catch (err) {
      if (token !== state.fetchToken) return;
      options.onError?.(err instanceof Error ? err.message : 'Unable to load grid rows.');
    } finally {
      if (token === state.fetchToken) {
        state.loadingRows = false;
        render();
      }
    }
  }

  function render() {
    if (!state.batch) {
      container.innerHTML = '';
      return;
    }

    const batch = state.batch;
    const keys = resolveSchemaKeys(batch.columns);
    const data = state.rowsData || {
      totalRows: batch.rowCount,
      filteredRows: batch.rowCount,
      filterOptions: { areas: [], workCenters: [], priorities: [], slaStatuses: [], statuses: [], createdByList: [] },
      page: 1,
      pageSize: 500,
      totalPages: Math.max(1, Math.ceil(batch.rowCount / 500)),
      columns: state.selectedCategory === 'all' ? batch.columns : batch.columns.filter((c) => c.category === state.selectedCategory),
      allColumns: batch.columns,
      rows: [],
    };

    const visibleColumns = data.columns;
    const filterOpts = data.filterOptions;
    const pageRows = data.rows;
    const startIdx = (data.page - 1) * data.pageSize;
    const endIdx = startIdx + pageRows.length;

    const activeFilterCount =
      (state.areaFilter !== 'ALL' ? 1 : 0) +
      (state.workCtrFilter !== 'ALL' ? 1 : 0) +
      (state.priorityFilter !== 'ALL' ? 1 : 0) +
      (state.createdByFilter !== 'ALL' ? 1 : 0) +
      (state.slaFilter !== 'ALL' ? 1 : 0) +
      (state.statusFilter !== 'ALL' ? 1 : 0) +
      (state.searchQuery.trim() !== '' ? 1 : 0);

    const renderSelect = (id, allLabel, items, current) => `
      <select id="${id}" class="h-8 max-w-[165px] rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
        <option value="ALL">${escapeHtml(allLabel)}</option>
        ${items.map((v) => `<option value="${escapeHtml(v)}" ${v === current ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}
      </select>`;

    const sortOptionsHtml = (selected, includeNone) => `
      ${includeNone ? `<option value="NONE" ${selected === 'NONE' ? 'selected' : ''}>Secondary: None</option>` : ''}
      <option value="ROW_INDEX" ${selected === 'ROW_INDEX' ? 'selected' : ''}>Original Excel Row #</option>
      ${batch.columns.map((c) => `<option value="${escapeHtml(c.key)}" ${selected === c.key ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
    `;

    const activeSearchFocused = document.activeElement?.id === 'dg-search';

    container.innerHTML = `
      <section id="workspace-report-grid" class="rounded-xl border-2 border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 class="text-base font-bold text-zinc-950 dark:text-white">
              Report Data Grid (${data.filteredRows.toLocaleString()} items · ${visibleColumns.length} cols)
            </h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400">
              Showing rows ${data.filteredRows === 0 ? 0 : (startIdx + 1).toLocaleString()}–${endIdx.toLocaleString()} · Click any column header to sort or any row to inspect all ${batch.columnCount} fields
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input id="dg-search" type="search" value="${escapeHtml(state.searchQuery)}" placeholder="Search grid rows..."
              class="h-8 w-52 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
            <button type="button" id="dg-export-pdf"
              class="lg-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800">
              Filtered PDF
            </button>
            <button type="button" id="dg-export-excel"
              class="lg-transition inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
              Export Filtered Excel (${data.filteredRows.toLocaleString()})
            </button>
          </div>
        </div>

        <div class="space-y-2.5 border-b border-zinc-200 bg-zinc-50/80 px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900/50">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Filters:</span>
            ${filterOpts.areas.length ? renderSelect('dg-area', 'All Areas', filterOpts.areas, state.areaFilter) : ''}
            ${filterOpts.workCenters.length ? renderSelect('dg-wc', 'All WorkCtr', filterOpts.workCenters, state.workCtrFilter) : ''}
            ${filterOpts.priorities.length ? renderSelect('dg-prio', 'All Priorities', filterOpts.priorities, state.priorityFilter) : ''}
            ${filterOpts.statuses.length ? renderSelect('dg-status', 'All Status 2', filterOpts.statuses, state.statusFilter) : ''}
            ${filterOpts.slaStatuses.length ? renderSelect('dg-sla', 'All SLA Status', filterOpts.slaStatuses, state.slaFilter) : ''}
            ${filterOpts.createdByList.length ? renderSelect('dg-creator', 'All Created By', filterOpts.createdByList, state.createdByFilter) : ''}
            ${activeFilterCount > 0 ? `<button type="button" id="dg-reset-filters" class="h-8 rounded-lg border border-rose-300 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">Clear (${activeFilterCount})</button>` : ''}
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Multi-Sort:</span>
            <select id="dg-sort1" class="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              ${sortOptionsHtml(state.primarySortKey, false)}
            </select>
            <button type="button" id="dg-dir1" class="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-bold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              ${state.primarySortDir === 'asc' ? 'Asc ↑' : 'Desc ↓'}
            </button>
            <select id="dg-sort2" class="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
              ${sortOptionsHtml(state.secondarySortKey, true)}
            </select>
            ${state.secondarySortKey !== 'NONE' ? `<button type="button" id="dg-dir2" class="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-bold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">${state.secondarySortDir === 'asc' ? 'Asc ↑' : 'Desc ↓'}</button>` : ''}
          </div>
        </div>

        <div class="lg-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-zinc-200 px-5 py-2.5 dark:border-zinc-800">
          <button type="button" data-cat="all" class="dg-cat-btn whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold ${state.selectedCategory === 'all' ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300'}">
            All Columns A–AN (${batch.columns.length})
          </button>
          ${REVISED_CATEGORIES.map((cat) => `
            <button type="button" data-cat="${cat.id}" class="dg-cat-btn whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold ${state.selectedCategory === cat.id ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300'}">
              ${escapeHtml(cat.label)} (${cat.columnRange})
            </button>
          `).join('')}
        </div>

        <div class="lg-scrollbar max-h-[540px] overflow-auto">
          <table class="w-full border-collapse text-left text-xs">
            <thead class="sticky top-0 z-10 bg-zinc-100 text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              <tr class="border-b border-zinc-200 dark:border-zinc-800">
                <th data-sort-col="ROW_INDEX" class="dg-sort-th cursor-pointer whitespace-nowrap px-3 py-2.5 font-mono font-bold hover:bg-zinc-200 dark:hover:bg-zinc-800">
                  #${state.primarySortKey === 'ROW_INDEX' ? (state.primarySortDir === 'asc' ? ' ▲' : ' ▼') : ''}
                </th>
                ${visibleColumns.map((col) => `
                  <th data-sort-col="${escapeHtml(col.key)}" class="dg-sort-th cursor-pointer whitespace-nowrap px-3 py-2.5 font-bold hover:bg-zinc-200 dark:hover:bg-zinc-800">
                    ${escapeHtml(col.label)}${state.primarySortKey === col.key ? (state.primarySortDir === 'asc' ? ' ▲' : ' ▼') : ''}
                  </th>
                `).join('')}
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              ${state.loadingRows && pageRows.length === 0 ? `
                <tr><td colspan="${visibleColumns.length + 1}" class="px-5 py-12 text-center text-xs text-zinc-500">Loading 500-row page...</td></tr>
              ` : pageRows.length === 0 ? `
                <tr><td colspan="${visibleColumns.length + 1}" class="px-5 py-12 text-center text-xs text-zinc-500">No rows matched your filter criteria.</td></tr>
              ` : pageRows.map((row, rIdx) => `
                <tr data-page-row="${rIdx}" class="dg-row-click cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-900/70">
                  <td class="whitespace-nowrap px-3 py-2 font-mono font-semibold text-zinc-500 dark:text-zinc-400">${row.rowIndex}</td>
                  ${visibleColumns.map((col) => {
                    const formatted = formatCellDisplay(row.cells[col.key]);
                    let cls = 'whitespace-nowrap px-3 py-2 max-w-[240px] truncate';
                    if (col.isNumeric) cls += ' text-right font-mono tabular-nums';
                    if (keys.slaStatusKey === col.key) {
                      const low = formatted.toLowerCase();
                      if (low.includes('overdue')) cls += ' font-bold text-rose-600 dark:text-rose-400';
                      else if (low.includes('on time')) cls += ' font-bold text-teal-600 dark:text-teal-400';
                    }
                    return `<td class="${cls}" title="${escapeHtml(formatted)}">${escapeHtml(formatted)}</td>`;
                  }).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-5 py-3 text-xs dark:border-zinc-800">
          <form id="dg-jump-form" class="flex items-center gap-2">
            <input id="dg-jump-input" type="number" min="1" max="${Math.max(1, data.filteredRows)}" placeholder="Jump to row #..." class="h-8 w-36 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900" />
            <button type="submit" class="h-8 rounded-lg border border-zinc-200 bg-white px-3 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900">Go</button>
          </form>

          <div class="flex items-center gap-2">
            <span class="font-mono font-semibold text-zinc-600 dark:text-zinc-300">Page ${data.page} of ${data.totalPages}</span>
            <button type="button" id="dg-prev" ${data.page <= 1 ? 'disabled' : ''} class="h-8 rounded-lg border border-zinc-200 bg-white px-3 font-semibold disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900">Prev 500</button>
            <button type="button" id="dg-next" ${data.page >= data.totalPages ? 'disabled' : ''} class="h-8 rounded-lg bg-zinc-950 px-3 font-semibold text-white disabled:opacity-40 dark:bg-white dark:text-zinc-950">Next 500</button>
          </div>
        </div>
      </section>

      ${state.inspectRow ? `
        <div id="dg-inspector-backdrop" class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div class="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border-2 border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <div class="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <div>
                <h3 class="text-base font-bold text-zinc-950 dark:text-white">Row #${state.inspectRow.rowIndex} — Complete Fields</h3>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">All ${batch.columns.length} columns from ${escapeHtml(batch.fileName)}</p>
              </div>
              <button type="button" id="dg-inspector-close" class="rounded-lg border border-zinc-200 px-3 py-1 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Close ✕</button>
            </div>
            <div class="lg-scrollbar grid grid-cols-1 gap-2 overflow-y-auto p-5 sm:grid-cols-2">
              ${batch.columns.map((c) => `
                <div class="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                  <div class="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">${escapeHtml(c.label)} · ${escapeHtml(CATEGORY_MAP[c.category]?.columnRange || '')}</div>
                  <div class="mt-0.5 font-mono text-xs font-semibold text-zinc-950 dark:text-white">${escapeHtml(formatCellDisplay(state.inspectRow.cells[c.key]))}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      ` : ''}
    `;

    const searchInput = container.querySelector('#dg-search');
    if (activeSearchFocused && searchInput) {
      searchInput.focus();
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
    }

    searchInput?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      state.page = 1;
      options.onSearchChange?.(state.searchQuery);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadRows(), 180);
    });

    container.querySelector('#dg-area')?.addEventListener('change', (e) => { state.areaFilter = e.target.value; state.page = 1; loadRows(); });
    container.querySelector('#dg-wc')?.addEventListener('change', (e) => { state.workCtrFilter = e.target.value; state.page = 1; loadRows(); });
    container.querySelector('#dg-prio')?.addEventListener('change', (e) => { state.priorityFilter = e.target.value; state.page = 1; loadRows(); });
    container.querySelector('#dg-status')?.addEventListener('change', (e) => {
      state.statusFilter = e.target.value;
      state.page = 1;
      options.onStatusFilterChange?.(state.statusFilter);
      loadRows();
    });
    container.querySelector('#dg-sla')?.addEventListener('change', (e) => {
      state.slaFilter = e.target.value;
      state.page = 1;
      options.onSlaFilterChange?.(state.slaFilter);
      loadRows();
    });
    container.querySelector('#dg-creator')?.addEventListener('change', (e) => { state.createdByFilter = e.target.value; state.page = 1; loadRows(); });

    container.querySelector('#dg-reset-filters')?.addEventListener('click', () => {
      state.areaFilter = 'ALL';
      state.workCtrFilter = 'ALL';
      state.priorityFilter = 'ALL';
      state.createdByFilter = 'ALL';
      state.slaFilter = 'ALL';
      state.statusFilter = 'ALL';
      state.searchQuery = '';
      state.primarySortKey = 'ROW_INDEX';
      state.primarySortDir = 'asc';
      state.secondarySortKey = 'NONE';
      state.page = 1;
      options.onSearchChange?.('');
      options.onSlaFilterChange?.('ALL');
      options.onStatusFilterChange?.('ALL');
      loadRows();
    });

    container.querySelector('#dg-sort1')?.addEventListener('change', (e) => { state.primarySortKey = e.target.value; state.page = 1; loadRows(); });
    container.querySelector('#dg-dir1')?.addEventListener('click', () => { state.primarySortDir = state.primarySortDir === 'asc' ? 'desc' : 'asc'; state.page = 1; loadRows(); });
    container.querySelector('#dg-sort2')?.addEventListener('change', (e) => { state.secondarySortKey = e.target.value; state.page = 1; loadRows(); });
    container.querySelector('#dg-dir2')?.addEventListener('click', () => { state.secondarySortDir = state.secondarySortDir === 'asc' ? 'desc' : 'asc'; state.page = 1; loadRows(); });

    container.querySelectorAll('.dg-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedCategory = btn.dataset.cat;
        loadRows();
      });
    });

    container.querySelectorAll('.dg-sort-th').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sortCol;
        if (state.primarySortKey === key) {
          state.primarySortDir = state.primarySortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.primarySortKey = key;
          state.primarySortDir = 'asc';
        }
        state.page = 1;
        loadRows();
      });
    });

    container.querySelectorAll('.dg-row-click').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.dataset.pageRow);
        state.inspectRow = pageRows[idx] || null;
        render();
      });
    });

    container.querySelector('#dg-inspector-close')?.addEventListener('click', () => { state.inspectRow = null; render(); });
    container.querySelector('#dg-inspector-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'dg-inspector-backdrop') { state.inspectRow = null; render(); }
    });

    container.querySelector('#dg-prev')?.addEventListener('click', () => { if (data.page > 1) { state.page = data.page - 1; loadRows(); } });
    container.querySelector('#dg-next')?.addEventListener('click', () => { if (data.page < data.totalPages) { state.page = data.page + 1; loadRows(); } });
    container.querySelector('#dg-jump-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = Number(container.querySelector('#dg-jump-input')?.value);
      if (val >= 1 && data.filteredRows > 0) {
        state.page = Math.min(data.totalPages, Math.max(1, Math.ceil(val / state.pageSize)));
        loadRows();
      }
    });

    container.querySelector('#dg-export-excel')?.addEventListener('click', () => {
      window.location.href = getExportUrl(batch.id, 'excel', buildQueryParams());
      options.onExportNotice?.(`Exported ${data.filteredRows.toLocaleString()} filtered rows to Excel.`);
    });

    container.querySelector('#dg-export-pdf')?.addEventListener('click', () => {
      window.location.href = getExportUrl(batch.id, 'pdf', buildQueryParams());
      options.onExportNotice?.(`Generated Filtered PDF report (${data.filteredRows.toLocaleString()} rows).`);
    });
  }

  return {
    update({ batch, searchQuery, slaFilter, statusFilter }) {
      const batchChanged = state.batch?.id !== batch?.id;
      const searchChanged = searchQuery !== undefined && searchQuery !== state.searchQuery;
      const slaChanged = slaFilter !== undefined && slaFilter !== state.slaFilter;
      const statusChanged = statusFilter !== undefined && statusFilter !== state.statusFilter;

      state.batch = batch;
      if (batchChanged) {
        state.areaFilter = 'ALL';
        state.workCtrFilter = 'ALL';
        state.priorityFilter = 'ALL';
        state.createdByFilter = 'ALL';
        state.primarySortKey = 'ROW_INDEX';
        state.primarySortDir = 'asc';
        state.secondarySortKey = 'NONE';
        state.page = 1;
        state.inspectRow = null;
        state.rowsData = null;
      }
      if (searchQuery !== undefined) state.searchQuery = searchQuery;
      if (slaFilter !== undefined) state.slaFilter = slaFilter;
      if (statusFilter !== undefined) state.statusFilter = statusFilter;
      if (searchChanged || slaChanged || statusChanged) state.page = 1;

      if (!batch) {
        render();
        return;
      }
      if (batchChanged || slaChanged || statusChanged || !state.rowsData) {
        clearTimeout(searchTimer);
        loadRows();
      } else if (searchChanged) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => loadRows(), 180);
      } else {
        render();
      }
    },
  };
}
