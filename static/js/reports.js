let activeBatchId = null;
let pendingBatchId = null;
let pendingNavHref = null;
let allColumnsMeta = [];
let currentPage = 1;
let totalPages = 1;
let totalRows = 0;
let currentCategory = 'all';
let currentPivotKey = 'workcenter';
let fullAnalyticsCache = null;
let chartAnalyticsCache = null;
let charts = {};

const PENDING_BATCH_STORAGE_KEY = 'lg_pending_batch_id';

// Chart range modes
let lineRangeMode = 'fullYear';   // 'lastMonth' | 'sixMonths' | 'fullYear'
let weeklyRangeMode = 'lastMonth'; // 'lastWeek' | 'lastMonth' | 'threeMonths' | 'fullYear'
let slaRangeMode = 'fullYear';     // 'lastMonth' | 'sixMonths' | 'fullYear'

function getQueryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function getFilterSortParams() {
  const params = new URLSearchParams();
  const q = (document.getElementById('table-search')?.value || '').trim();
  const area = document.getElementById('filter-area')?.value || 'ALL';
  const workctr = document.getElementById('filter-workctr')?.value || 'ALL';
  const priority = document.getElementById('filter-priority')?.value || 'ALL';
  const status2 = document.getElementById('filter-status2')?.value || 'ALL';
  const sla = document.getElementById('filter-sla')?.value || 'ALL';
  const createdBy = document.getElementById('filter-createdby')?.value || 'ALL';
  const sort1 = document.getElementById('sort-primary')?.value || 'ROW_INDEX';
  const dir1 = document.getElementById('sort-primary-dir')?.value || 'asc';
  const sort2 = document.getElementById('sort-secondary')?.value || 'NONE';
  const dir2 = document.getElementById('sort-secondary-dir')?.value || 'asc';

  if (q) params.set('q', q);
  if (area !== 'ALL') params.set('area', area);
  if (workctr !== 'ALL') params.set('workctr', workctr);
  if (priority !== 'ALL') params.set('priority', priority);
  if (status2 !== 'ALL') params.set('status2', status2);
  if (sla !== 'ALL') params.set('sla', sla);
  if (createdBy !== 'ALL') params.set('created_by', createdBy);
  params.set('sort1', sort1);
  params.set('dir1', dir1);
  params.set('sort2', sort2);
  params.set('dir2', dir2);
  return params;
}

function setFeedback(text, isError = false) {
  const el = document.getElementById('upload-feedback');
  if (!el) return;
  if (!text) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.style.borderColor = isError ? 'var(--danger)' : 'var(--border-strong)';
}

function setUploadOverlay(visible, pct = 10, title = '', message = '') {
  const overlay = document.getElementById('upload-overlay');
  if (!overlay) return;
  overlay.hidden = !visible;
  if (title) document.getElementById('upload-modal-title').textContent = title;
  if (message) document.getElementById('upload-modal-message').textContent = message;
  const bar = document.getElementById('upload-progress-bar');
  const pctEl = document.getElementById('upload-progress-pct');
  if (bar) bar.style.width = `${pct}%`;
  if (pctEl) pctEl.textContent = `${pct}%`;
}

function toggleWorkspaceState(hasBatches) {
  const emptyEl = document.getElementById('workspace-empty');
  const popEl = document.getElementById('workspace-populated');
  if (emptyEl) emptyEl.hidden = hasBatches;
  if (popEl) popEl.hidden = !hasBatches;
}

function setPendingBatchId(id, fileName = '') {
  if (id) {
    pendingBatchId = Number(id);
    sessionStorage.setItem(PENDING_BATCH_STORAGE_KEY, String(pendingBatchId));
  } else {
    pendingBatchId = null;
    sessionStorage.removeItem(PENDING_BATCH_STORAGE_KEY);
  }
  const banner = document.getElementById('pending-review-banner');
  if (banner) banner.hidden = !pendingBatchId;
  const modalName = document.getElementById('confirm-modal-filename');
  if (modalName && fileName) modalName.textContent = fileName;
}

async function initBatches(preferredId = null, includePendingId = null) {
  const storedPending = sessionStorage.getItem(PENDING_BATCH_STORAGE_KEY);
  const candidatePending = includePendingId || getQueryParam('pending') || storedPending;
  const url = candidatePending
    ? `/api/batches?include_id=${encodeURIComponent(String(candidatePending))}`
    : '/api/batches';

  const res = await fetch(url);
  if (!res.ok) {
    setFeedback('Failed to load report batches from Flask backend.', true);
    return;
  }
  const batches = await res.json();
  const select = document.getElementById('batch-select');
  select.innerHTML = '';

  const unconfirmedBatch = batches.find((b) => b.isConfirmed === false);
  if (unconfirmedBatch) {
    setPendingBatchId(unconfirmedBatch.id, unconfirmedBatch.fileName);
  } else {
    setPendingBatchId(null);
  }

  if (batches.length === 0) {
    activeBatchId = null;
    toggleWorkspaceState(false);
    return;
  }

  toggleWorkspaceState(true);

  const requested = preferredId ? String(preferredId) : (getQueryParam('batch') || (unconfirmedBatch ? String(unconfirmedBatch.id) : null));
  batches.forEach((b) => {
    const opt = document.createElement('option');
    opt.value = b.id;
    const pendingTag = b.isConfirmed === false ? ' [Pending Review]' : '';
    opt.textContent = `${b.fileName} (${b.rowCount.toLocaleString()} rows · ${b.columnCount} cols)${pendingTag}`;
    if (requested && String(b.id) === requested) opt.selected = true;
    select.appendChild(opt);
  });

  activeBatchId = Number(select.value);
  currentPage = 1;
  await loadBatchView(true);
}

function populateSelectPreserve(selectEl, allLabel, items) {
  if (!selectEl) return;
  const prev = selectEl.value || 'ALL';
  selectEl.innerHTML = `<option value="ALL">${escapeHtml(allLabel)}</option>`;
  (items || []).forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    if (v === prev) opt.selected = true;
    selectEl.appendChild(opt);
  });
}

function populateSortSelects(columns) {
  const pEl = document.getElementById('sort-primary');
  const sEl = document.getElementById('sort-secondary');
  if (!pEl || !sEl) return;
  const pPrev = pEl.value || 'ROW_INDEX';
  const sPrev = sEl.value || 'NONE';

  pEl.innerHTML = '<option value="ROW_INDEX">Original Excel Row #</option>';
  sEl.innerHTML = '<option value="NONE">Secondary: None</option><option value="ROW_INDEX">Original Excel Row #</option>';

  columns.forEach((c) => {
    const o1 = document.createElement('option');
    o1.value = c.key;
    o1.textContent = c.label;
    if (c.key === pPrev) o1.selected = true;
    pEl.appendChild(o1);

    const o2 = document.createElement('option');
    o2.value = c.key;
    o2.textContent = c.label;
    if (c.key === sPrev) o2.selected = true;
    sEl.appendChild(o2);
  });
}

function populateCustomPivotColumns(columns) {
  const rEl = document.getElementById('custom-pivot-row');
  const cEl = document.getElementById('custom-pivot-col');
  if (!rEl || !cEl) return;
  if (rEl.options.length > 0 && rEl.dataset.batchId === String(activeBatchId)) return;

  rEl.dataset.batchId = String(activeBatchId);
  rEl.innerHTML = '';
  cEl.innerHTML = '';
  columns.forEach((c, idx) => {
    const o1 = document.createElement('option');
    o1.value = c.key;
    o1.textContent = c.label;
    if (/work\s*ctr/i.test(c.label) || idx === 0) o1.selected = true;
    rEl.appendChild(o1);

    const o2 = document.createElement('option');
    o2.value = c.key;
    o2.textContent = c.label;
    if (/sla\s*status/i.test(c.label) || idx === 1) o2.selected = true;
    cEl.appendChild(o2);
  });
}

async function loadBatchView(resetYearToLatest = false) {
  if (!activeBatchId) return;
  await Promise.all([loadGridRows(true), loadAnalytics(resetYearToLatest)]);
}

async function loadGridRows(populateDropdowns = false) {
  if (!activeBatchId) return;
  const params = getFilterSortParams();
  params.set('page', String(currentPage));
  params.set('page_size', '500');
  params.set('category', currentCategory);

  const res = await fetch(`/api/batches/${activeBatchId}/rows?${params.toString()}`);
  if (!res.ok) {
    setFeedback('Failed to load converted rows from server.', true);
    return;
  }
  const data = await res.json();

  allColumnsMeta = data.allColumns || data.columns || [];
  totalRows = data.filteredRows;
  totalPages = data.totalPages;

  if (populateDropdowns && data.filterOptions) {
    populateSelectPreserve(document.getElementById('filter-area'), 'All Areas', data.filterOptions.areas);
    populateSelectPreserve(document.getElementById('filter-workctr'), 'All WorkCtr', data.filterOptions.workCenters);
    populateSelectPreserve(document.getElementById('filter-priority'), 'All Priorities', data.filterOptions.priorities);
    populateSelectPreserve(document.getElementById('filter-status2'), 'All Status 2', data.filterOptions.statuses);
    populateSelectPreserve(document.getElementById('filter-sla'), 'All SLA Status', data.filterOptions.slaStatuses);
    populateSelectPreserve(document.getElementById('filter-createdby'), 'All Created By', data.filterOptions.createdByList);
    populateSortSelects(allColumnsMeta);
    populateCustomPivotColumns(allColumnsMeta);
  }

  const startRow = totalRows === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const endRow = Math.min(data.page * data.pageSize, totalRows);
  document.getElementById('page-info').textContent = `Rows ${startRow.toLocaleString()}–${endRow.toLocaleString()} of ${totalRows.toLocaleString()} (${data.columns.length} cols)`;
  document.getElementById('prev-page').disabled = data.page <= 1;
  document.getElementById('next-page').disabled = data.page >= totalPages;

  const filteredExportBtn = document.getElementById('btn-filtered-excel');
  if (filteredExportBtn) {
    filteredExportBtn.textContent = `Export Filtered Excel (${totalRows.toLocaleString()})`;
  }

  const head = document.getElementById('reports-head');
  const sort1 = document.getElementById('sort-primary')?.value || 'ROW_INDEX';
  const dir1 = document.getElementById('sort-primary-dir')?.value || 'asc';

  head.innerHTML = `<tr><th class="sortable" data-sort-key="ROW_INDEX">#${sort1 === 'ROW_INDEX' ? (dir1 === 'asc' ? ' ▲' : ' ▼') : ''}</th>${data.columns
    .map((c) => {
      const marker = sort1 === c.key ? (dir1 === 'asc' ? ' ▲' : ' ▼') : '';
      return `<th class="sortable" data-sort-key="${escapeHtml(c.key)}" title="Click to sort by ${escapeHtml(c.label)}">${escapeHtml(c.label)}${marker}</th>`;
    })
    .join('')}</tr>`;

  head.querySelectorAll('th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sortKey;
      const pEl = document.getElementById('sort-primary');
      const dEl = document.getElementById('sort-primary-dir');
      if (pEl.value === key) {
        dEl.value = dEl.value === 'asc' ? 'desc' : 'asc';
      } else {
        pEl.value = key;
        dEl.value = 'asc';
      }
      currentPage = 1;
      loadGridRows(false);
    });
  });

  const body = document.getElementById('reports-body');
  if (data.rows.length === 0) {
    body.innerHTML = `<tr><td colspan="${data.columns.length + 1}">No rows match your current filter criteria.</td></tr>`;
    return;
  }

  body.innerHTML = data.rows
    .map((r, idx) => {
      const cellsHtml = data.columns
        .map((c) => {
          const val = r.cells[c.key];
          const text = val === null || val === undefined || val === '' ? '—' : String(val);
          let cls = c.isNumeric ? 'num tabular' : '';
          if (c.key.includes('sla_status')) {
            const low = text.toLowerCase();
            if (low.includes('overdue')) cls += ' status-overdue';
            else if (low.includes('on time')) cls += ' status-ontime';
          }
          return `<td class="${cls}" title="${escapeHtml(text)}">${escapeHtml(text)}</td>`;
        })
        .join('');
      return `<tr class="clickable-row" data-row-idx="${idx}"><td class="tabular">${r.rowIndex}</td>${cellsHtml}</tr>`;
    })
    .join('');

  body.querySelectorAll('tr.clickable-row').forEach((tr) => {
    tr.addEventListener('click', () => {
      const idx = Number(tr.dataset.rowIdx);
      const rowObj = data.rows[idx];
      if (rowObj) openRowModal(rowObj);
    });
  });
}

function openRowModal(rowObj) {
  const modal = document.getElementById('row-modal');
  const title = document.getElementById('row-modal-title');
  const body = document.getElementById('row-modal-body');
  if (!modal || !body) return;
  title.textContent = `Row #${rowObj.rowIndex} — Complete 40-Column Breakdown`;
  body.innerHTML = allColumnsMeta
    .map((c) => {
      const val = rowObj.cells[c.key];
      const text = val === null || val === undefined || val === '' ? '—' : String(val);
      return `<div class="row-kv"><div class="row-kv-label">${escapeHtml(c.label)}</div><div class="row-kv-val tabular">${escapeHtml(text)}</div></div>`;
    })
    .join('');
  modal.hidden = false;
}

function renderConnectedStatCards(an) {
  if (!an) return;
  const closedPct = an.filteredRows > 0 ? Math.round((an.closedCount / an.filteredRows) * 100) : 0;
  document.getElementById('stat-total-val').textContent = an.filteredRows.toLocaleString();
  document.getElementById('stat-closed-pct').textContent = `Closure Rate (${closedPct}%)`;
  document.getElementById('stat-closed-val').textContent = an.closedCount.toLocaleString();
  document.getElementById('stat-open-meta').textContent = `${an.openCount.toLocaleString()} open`;
  document.getElementById('stat-closed-bar').style.width = `${closedPct}%`;

  document.getElementById('stat-sla-pct').textContent = `SLA Compliance (${an.slaCompliancePct}%)`;
  document.getElementById('stat-ontime-val').textContent = an.onTimeCount.toLocaleString();
  document.getElementById('stat-overdue-meta').textContent = `${an.overdueCount.toLocaleString()} overdue`;
  document.getElementById('stat-sla-bar').style.width = `${an.slaCompliancePct}%`;

  document.getElementById('stat-elapsed-val').textContent = `${an.avgElapsedDays}d`;
  document.getElementById('stat-age-meta').textContent = `Avg request age: ${an.avgRequestAge}d`;
}

async function loadAnalytics(resetYearToLatest = false) {
  if (!activeBatchId) return;
  const yearSelect = document.getElementById('year-filter');
  const requestedYear = resetYearToLatest ? 'ALL' : (yearSelect?.value || 'ALL');

  const res = await fetch(`/api/batches/${activeBatchId}/analytics?year=${encodeURIComponent(requestedYear)}`);
  if (!res.ok) return;
  let data = await res.json();

  fullAnalyticsCache = data;
  renderConnectedStatCards(data);

  const years = data.availableYears || [];
  let chartData = data;
  if (resetYearToLatest && years.length > 0) {
    const latestYear = years[0];
    yearSelect.innerHTML = '';
    years.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = `Year ${y}`;
      if (y === latestYear) opt.selected = true;
      yearSelect.appendChild(opt);
    });
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.textContent = 'All Years Combined';
    yearSelect.appendChild(allOpt);

    const chartRes = await fetch(`/api/batches/${activeBatchId}/analytics?year=${encodeURIComponent(latestYear)}`);
    if (chartRes.ok) chartData = await chartRes.json();
  } else {
    yearSelect.innerHTML = '';
    years.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = `Year ${y}`;
      if (y === requestedYear) opt.selected = true;
      yearSelect.appendChild(opt);
    });
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.textContent = 'All Years Combined';
    if (requestedYear === 'ALL' || years.length === 0) allOpt.selected = true;
    yearSelect.appendChild(allOpt);
  }

  chartAnalyticsCache = chartData;
  await renderActivePivot();
  renderCharts(chartData);
}

async function renderActivePivot() {
  if (!fullAnalyticsCache) return;
  const builderEl = document.getElementById('custom-pivot-builder');
  if (builderEl) builderEl.hidden = currentPivotKey !== 'custom';

  let pivot = null;
  if (currentPivotKey === 'workcenter') pivot = fullAnalyticsCache.workCenterPivot;
  else if (currentPivotKey === 'prioritySla') pivot = fullAnalyticsCache.prioritySlaPivot;
  else if (currentPivotKey === 'priorityAgeing') pivot = fullAnalyticsCache.priorityAgeingPivot;
  else if (currentPivotKey === 'planner') pivot = fullAnalyticsCache.plannerCodingPivot;
  else if (currentPivotKey === 'custom' && activeBatchId) {
    const rKey = document.getElementById('custom-pivot-row')?.value || '';
    const cKey = document.getElementById('custom-pivot-col')?.value || '';
    const metric = document.getElementById('custom-pivot-metric')?.value || 'count';
    const res = await fetch(`/api/batches/${activeBatchId}/custom-pivot?rowKey=${encodeURIComponent(rKey)}&colKey=${encodeURIComponent(cKey)}&metric=${encodeURIComponent(metric)}`);
    pivot = await res.json();
  }

  renderPivotTable(pivot);
}

function renderPivotTable(pivot) {
  const head = document.getElementById('pivot-head');
  const body = document.getElementById('pivot-body');
  const foot = document.getElementById('pivot-foot');
  if (!pivot || !pivot.rows || pivot.rows.length === 0) {
    document.getElementById('pivot-meta').textContent = 'No matching pivot dimensions';
    head.innerHTML = '';
    body.innerHTML = '<tr><td>No pivot dimensions matched in this sheet.</td></tr>';
    if (foot) foot.innerHTML = '';
    return;
  }

  const isAvg = Boolean(pivot.isAverageMetric);
  const unit = isAvg ? 'd' : '';
  document.getElementById('pivot-meta').textContent = `${pivot.rowLabel} × ${pivot.colLabel} · ${pivot.grandTotal.toLocaleString()}${unit} total`;

  head.innerHTML = `<tr><th>${escapeHtml(pivot.rowLabel)}</th>${pivot.colValues
    .map((cv) => `<th class="num">${escapeHtml(cv)}</th>`)
    .join('')}<th class="num">${isAvg ? escapeHtml(pivot.metricLabel || 'Avg') : 'Row Total'}</th>${
    isAvg ? '' : '<th class="num">% of Total</th><th class="num">Overdue %</th>'
  }</tr>`;

  body.innerHTML = pivot.rows
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.rowValue)}</strong></td>
        ${pivot.colValues.map((cv) => `<td class="num tabular">${(r.cells[cv] ?? 0).toLocaleString()}${unit}</td>`).join('')}
        <td class="num tabular"><strong>${r.total.toLocaleString()}${unit}</strong></td>
        ${isAvg ? '' : `<td class="num tabular">${r.sharePct ?? 0}%</td><td class="num tabular">${r.overdueRate}%</td>`}
      </tr>
    `,
    )
    .join('');

  if (foot) {
    foot.innerHTML = `
      <tr>
        <td>Grand Total</td>
        ${pivot.colValues.map((cv) => `<td class="num tabular">${(pivot.colTotals?.[cv] ?? 0).toLocaleString()}${unit}</td>`).join('')}
        <td class="num tabular">${pivot.grandTotal.toLocaleString()}${unit}</td>
        ${isAvg ? '' : '<td class="num tabular">100.0%</td><td class="num tabular">—</td>'}
      </tr>
    `;
  }
}

function renderCharts(data) {
  if (typeof Chart === 'undefined' || !data) return;
  Object.values(charts).forEach((ch) => ch.destroy());
  charts = {};

  const legendOptions = {
    display: true,
    position: 'top',
    labels: {
      usePointStyle: true,
      boxWidth: 10,
      padding: 16,
      font: { weight: '700', size: 11 },
    },
  };

  // Chart 1: Intake & Closure Line
  const lineSeries =
    lineRangeMode === 'lastMonth'
      ? (data.dailySeries?.length ? data.dailySeries.slice(-30) : (data.monthlySeries || []).slice(-1))
      : lineRangeMode === 'sixMonths'
        ? (data.monthlySeries || []).slice(-6)
        : (data.monthlySeries || []);

  charts.monthlyLine = new Chart(document.getElementById('chart-monthly-line'), {
    type: 'line',
    data: {
      labels: lineSeries.map((m) => m.label),
      datasets: [
        {
          label: 'Total Intake',
          data: lineSeries.map((m) => m.total),
          borderColor: '#2563EB',
          backgroundColor: 'rgba(37, 99, 235, 0.14)',
          borderWidth: 2.5,
          fill: true,
          tension: 0.32,
        },
        {
          label: 'Closed',
          data: lineSeries.map((m) => m.closed),
          borderColor: '#0D9488',
          backgroundColor: 'rgba(13, 148, 136, 0.12)',
          borderWidth: 2.5,
          fill: true,
          tension: 0.32,
        },
        {
          label: 'Overdue',
          data: lineSeries.map((m) => m.overdue),
          borderColor: '#E11D48',
          backgroundColor: 'rgba(225, 29, 72, 0.12)',
          borderWidth: 2.5,
          fill: true,
          tension: 0.32,
        },
      ],
    },
    options: {
      responsive: true,
      animation: { duration: 480 },
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: legendOptions },
    },
  });

  // Chart 2: Work Center SLA Split Bar
  const wcBars = data.workCenterBars || [];
  charts.workCtrBar = new Chart(document.getElementById('chart-workctr-bar'), {
    type: 'bar',
    data: {
      labels: wcBars.map((w) => w.name),
      datasets: [
        { label: 'On Time', data: wcBars.map((w) => w.onTime), backgroundColor: '#0D9488', borderRadius: 5 },
        { label: 'Overdue', data: wcBars.map((w) => w.overdue), backgroundColor: '#E11D48', borderRadius: 5 },
        { label: 'Open / Other', data: wcBars.map((w) => w.other), backgroundColor: '#52525B', borderRadius: 5 },
      ],
    },
    options: {
      responsive: true,
      animation: { duration: 480 },
      plugins: { legend: legendOptions },
    },
  });

  // Chart 3: Weekly & Daily Operations (Last Week / Last Month / 3 Months / Full Year)
  let weeklySeries = [];
  if (weeklyRangeMode === 'lastWeek') {
    weeklySeries = data.dailySeries?.length ? data.dailySeries.slice(-7) : (data.weeklySeries || []).slice(-1);
  } else if (weeklyRangeMode === 'lastMonth') {
    weeklySeries = (data.weeklySeries || []).slice(-5);
  } else if (weeklyRangeMode === 'threeMonths') {
    weeklySeries = (data.weeklySeries || []).slice(-13);
  } else {
    weeklySeries = data.weeklySeries || [];
  }

  charts.weekly = new Chart(document.getElementById('chart-weekly'), {
    type: 'bar',
    data: {
      labels: weeklySeries.map((w) => w.label || w.key),
      datasets: [
        {
          label: weeklyRangeMode === 'lastWeek' ? 'Daily Intake' : 'Weekly Intake',
          data: weeklySeries.map((w) => w.total),
          backgroundColor: '#38BDF8',
          borderRadius: 5,
        },
        {
          label: 'Overdue Portion',
          data: weeklySeries.map((w) => w.overdue),
          backgroundColor: '#F43F5E',
          borderRadius: 5,
        },
        {
          label: 'Closed Trend',
          data: weeklySeries.map((w) => w.closed),
          type: 'line',
          borderColor: '#18181B',
          borderWidth: 2.5,
          tension: 0.3,
        },
      ],
    },
    options: {
      responsive: true,
      animation: { duration: 480 },
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: legendOptions },
    },
  });

  // Chart 4: SLA Compliance % (Last Month / 6 Months / Full Year)
  const slaSeries =
    slaRangeMode === 'lastMonth'
      ? (data.dailySeries?.length ? data.dailySeries.slice(-30) : (data.monthlySeries || []).slice(-1))
      : slaRangeMode === 'sixMonths'
        ? (data.monthlySeries || []).slice(-6)
        : (data.monthlySeries || []);

  charts.monthlySla = new Chart(document.getElementById('chart-monthly-sla'), {
    type: 'bar',
    data: {
      labels: slaSeries.map((m) => m.label),
      datasets: [
        { label: 'On Time SLA', data: slaSeries.map((m) => m.onTime), backgroundColor: '#10B981', yAxisID: 'y', borderRadius: 5 },
        { label: 'Overdue SLA', data: slaSeries.map((m) => m.overdue), backgroundColor: '#F43F5E', yAxisID: 'y', borderRadius: 5 },
        {
          label: 'SLA Adherence %',
          data: slaSeries.map((m) => m.slaCompliancePct),
          type: 'line',
          borderColor: '#F59E0B',
          backgroundColor: '#F59E0B',
          borderWidth: 2.5,
          tension: 0.3,
          yAxisID: 'y1',
        },
      ],
    },
    options: {
      responsive: true,
      animation: { duration: 480 },
      plugins: { legend: legendOptions },
      scales: {
        y: { position: 'left', stacked: true },
        y1: { position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false } },
      },
    },
  });
  const scopeDateText = data.monthlySeries?.length
    ? `${data.monthlySeries[0].label} – ${data.monthlySeries[data.monthlySeries.length - 1].label} (${data.filteredRows.toLocaleString()} rows)`
    : `${data.filteredRows.toLocaleString()} rows in active workbook`;
  const c1Meta = document.getElementById('chart1-scope-meta');
  const c3Meta = document.getElementById('chart3-scope-meta');
  const c4Meta = document.getElementById('chart4-scope-meta');
  if (c1Meta) c1Meta.textContent = scopeDateText;
  if (c3Meta) c3Meta.textContent = `Intake, Closed & Overdue · ${scopeDateText}`;
  if (c4Meta) c4Meta.textContent = `On Time vs. Overdue SLA % · ${scopeDateText}`;
}

async function confirmPendingBatch(navigateAfter = false) {
  if (!pendingBatchId) return;
  const res = await fetch(`/api/batches/${pendingBatchId}/confirm`, { method: 'POST' });
  if (!res.ok) {
    setFeedback('Could not confirm and save workbook to History.', true);
    return;
  }
  const confirmedId = pendingBatchId;
  setPendingBatchId(null);
  const modal = document.getElementById('conversion-confirm-modal');
  if (modal) modal.hidden = true;

  if (navigateAfter && pendingNavHref) {
    const dest = pendingNavHref;
    pendingNavHref = null;
    window.location.href = dest;
    return;
  }

  setFeedback('Workbook confirmed and saved to History.');
  await initBatches(confirmedId, null);
}

async function rejectPendingBatch() {
  const modal = document.getElementById('conversion-confirm-modal');
  if (modal) modal.hidden = true;
  pendingNavHref = null;

  if (pendingBatchId) {
    await fetch(`/api/batches/${pendingBatchId}`, { method: 'DELETE' });
  }
  setPendingBatchId(null);
  setFeedback('Pending workbook discarded. Please upload a corrected Excel or CSV file.');
  await initBatches(null, null);

  const picker = document.getElementById('excel-upload') || document.getElementById('excel-upload-empty');
  picker?.click();
}

function handleExcelUpload(file) {
  if (!file) return;
  setUploadOverlay(true, 10, `Uploading ${file.name}`, 'Sending workbook to Flask parser...');

  const form = new FormData();
  form.append('file', file);

  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/upload');

  xhr.upload.addEventListener('progress', (evt) => {
    if (evt.lengthComputable) {
      const pct = Math.min(55, Math.max(10, Math.round((evt.loaded / evt.total) * 55)));
      setUploadOverlay(true, pct, `Uploading ${file.name}`, 'Streaming workbook to Python backend...');
    }
  });

  xhr.upload.addEventListener('load', () => {
    setUploadOverlay(true, 72, `Parsing ${file.name}`, 'Extracting all columns A–AN and computing pivots...');
  });

  xhr.addEventListener('load', async () => {
    try {
      const data = JSON.parse(xhr.responseText);
      if (xhr.status >= 400) {
        setUploadOverlay(false);
        setFeedback(data.error || 'Upload failed.', true);
        return;
      }
      setUploadOverlay(true, 92, 'Rendering Data Grid & Pivots', `Loading ${data.rowCount.toLocaleString()} rows into Workspace...`);
      setPendingBatchId(data.id, data.fileName);
      await initBatches(data.id, data.id);
      setUploadOverlay(true, 100, 'Conversion Complete', `Loaded ${data.rowCount.toLocaleString()} items × ${data.columnCount} columns.`);
      setFeedback(`Loaded ${data.fileName}: ${data.rowCount.toLocaleString()} rows × ${data.columnCount} columns. Inspect below and confirm to save to History.`);
      setTimeout(() => setUploadOverlay(false), 260);
    } catch {
      setUploadOverlay(false);
      setFeedback('Failed to process server response.', true);
    }
  });

  xhr.addEventListener('error', () => {
    setUploadOverlay(false);
    setFeedback('Network error while uploading file.', true);
  });

  xhr.send(form);
}

function bindSegmentedRange(containerId, onSelect) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.querySelectorAll('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.range-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      onSelect(btn.dataset.range);
      if (chartAnalyticsCache) renderCharts(chartAnalyticsCache);
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initBatches();

  document.getElementById('batch-select')?.addEventListener('change', (e) => {
    activeBatchId = Number(e.target.value);
    currentPage = 1;
    loadBatchView(true);
  });

  document.getElementById('year-filter')?.addEventListener('change', () => {
    loadAnalytics(false);
  });

  // Search & Filter Dropdowns & Multi-Sort Controls
  const reloadGrid = () => {
    currentPage = 1;
    loadGridRows(false);
  };

  document.getElementById('table-search')?.addEventListener('input', reloadGrid);
  ['filter-area', 'filter-workctr', 'filter-priority', 'filter-status2', 'filter-sla', 'filter-createdby', 'sort-primary', 'sort-primary-dir', 'sort-secondary', 'sort-secondary-dir'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', reloadGrid);
  });

  document.getElementById('btn-clear-filters')?.addEventListener('click', () => {
    const search = document.getElementById('table-search');
    if (search) search.value = '';
    ['filter-area', 'filter-workctr', 'filter-priority', 'filter-status2', 'filter-sla', 'filter-createdby'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = 'ALL';
    });
    document.getElementById('sort-primary').value = 'ROW_INDEX';
    document.getElementById('sort-primary-dir').value = 'asc';
    document.getElementById('sort-secondary').value = 'NONE';
    document.getElementById('sort-secondary-dir').value = 'asc';
    reloadGrid();
  });

  // Connected Stat Card quick-filters
  document.getElementById('stat-card-all')?.addEventListener('click', () => {
    document.getElementById('filter-status2').value = 'ALL';
    document.getElementById('filter-sla').value = 'ALL';
    reloadGrid();
  });
  document.getElementById('stat-card-closed')?.addEventListener('click', () => {
    const st = document.getElementById('filter-status2');
    st.value = st.value === 'Open' ? 'Closed' : 'Open';
    document.getElementById('filter-sla').value = 'ALL';
    reloadGrid();
  });
  document.getElementById('stat-card-sla')?.addEventListener('click', () => {
    const sla = document.getElementById('filter-sla');
    sla.value = sla.value === 'OVERDUE' ? 'ON TIME' : 'OVERDUE';
    document.getElementById('filter-status2').value = 'ALL';
    reloadGrid();
  });

  // Category Tabs A–AN
  document.querySelectorAll('.cat-tab[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cat-tab[data-category]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentCategory = btn.dataset.category;
      loadGridRows(false);
    });
  });

  // Pivot Tabs + Custom Builder
  document.querySelectorAll('.cat-tab[data-pivot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cat-tab[data-pivot]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentPivotKey = btn.dataset.pivot;
      renderActivePivot();
    });
  });
  ['custom-pivot-row', 'custom-pivot-col', 'custom-pivot-metric'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', renderActivePivot);
  });

  // Chart Range Selectors
  bindSegmentedRange('line-range-tabs', (val) => { lineRangeMode = val; });
  bindSegmentedRange('weekly-range-tabs', (val) => { weeklyRangeMode = val; });
  bindSegmentedRange('sla-range-tabs', (val) => { slaRangeMode = val; });

  // Pagination & Jump
  document.getElementById('prev-page')?.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      loadGridRows(false);
    }
  });
  document.getElementById('next-page')?.addEventListener('click', () => {
    if (currentPage < totalPages) {
      currentPage++;
      loadGridRows(false);
    }
  });
  document.getElementById('jump-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = Number(document.getElementById('jump-row-input').value);
    if (n >= 1 && totalRows > 0) {
      currentPage = Math.min(totalPages, Math.max(1, Math.ceil(n / 500)));
      loadGridRows(false);
    }
  });

  // Row Inspector Close
  document.getElementById('row-modal-close')?.addEventListener('click', () => {
    document.getElementById('row-modal').hidden = true;
  });
  document.getElementById('row-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'row-modal') e.target.hidden = true;
  });

  // Filtered & Full Exports
  document.getElementById('btn-export-excel')?.addEventListener('click', () => {
    if (activeBatchId) window.location.href = `/api/batches/${activeBatchId}/export/excel`;
  });
  document.getElementById('btn-export-pdf')?.addEventListener('click', () => {
    if (activeBatchId) window.location.href = `/api/batches/${activeBatchId}/export/pdf`;
  });
  document.getElementById('btn-filtered-excel')?.addEventListener('click', () => {
    if (!activeBatchId) return;
    const params = getFilterSortParams();
    window.location.href = `/api/batches/${activeBatchId}/export/excel?${params.toString()}`;
  });
  document.getElementById('btn-filtered-pdf')?.addEventListener('click', () => {
    if (!activeBatchId) return;
    const params = getFilterSortParams();
    window.location.href = `/api/batches/${activeBatchId}/export/pdf?${params.toString()}`;
  });

  // File Upload inputs & Drag-and-Drop
  document.getElementById('excel-upload')?.addEventListener('change', (e) => {
    handleExcelUpload(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('excel-upload-empty')?.addEventListener('change', (e) => {
    handleExcelUpload(e.target.files[0]);
    e.target.value = '';
  });

  const contentEl = document.querySelector('.content');
  if (contentEl) {
    contentEl.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    contentEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const dropped = e.dataTransfer?.files?.[0];
      if (dropped) handleExcelUpload(dropped);
    });
  }

  // Pending Conversion Review & Navigation Confirmation Modal
  document.getElementById('btn-confirm-save')?.addEventListener('click', () => confirmPendingBatch(false));
  document.getElementById('btn-reject-reupload')?.addEventListener('click', () => rejectPendingBatch());
  document.getElementById('modal-btn-confirm-save')?.addEventListener('click', () => confirmPendingBatch(true));
  document.getElementById('modal-btn-reject-reupload')?.addEventListener('click', () => rejectPendingBatch());
  document.getElementById('modal-btn-keep-reviewing')?.addEventListener('click', () => {
    pendingNavHref = null;
    document.getElementById('conversion-confirm-modal').hidden = true;
  });
  document.getElementById('conversion-confirm-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'conversion-confirm-modal') {
      pendingNavHref = null;
      e.target.hidden = true;
    }
  });

  document.querySelectorAll('a[data-guard-nav="true"]').forEach((link) => {
    link.addEventListener('click', (e) => {
      const href = link.getAttribute('href');
      if (!pendingBatchId || !href || href === '/reports') return;
      e.preventDefault();
      pendingNavHref = href;
      const modal = document.getElementById('conversion-confirm-modal');
      if (modal) modal.hidden = false;
    });
  });
});
