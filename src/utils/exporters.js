import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { computeBatchAnalytics, resolveSchemaKeys } from './analytics.js';

function appendPivotToExcel(rowsOut, pivot) {
  rowsOut.push([`Pivot: ${pivot.rowFieldLabel} × ${pivot.colFieldLabel} (${pivot.metricLabel})`]);
  rowsOut.push([pivot.rowFieldLabel, ...pivot.colValues, 'Row Total', '% of Total', 'Overdue %']);
  for (const r of pivot.rows) {
    rowsOut.push([
      r.rowValue,
      ...pivot.colValues.map((cv) => r.cells[cv] ?? 0),
      r.total,
      `${r.sharePct}%`,
      `${r.overdueRate}%`,
    ]);
  }
  rowsOut.push([
    'Grand Total',
    ...pivot.colValues.map((cv) => pivot.colTotals[cv] ?? 0),
    pivot.grandTotal,
    '100.0%',
    '',
  ]);
}

export function exportBatchToPdf(batch, filteredRowsOverride, filterSummary) {
  const effectiveBatch = filteredRowsOverride
    ? { ...batch, rows: filteredRowsOverride, rowCount: filteredRowsOverride.length }
    : batch;

  const analytics = computeBatchAnalytics(effectiveBatch, 'ALL');
  const keys = resolveSchemaKeys(effectiveBatch.columns);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  const title = filteredRowsOverride
    ? `LedgerGrid Filtered Report — ${effectiveBatch.fileName}`
    : `LedgerGrid Operations Report — ${effectiveBatch.fileName}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(9, 9, 11);
  doc.text(title, 40, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(82, 82, 91);
  const scopeText = filterSummary ? `   |   Scope: ${filterSummary}` : '';
  doc.text(
    `Sheet: ${effectiveBatch.sheetName}   |   Items: ${effectiveBatch.rowCount.toLocaleString()}   |   Columns: ${effectiveBatch.columnCount}${scopeText}   |   Generated: ${new Date().toLocaleString()}`,
    40,
    60,
  );

  autoTable(doc, {
    startY: 76,
    head: [['Items', 'Closed Orders', 'Open Backlog', 'On Time SLA', 'Overdue SLA', 'SLA Compliance', 'Avg Elapsed (d)']],
    body: [
      [
        analytics.totalRows.toLocaleString(),
        analytics.closedCount.toLocaleString(),
        analytics.openCount.toLocaleString(),
        analytics.onTimeCount.toLocaleString(),
        analytics.overdueCount.toLocaleString(),
        `${analytics.slaCompliancePct}%`,
        `${analytics.avgElapsedDays} d`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [9, 9, 11], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 10, fontStyle: 'bold', textColor: [9, 9, 11] },
    margin: { left: 40, right: 40 },
  });

  const wcPivot = analytics.workCenterPivot;
  if (wcPivot.rows.length > 0) {
    const yAfterKpi = doc.lastAutoTable?.finalY ?? 140;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Pivot Summary — Main WorkCtr × SLA Status', 40, yAfterKpi + 24);

    autoTable(doc, {
      startY: yAfterKpi + 32,
      head: [[wcPivot.rowFieldLabel, ...wcPivot.colValues, 'Row Total', '% of Total', 'Overdue %']],
      body: [
        ...wcPivot.rows.map((r) => [
          r.rowValue,
          ...wcPivot.colValues.map((cv) => (r.cells[cv] ?? 0).toLocaleString()),
          r.total.toLocaleString(),
          `${r.sharePct}%`,
          `${r.overdueRate}%`,
        ]),
        [
          'Grand Total',
          ...wcPivot.colValues.map((cv) => (wcPivot.colTotals[cv] ?? 0).toLocaleString()),
          wcPivot.grandTotal.toLocaleString(),
          '100.0%',
          '—',
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: [24, 24, 27], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5 },
      margin: { left: 40, right: 40 },
    });
  }

  if (analytics.monthlySeries.length > 0) {
    const yAfterWc = doc.lastAutoTable?.finalY ?? 260;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Monthly Trend Summary (Latest Periods)', 40, yAfterWc + 24);

    autoTable(doc, {
      startY: yAfterWc + 32,
      head: [['Month', 'Total Intake', 'Closed', 'On Time', 'Overdue', 'SLA Compliance %', 'Avg Elapsed (d)']],
      body: analytics.monthlySeries.slice(-18).map((m) => [
        m.label,
        m.total.toLocaleString(),
        m.closed.toLocaleString(),
        m.onTime.toLocaleString(),
        m.overdue.toLocaleString(),
        `${m.slaCompliancePct}%`,
        `${m.avgElapsed}`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [39, 39, 42], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5 },
      margin: { left: 40, right: 40 },
    });
  }

  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(9, 9, 11);
  doc.text(
    `Work Order Records (First ${Math.min(120, effectiveBatch.rowCount)} of ${effectiveBatch.rowCount.toLocaleString()} Items)`,
    40,
    40,
  );

  const previewCols = [
    { key: keys.notificationKey || effectiveBatch.columns[0]?.key, label: 'Notification' },
    { key: keys.areaKey, label: 'Area' },
    { key: keys.workCenterKey, label: 'WorkCtr' },
    { key: keys.priorityKey, label: 'Priority' },
    { key: keys.status2Key, label: 'Status 2' },
    { key: keys.slaStatusKey, label: 'SLA Status' },
    { key: keys.elapsedKey, label: 'Elapsed' },
    { key: keys.notifDateKey, label: 'Notif.date' },
    { key: keys.descriptionKey, label: 'Description' },
  ].filter((c) => Boolean(c.key));

  autoTable(doc, {
    startY: 54,
    head: [previewCols.map((c) => c.label)],
    body: effectiveBatch.rows
      .slice(0, 120)
      .map((r) => previewCols.map((c) => String(r.cells[c.key] ?? '—').slice(0, 48))),
    theme: 'grid',
    headStyles: { fillColor: [9, 9, 11], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    margin: { left: 40, right: 40 },
  });

  const safeBase = effectiveBatch.fileName.replace(/\.[^.]+$/, '');
  const suffix = filteredRowsOverride ? 'Filtered_Report' : 'Monthly_Report';
  doc.save(`${safeBase}_${suffix}.pdf`);
}

export function exportBatchToExcelReport(batch, filteredRowsOverride, filterSummary) {
  const effectiveBatch = filteredRowsOverride
    ? { ...batch, rows: filteredRowsOverride, rowCount: filteredRowsOverride.length }
    : batch;

  const analytics = computeBatchAnalytics(effectiveBatch, 'ALL');
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    [filteredRowsOverride ? 'LedgerGrid Operations — Filtered Report Data' : 'LedgerGrid Operations — Monthly Report Data'],
    ['Source File', effectiveBatch.fileName, 'Sheet', effectiveBatch.sheetName, 'Uploaded At', effectiveBatch.uploadedAt],
    ...(filterSummary ? [['Active Filter Scope', filterSummary]] : []),
    ['Items', analytics.totalRows, 'Closed', analytics.closedCount, 'Open Backlog', analytics.openCount],
    ['On Time SLA', analytics.onTimeCount, 'Overdue SLA', analytics.overdueCount, 'SLA Compliance %', analytics.slaCompliancePct],
    ['Avg Elapsed to Closure (days)', analytics.avgElapsedDays, 'Avg Request Age (days)', analytics.avgRequestAge],
    [],
  ];

  appendPivotToExcel(summaryRows, analytics.workCenterPivot);
  summaryRows.push([]);
  appendPivotToExcel(summaryRows, analytics.prioritySlaPivot);
  summaryRows.push([]);
  appendPivotToExcel(summaryRows, analytics.priorityAgeingPivot);

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Monthly Report Data');

  const trendRows = [
    ['Monthly Trend Breakdown'],
    ['Period Key', 'Month', 'Total Intake', 'Closed', 'On Time', 'Overdue', 'SLA Compliance %', 'Avg Elapsed (d)'],
    ...analytics.monthlySeries.map((m) => [
      m.key,
      m.label,
      m.total,
      m.closed,
      m.onTime,
      m.overdue,
      m.slaCompliancePct,
      m.avgElapsed,
    ]),
    [],
    ['Weekly Trend Breakdown (ISO Week)'],
    ['Week Key', 'Week Label', 'Total Intake', 'Closed', 'On Time', 'Overdue', 'SLA Compliance %', 'Avg Elapsed (d)'],
    ...analytics.weeklySeries.map((w) => [
      w.key,
      w.label,
      w.total,
      w.closed,
      w.onTime,
      w.overdue,
      w.slaCompliancePct,
      w.avgElapsed,
    ]),
  ];
  const wsTrends = XLSX.utils.aoa_to_sheet(trendRows);
  XLSX.utils.book_append_sheet(wb, wsTrends, 'Weekly & Monthly Trends');

  const rawHeader = effectiveBatch.columns.map((c) => c.label);
  const rawBody = effectiveBatch.rows.map((r) => effectiveBatch.columns.map((c) => r.cells[c.key] ?? ''));
  const wsRaw = XLSX.utils.aoa_to_sheet([rawHeader, ...rawBody]);
  XLSX.utils.book_append_sheet(wb, wsRaw, 'Raw Data');

  const safeBase = effectiveBatch.fileName.replace(/\.[^.]+$/, '');
  const suffix = filteredRowsOverride ? 'Filtered_Report' : 'Converted_Report';
  XLSX.writeFile(wb, `${safeBase}_${suffix}.xlsx`);
}
