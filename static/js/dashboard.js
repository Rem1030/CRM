let allBatches = [];
let activeHistoryPeriod = 'all';
let staticHistoryChart = null;
let dynamicHistoryChart = null;

function formatDelta(n, suffix = '') {
  if (n > 0) return `+${n.toLocaleString()}${suffix}`;
  if (n < 0) return `${n.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

function renderAllSummaryBanner(summary) {
  const el = document.getElementById('history-all-summary');
  if (!el || !summary) return;
  el.innerHTML = [
    { label: 'Total Saved Rows', val: (summary.total || 0).toLocaleString() },
    { label: 'Closed Items', val: (summary.closed || 0).toLocaleString() },
    { label: 'Open Backlog', val: (summary.open || 0).toLocaleString() },
    { label: 'On Time SLA', val: (summary.onTime || 0).toLocaleString(), cls: 'status-ontime' },
    { label: 'Overdue SLA', val: (summary.overdue || 0).toLocaleString(), cls: 'status-overdue' },
  ]
    .map(
      (item) => `
      <div class="history-sum-pill">
        <div class="muted-meta"><strong>${item.label}</strong></div>
        <div class="kpi-value tabular ${item.cls || ''}" style="font-size:1.25rem; margin-top:4px;">${item.val}</div>
      </div>`,
    )
    .join('');
}

function setHistoryPeriod(period) {
  activeHistoryPeriod = activeHistoryPeriod === period ? 'all' : period;
  document.querySelectorAll('[data-history-period]').forEach((btn) => {
    btn.classList.toggle('active-filter', btn.dataset.historyPeriod === activeHistoryPeriod);
  });
  const labelEl = document.getElementById('history-period-label');
  const showAllBtn = document.getElementById('history-show-all-btn');
  if (labelEl) {
    if (activeHistoryPeriod === 'today') labelEl.textContent = 'Filtered: Uploaded Today';
    else if (activeHistoryPeriod === 'week') labelEl.textContent = 'Filtered: Past 7 Days';
    else if (activeHistoryPeriod === 'month') labelEl.textContent = 'Filtered: Past 30 Days';
    else labelEl.textContent = 'Showing all confirmed uploads';
  }
  if (showAllBtn) showAllBtn.hidden = activeHistoryPeriod === 'all';
  renderHistoryTable();
}

async function loadDashboard() {
  const res = await fetch('/api/dashboard');
  if (!res.ok) return;
  const data = await res.json();

  document.getElementById('today-count').textContent = data.todayCount.toLocaleString();
  document.getElementById('today-rows').textContent = `${data.todayRows.toLocaleString()} segregated rows`;
  document.getElementById('week-count').textContent = data.weekCount.toLocaleString();
  document.getElementById('week-rows').textContent = `${data.weekRows.toLocaleString()} segregated rows`;
  document.getElementById('month-count').textContent = data.monthCount.toLocaleString();
  document.getElementById('month-rows').textContent = `${data.monthRows.toLocaleString()} segregated rows`;

  allBatches = data.recentBatches || [];
  renderAllSummaryBanner(data.allSummary);
  renderHistoryTable();
  setupBatchDiffSelectors();
  renderHistoryGraphs(data.batchComparisons || []);
}

function renderHistoryTable() {
  const q = (document.getElementById('history-search')?.value || '').trim().toLowerCase();
  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  let filtered = allBatches;
  if (activeHistoryPeriod !== 'all') {
    const days = activeHistoryPeriod === 'today' ? 0 : activeHistoryPeriod === 'week' ? 6 : 29;
    const cutoffMs = startOfToday.getTime() - days * 86400000;
    filtered = filtered.filter((b) => {
      const uploadedMs = new Date(b.uploadedAt).getTime();
      return !Number.isNaN(uploadedMs) && uploadedMs >= cutoffMs;
    });
  }

  if (q) {
    filtered = filtered.filter(
      (b) =>
        b.fileName.toLowerCase().includes(q) ||
        b.sheetName.toLowerCase().includes(q) ||
        String(b.rowCount).includes(q),
    );
  }

  const tbody = document.getElementById('recent-batches-body');
  if (filtered.length === 0) {
    tbody.innerHTML =
      activeHistoryPeriod !== 'all' || q
        ? '<tr><td colspan="6">No confirmed Excel batches match this History filter.</td></tr>'
        : '<tr><td colspan="6">No Excel files uploaded yet. Open Workspace to upload a workbook.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (b) => `
      <tr>
        <td><strong>${escapeHtml(b.fileName)}</strong></td>
        <td>${escapeHtml(b.sheetName)}</td>
        <td class="num tabular">${Number(b.rowCount).toLocaleString()}</td>
        <td class="num tabular">${b.columnCount}</td>
        <td class="tabular">${new Date(b.uploadedAt).toLocaleString()}</td>
        <td class="num no-print">
          <a href="/reports?batch=${b.id}" class="btn-sm">Workspace</a>
          <a href="/api/batches/${b.id}/export/pdf" class="btn-sm">Print PDF</a>
          <a href="/api/batches/${b.id}/export/excel" class="btn-sm">Convert to Excel Report</a>
        </td>
      </tr>
    `,
    )
    .join('');
}

function setupBatchDiffSelectors() {
  const panel = document.getElementById('batch-diff-panel');
  const baseEl = document.getElementById('diff-baseline');
  const targEl = document.getElementById('diff-target');
  if (!panel || !baseEl || !targEl) return;

  if (allBatches.length < 2) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;

  const opts = allBatches.map((b) => `<option value="${b.id}">${escapeHtml(b.fileName)} (${b.rowCount.toLocaleString()} rows)</option>`).join('');
  baseEl.innerHTML = opts;
  targEl.innerHTML = opts;
  targEl.value = String(allBatches[0].id);
  baseEl.value = String(allBatches[1].id);
  loadBatchDiff();
}

async function loadBatchDiff() {
  const baseId = document.getElementById('diff-baseline')?.value;
  const targetId = document.getElementById('diff-target')?.value;
  if (!baseId || !targetId) return;

  const res = await fetch(`/api/batches/diff?base=${encodeURIComponent(baseId)}&target=${encodeURIComponent(targetId)}`);
  if (!res.ok) return;
  const d = await res.json();

  document.getElementById('diff-kpi-strip').innerHTML = [
    { label: 'Total Rows', val: d.targetTotal.toLocaleString(), delta: formatDelta(d.deltaTotal), cls: '' },
    { label: 'Closed Items', val: d.targetClosed.toLocaleString(), delta: formatDelta(d.deltaClosed), cls: d.deltaClosed >= 0 ? 'delta-pos' : 'delta-neg' },
    { label: 'Open Backlog', val: d.targetOpen.toLocaleString(), delta: formatDelta(d.deltaOpen), cls: d.deltaOpen <= 0 ? 'delta-pos' : 'delta-neg' },
    { label: 'Overdue SLA', val: d.targetOverdue.toLocaleString(), delta: formatDelta(d.deltaOverdue), cls: d.deltaOverdue <= 0 ? 'delta-pos' : 'delta-neg' },
    { label: 'SLA Compliance', val: `${d.targetCompliancePct}%`, delta: formatDelta(d.deltaCompliancePct, '%'), cls: d.deltaCompliancePct >= 0 ? 'delta-pos' : 'delta-neg' },
  ]
    .map(
      (k) => `
      <div class="diff-kpi-box">
        <div class="muted-meta"><strong>${k.label}</strong></div>
        <div class="kpi-value tabular" style="font-size:1.35rem">${k.val}</div>
        <div class="tabular ${k.cls}" style="font-size:0.78rem; margin-top:4px;">${k.delta} vs baseline</div>
      </div>`,
    )
    .join('');

  const notifStrip = document.getElementById('diff-notif-strip');
  if (d.hasNotificationIds) {
    notifStrip.hidden = false;
    notifStrip.innerHTML = `
      <span>Notification ID Diff:</span>
      <span class="status-ontime tabular">+${d.addedNotifications.toLocaleString()} Added</span>
      <span class="status-overdue tabular">-${d.removedNotifications.toLocaleString()} Removed</span>
      <span class="tabular">Newly Closed: ${d.newlyClosedCount.toLocaleString()}</span>
      <span class="status-overdue tabular">Newly Overdue: ${d.newlyOverdueCount.toLocaleString()}</span>
      <span class="muted-meta tabular">Unchanged: ${d.unchangedCount.toLocaleString()}</span>
    `;
  } else {
    notifStrip.hidden = true;
  }

  const wcBody = document.getElementById('diff-wc-body');
  wcBody.innerHTML = (d.workCenterDiffs || [])
    .map(
      (w) => `
      <tr>
        <td><strong>${escapeHtml(w.name)}</strong></td>
        <td class="num tabular">${w.baselineTotal.toLocaleString()}</td>
        <td class="num tabular">${w.targetTotal.toLocaleString()}</td>
        <td class="num tabular ${w.deltaTotal > 0 ? 'delta-pos' : w.deltaTotal < 0 ? 'delta-neg' : ''}">${formatDelta(w.deltaTotal)}</td>
        <td class="num tabular ${w.deltaOverdue <= 0 ? 'delta-pos' : 'delta-neg'}">${formatDelta(w.deltaOverdue)}</td>
        <td class="num tabular ${w.deltaCompliancePct >= 0 ? 'delta-pos' : 'delta-neg'}">${w.targetCompliancePct}% (${formatDelta(w.deltaCompliancePct, '%')})</td>
      </tr>`,
    )
    .join('');
}

function renderHistoryGraphs(comparisons) {
  const section = document.getElementById('history-graphs-section');
  if (!section || typeof Chart === 'undefined') return;

  if (allBatches.length === 0) {
    section.hidden = true;
    return;
  }
  section.hidden = false;

  if (staticHistoryChart) staticHistoryChart.destroy();
  staticHistoryChart = new Chart(document.getElementById('history-static-chart'), {
    type: 'bar',
    data: {
      labels: comparisons.map((c) => c.name),
      datasets: [
        { label: 'Total Rows', data: comparisons.map((c) => c.total), backgroundColor: '#18181B', borderRadius: 5 },
        { label: 'On Time SLA', data: comparisons.map((c) => c.onTime), backgroundColor: '#0D9488', borderRadius: 5 },
        { label: 'Overdue SLA', data: comparisons.map((c) => c.overdue), backgroundColor: '#E11D48', borderRadius: 5 },
      ],
    },
    options: {
      responsive: true,
      animation: { duration: 480 },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: { usePointStyle: true, boxWidth: 9, font: { weight: '700', size: 11 } },
        },
      },
    },
  });

  const batchSelect = document.getElementById('history-graph-batch');
  if (batchSelect) {
    const prev = batchSelect.value;
    batchSelect.innerHTML = allBatches.map((b) => `<option value="${b.id}">${escapeHtml(b.fileName)}</option>`).join('');
    if (prev && allBatches.some((b) => String(b.id) === prev)) {
      batchSelect.value = prev;
    }
  }

  loadDynamicHistoryGraph();
}

async function loadDynamicHistoryGraph() {
  const batchSelect = document.getElementById('history-graph-batch');
  const yearSelect = document.getElementById('history-graph-year');
  const typeSelect = document.getElementById('history-graph-type');
  const granSelect = document.getElementById('history-graph-granularity');
  if (!batchSelect || !batchSelect.value) return;

  const batchId = batchSelect.value;
  let requestedYear = yearSelect?.value || '';

  const res = await fetch(`/api/batches/${batchId}/analytics?year=${encodeURIComponent(requestedYear || 'ALL')}`);
  let data = await res.json();
  const years = data.availableYears || [];

  if (!requestedYear && years.length > 0) {
    requestedYear = years[0];
    if (years.length > 1 || requestedYear !== 'ALL') {
      const scopedRes = await fetch(`/api/batches/${batchId}/analytics?year=${encodeURIComponent(requestedYear)}`);
      data = await scopedRes.json();
    }
  }

  if (yearSelect) {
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
    allOpt.textContent = 'All Years';
    if (!requestedYear || requestedYear === 'ALL') allOpt.selected = true;
    yearSelect.appendChild(allOpt);
  }

  const chartType = typeSelect?.value === 'bar' ? 'bar' : 'line';
  const gran = granSelect?.value || 'monthly';
  let series = data.monthlySeries || [];
  if (gran === 'lastWeek') {
    series = data.dailySeries?.length ? data.dailySeries.slice(-7) : (data.weeklySeries || []).slice(-1);
  } else if (gran === 'lastMonth') {
    series = (data.weeklySeries || []).slice(-5);
  }

  const titleEl = document.getElementById('history-dynamic-title');
  if (titleEl) titleEl.textContent = `Report Timeline — Dynamic ${chartType === 'bar' ? 'Bar' : 'Line'} Graph`;

  if (dynamicHistoryChart) dynamicHistoryChart.destroy();
  dynamicHistoryChart = new Chart(document.getElementById('history-dynamic-chart'), {
    type: chartType,
    data: {
      labels: series.map((d) => d.label),
      datasets: [
        {
          label: 'Total',
          data: series.map((d) => d.total),
          borderColor: '#2563EB',
          backgroundColor: chartType === 'bar' ? '#2563EB' : 'rgba(37, 99, 235, 0.14)',
          borderWidth: 2.5,
          fill: chartType === 'line',
          tension: 0.3,
          borderRadius: 5,
        },
        {
          label: 'On Time',
          data: series.map((d) => d.onTime),
          borderColor: '#0D9488',
          backgroundColor: chartType === 'bar' ? '#0D9488' : 'rgba(13, 148, 136, 0.12)',
          borderWidth: 2.5,
          fill: chartType === 'line',
          tension: 0.3,
          borderRadius: 5,
        },
        {
          label: 'Overdue',
          data: series.map((d) => d.overdue),
          borderColor: '#E11D48',
          backgroundColor: chartType === 'bar' ? '#E11D48' : 'rgba(225, 29, 72, 0.12)',
          borderWidth: 2.5,
          fill: chartType === 'line',
          tension: 0.3,
          borderRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      animation: { duration: 480 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: { usePointStyle: true, boxWidth: 9, font: { weight: '700', size: 11 } },
        },
      },
    },
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadDashboard();
  document.getElementById('history-search')?.addEventListener('input', renderHistoryTable);
  document.querySelectorAll('[data-history-period]').forEach((btn) => {
    btn.addEventListener('click', () => setHistoryPeriod(btn.dataset.historyPeriod));
  });
  document.getElementById('history-show-all-btn')?.addEventListener('click', () => {
    activeHistoryPeriod = 'all';
    document.querySelectorAll('[data-history-period]').forEach((b) => b.classList.remove('active-filter'));
    const labelEl = document.getElementById('history-period-label');
    if (labelEl) labelEl.textContent = 'Showing all confirmed uploads';
    document.getElementById('history-show-all-btn').hidden = true;
    renderHistoryTable();
  });
  document.getElementById('diff-baseline')?.addEventListener('change', loadBatchDiff);
  document.getElementById('diff-target')?.addEventListener('change', loadBatchDiff);
  document.getElementById('diff-swap-btn')?.addEventListener('click', () => {
    const b = document.getElementById('diff-baseline');
    const t = document.getElementById('diff-target');
    const tmp = b.value;
    b.value = t.value;
    t.value = tmp;
    loadBatchDiff();
  });
  document.getElementById('history-graph-batch')?.addEventListener('change', () => {
    const yr = document.getElementById('history-graph-year');
    if (yr) yr.value = '';
    loadDynamicHistoryGraph();
  });
  document.getElementById('history-graph-year')?.addEventListener('change', loadDynamicHistoryGraph);
  document.getElementById('history-graph-type')?.addEventListener('change', loadDynamicHistoryGraph);
  document.getElementById('history-graph-granularity')?.addEventListener('change', loadDynamicHistoryGraph);
});
