import { CATEGORY_MAP, formatCellDisplay, REVISED_CATEGORIES } from '../utils/categories.js';
import { parseFlexibleDate, resolveSchemaKeys } from '../utils/analytics.js';
import { exportBatchToExcelReport, exportBatchToPdf } from '../utils/exporters.js';
import { escapeHtml } from '../utils/dom.js';

function compareCellValues(aVal, bVal, colMeta) {
  const aEmpty = aVal === null || aVal === undefined || String(aVal).trim() === '';
  const bEmpty = bVal === null || bVal === undefined || String(bVal).trim() === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (colMeta?.isDate) {
    const da = parseFlexibleDate(aVal);
    const db = parseFlexibleDate(bVal);
    if (da && db) return da.getTime() - db.getTime();
    if (da) return -1;
    if (db) return 1;
  }

  if (colMeta?.isNumeric || (typeof aVal === 'number' && typeof bVal === 'number')) {
    const na = typeof aVal === 'number' ? aVal : Number(String(aVal).replace(/,/g, '').trim());
    const nb = typeof bVal === 'number' ? bVal : Number(String(bVal).replace(/,/g, '').trim());
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  }

  return String(aVal).localeCompare(String(bVal), undefined, { numeric: true, sensitivity: 'base' });
}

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
  };

  function getKeys() {
    return state.batch ? resolveSchemaKeys(state.batch.columns) : {};
  }

  function getFilterOptions() {
    if (!state.batch) {
      return { areas: [], workCenters: [], priorities: [], slaStatuses: [], statuses: [], createdByList: [] };
    }
    const keys = getKeys();
    const areas = new Set();
    const wcs = new Set();
    const prios = new Set();
    const slas = new Set();
    const statuses = new Set();
    const creators = new Set();

    for (let i = 0; i < state.batch.rows.length; i++) {
      const r = state.batch.rows[i];
      if (keys.areaKey && r.cells[keys.areaKey]) areas.add(String(r.cells[keys.areaKey]));
      if (keys.workCenterKey && r.cells[keys.workCenterKey]) wcs.add(String(r.cells[keys.workCenterKey]));
      if (keys.priorityKey && r.cells[keys.priorityKey]) prios.add(String(r.cells[keys.priorityKey]));
      if (keys.slaStatusKey && r.cells[keys.slaStatusKey]) slas.add(String(r.cells[keys.slaStatusKey]));
      if (keys.status2Key && r.cells[keys.status2Key]) statuses.add(String(r.cells[keys.status2Key]));
      if (keys.createdByKey && r.cells[keys.createdByKey]) creators.add(String(r.cells[keys.createdByKey]));
    }

    return {
      areas: Array.from(areas).sort(),
      workCenters: Array.from(wcs).sort(),
      priorities: Array.from(prios).sort(),
      slaStatuses: Array.from(slas).sort(),
      statuses: Array.from(statuses).sort(),
      createdByList: Array.from(creators).sort().slice(0, 150),
    };
  }

  function getFilteredAndSortedRows() {
    if (!state.batch) return [];
    const keys = getKeys();
    const q = (state.searchQuery || '').trim().toLowerCase();
    const hasFilter =
      q !== '' ||
      state.areaFilter !== 'ALL' ||
      state.workCtrFilter !== 'ALL' ||
      state.priorityFilter !== 'ALL' ||
      state.createdByFilter !== 'ALL' ||
      state.slaFilter !== 'ALL' ||
      state.statusFilter !== 'ALL';

    const matched = !hasFilter
      ? state.batch.rows
      : state.batch.rows.filter((row) => {
          if (state.areaFilter !== 'ALL' && keys.areaKey && String(row.cells[keys.areaKey] ?? '') !== state.areaFilter) return false;
          if (state.workCtrFilter !== 'ALL' && keys.workCenterKey && String(row.cells[keys.workCenterKey] ?? '') !== state.workCtrFilter) return false;
          if (state.priorityFilter !== 'ALL' && keys.priorityKey && String(row.cells[keys.priorityKey] ?? '') !== state.priorityFilter) return false;
          if (state.createdByFilter !== 'ALL' && keys.createdByKey && String(row.cells[keys.createdByKey] ?? '') !== state.createdByFilter) return false;
          if (state.slaFilter !== 'ALL' && keys.slaStatusKey && String(row.cells[keys.slaStatusKey] ?? '').toUpperCase() !== state.slaFilter.toUpperCase()) return false;
          if (state.statusFilter !== 'ALL' && keys.status2Key && String(row.cells[keys.status2Key] ?? '').toLowerCase() !== state.statusFilter.toLowerCase()) return false;
          if (q !== '') {
            let hit = false;
            for (const col of state.batch.columns) {
              const val = row.cells[col.key];
              if (val !== null && val !== undefined && String(val).toLowerCase().includes(q)) {
                hit = true;
                break;
              }
            }
            if (!hit) return false;
          }
          return true;
        });

    const isDefault = state.primarySortKey === 'ROW_INDEX' && state.primarySortDir === 'asc' && state.secondarySortKey === 'NONE';
    if (isDefault) return matched;

    const colMetaMap = new Map(state.batch.columns.map((c) => [c.key, c]));
    const pMeta = state.primarySortKey !== 'ROW_INDEX' ? colMetaMap.get(state.primarySortKey) : undefined;
    const sMeta = state.secondarySortKey !== 'NONE' && state.secondarySortKey !== 'ROW_INDEX' ? colMetaMap.get(state.secondarySortKey) : undefined;

    const copy = matched.slice();
    copy.sort((a, b) => {
      const cmp =
        state.primarySortKey === 'ROW_INDEX'
          ? a.rowIndex - b.rowIndex
          : compareCellValues(a.cells[state.primarySortKey], b.cells[state.primarySortKey], pMeta);
      if (cmp !== 0) return state.primarySortDir === 'asc' ? cmp : -cmp;

      if (state.secondarySortKey !== 'NONE') {
        const cmp2 =
          state.secondarySortKey === 'ROW_INDEX'
            ? a.rowIndex - b.rowIndex
            : compareCellValues(a.cells[state.secondarySortKey], b.cells[state.secondarySortKey], sMeta);
        if (cmp2 !== 0) return state.secondarySortDir === 'asc' ? cmp2 : -cmp2;
      }
      return a.rowIndex - b.rowIndex;
    });
    return copy;
  }

  function buildFilterSummary() {
    if (!state.batch) return '';
    const parts = [];
    if (state.areaFilter !== 'ALL') parts.push(`Area=${state.areaFilter}`);
    if (state.workCtrFilter !== 'ALL') parts.push(`WorkCtr=${state.workCtrFilter}`);
    if (state.priorityFilter !== 'ALL') parts.push(`Priority=${state.priorityFilter}`);
    if (state.statusFilter !== 'ALL') parts.push(`Status=${state.statusFilter}`);
    if (state.slaFilter !== 'ALL') parts.push(`SLA=${state.slaFilter}`);
    if (state.createdByFilter !== 'ALL') parts.push(`CreatedBy=${state.createdByFilter}`);
    if (state.searchQuery.trim()) parts.push(`Search="${state.searchQuery.trim()}"`);
    if (state.primarySortKey !== 'ROW_INDEX' || state.primarySortDir !== 'asc') {
      const lbl = state.batch.columns.find((c) => c.key === state.primarySortKey)?.label || state.primarySortKey;
      parts.push(`Sort=${lbl} (${state.primarySortDir.toUpperCase()})`);
    }
    return parts.join(' · ');
  }

  function render() {
    if (!state.batch) {
      container.innerHTML = '';
      return;
    }

    const batch = state.batch;
    const keys = getKeys();
    const filterOpts = getFilterOptions();
    const visibleColumns =
      state.selectedCategory === 'all' ? batch.columns : batch.columns.filter((c) => c.category === state.selectedCategory);
    const rowsAll = getFilteredAndSortedRows();
    const totalPages = Math.max(1, Math.ceil(rowsAll.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const startIdx = (state.page - 1) * state.pageSize;
    const endIdx = Math.min(startIdx + state.pageSize, rowsAll.length);
    const pageRows = rowsAll.slice(startIdx, endIdx);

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

    container.innerHTML = `
      <section id="workspace-report-grid" class="rounded-xl border-2 border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 class="text-base font-bold text-zinc-950 dark:text-white">
              Report Data Grid (${rowsAll.length.toLocaleString()} items · ${visibleColumns.length} cols)
            </h2>
            <p class="text-xs text-zinc-500 dark:text-zinc-400">
              Showing rows ${rowsAll.length === 0 ? 0 : (startIdx + 1).toLocaleString()}–${endIdx.toLocaleString()} · Click any column header to sort or any row to inspect all ${batch.columnCount} fields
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
              Export Filtered Excel (${rowsAll.length.toLocaleString()})
            </button>
          </div>
        </div>

        <!-- Column Filters & Multi-Sort Bar -->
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

        <!-- Sequential A–AN Category Tabs -->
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

        <!-- Table -->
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
              ${pageRows.length === 0 ? `
                <tr><td colspan="${visibleColumns.length + 1}" class="px-5 py-12 text-center text-xs text-zinc-500">No rows matched your filter criteria.</td></tr>
              ` : pageRows.map((row, rIdx) => `
                <tr data-page-row="${rIdx}" class="dg-row-click cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-900/70">
                  <td class="whitespace-nowrap px-3 py-2 font-mono font-semibold text-zinc-500 dark:text-zinc-400">${row.rowIndex}</td>
                  ${visibleColumns.map((col) => {
                    const formatted = formatCellDisplay(row.cells[col.key], col.isDate);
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

        <!-- Pagination Footer -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-5 py-3 text-xs dark:border-zinc-800">
          <form id="dg-jump-form" class="flex items-center gap-2">
            <input id="dg-jump-input" type="number" min="1" max="${Math.max(1, rowsAll.length)}" placeholder="Jump to row #..." class="h-8 w-36 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900" />
            <button type="submit" class="h-8 rounded-lg border border-zinc-200 bg-white px-3 font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900">Go</button>
          </form>

          <div class="flex items-center gap-2">
            <span class="font-mono font-semibold text-zinc-600 dark:text-zinc-300">Page ${state.page} of ${totalPages}</span>
            <button type="button" id="dg-prev" ${state.page <= 1 ? 'disabled' : ''} class="h-8 rounded-lg border border-zinc-200 bg-white px-3 font-semibold disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900">Prev 500</button>
            <button type="button" id="dg-next" ${state.page >= totalPages ? 'disabled' : ''} class="h-8 rounded-lg bg-zinc-950 px-3 font-semibold text-white disabled:opacity-40 dark:bg-white dark:text-zinc-950">Next 500</button>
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
                  <div class="mt-0.5 font-mono text-xs font-semibold text-zinc-950 dark:text-white">${escapeHtml(formatCellDisplay(state.inspectRow.cells[c.key], c.isDate))}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      ` : ''}
    `;

    // Bind events
    container.querySelector('#dg-search')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      state.page = 1;
      options.onSearchChange?.(state.searchQuery);
      render();
      const el = container.querySelector('#dg-search');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });

    container.querySelector('#dg-area')?.addEventListener('change', (e) => { state.areaFilter = e.target.value; state.page = 1; render(); });
    container.querySelector('#dg-wc')?.addEventListener('change', (e) => { state.workCtrFilter = e.target.value; state.page = 1; render(); });
    container.querySelector('#dg-prio')?.addEventListener('change', (e) => { state.priorityFilter = e.target.value; state.page = 1; render(); });
    container.querySelector('#dg-status')?.addEventListener('change', (e) => {
      state.statusFilter = e.target.value;
      state.page = 1;
      options.onStatusFilterChange?.(state.statusFilter);
      render();
    });
    container.querySelector('#dg-sla')?.addEventListener('change', (e) => {
      state.slaFilter = e.target.value;
      state.page = 1;
      options.onSlaFilterChange?.(state.slaFilter);
      render();
    });
    container.querySelector('#dg-creator')?.addEventListener('change', (e) => { state.createdByFilter = e.target.value; state.page = 1; render(); });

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
      render();
    });

    container.querySelector('#dg-sort1')?.addEventListener('change', (e) => { state.primarySortKey = e.target.value; state.page = 1; render(); });
    container.querySelector('#dg-dir1')?.addEventListener('click', () => { state.primarySortDir = state.primarySortDir === 'asc' ? 'desc' : 'asc'; state.page = 1; render(); });
    container.querySelector('#dg-sort2')?.addEventListener('change', (e) => { state.secondarySortKey = e.target.value; state.page = 1; render(); });
    container.querySelector('#dg-dir2')?.addEventListener('click', () => { state.secondarySortDir = state.secondarySortDir === 'asc' ? 'desc' : 'asc'; state.page = 1; render(); });

    container.querySelectorAll('.dg-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedCategory = btn.dataset.cat;
        render();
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
        render();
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

    container.querySelector('#dg-prev')?.addEventListener('click', () => { if (state.page > 1) { state.page--; render(); } });
    container.querySelector('#dg-next')?.addEventListener('click', () => { if (state.page < totalPages) { state.page++; render(); } });
    container.querySelector('#dg-jump-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = Number(container.querySelector('#dg-jump-input')?.value);
      if (val >= 1 && rowsAll.length > 0) {
        state.page = Math.min(totalPages, Math.max(1, Math.ceil(val / state.pageSize)));
        render();
      }
    });

    container.querySelector('#dg-export-excel')?.addEventListener('click', () => {
      const summary = buildFilterSummary();
      exportBatchToExcelReport(batch, rowsAll, summary);
      options.onExportNotice?.(`Exported ${rowsAll.length.toLocaleString()} filtered rows to Excel.`);
    });

    container.querySelector('#dg-export-pdf')?.addEventListener('click', () => {
      const summary = buildFilterSummary();
      exportBatchToPdf(batch, rowsAll, summary);
      options.onExportNotice?.(`Generated Filtered PDF report (${rowsAll.length.toLocaleString()} rows).`);
    });
  }

  return {
    update({ batch, searchQuery, slaFilter, statusFilter }) {
      const batchChanged = state.batch?.id !== batch?.id;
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
      }
      if (searchQuery !== undefined) state.searchQuery = searchQuery;
      if (slaFilter !== undefined) state.slaFilter = slaFilter;
      if (statusFilter !== undefined) state.statusFilter = statusFilter;
      render();
    },
  };
}
