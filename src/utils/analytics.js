import { formatExcelSerialDate } from './categories.js';

function findColumnKey(columns, patterns) {
  for (const pat of patterns) {
    const match = columns.find((c) => pat.test(c.label.trim().toLowerCase()));
    if (match) return match.key;
  }
  return null;
}

export function parseFlexibleDate(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    const formatted = formatExcelSerialDate(raw);
    if (formatted) raw = formatted;
    else return null;
  }
  const s = String(raw).trim();
  if (!s || s === '00000000' || s === '—') return null;

  if (/^\d{8}$/.test(s)) {
    const y = Number(s.slice(0, 4));
    const m = Number(s.slice(4, 6));
    const d = Number(s.slice(6, 8));
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, m - 1, d));
    }
  }

  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (slashMatch) {
    const m = Number(slashMatch[1]);
    const d = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, m - 1, d));
    }
  }

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, m - 1, d));
    }
  }

  return null;
}

function getISOWeekInfo(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const isoYear = target.getUTCFullYear();
  const monday = new Date(date.getTime());
  const d = monday.getUTCDay() || 7;
  monday.setUTCDate(monday.getUTCDate() - d + 1);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const shortDate = `${monthNames[monday.getUTCMonth()]} ${monday.getUTCDate()}`;
  return {
    key: `${isoYear}-W${String(weekNo).padStart(2, '0')}`,
    label: `W${String(weekNo).padStart(2, '0')} (${shortDate})`,
  };
}

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

export function resolveSchemaKeys(columns) {
  return {
    workCenterKey: findColumnKey(columns, [/^main\s*workctr$/, /work\s*ctr/, /workcenter/, /dept|department|category|group/]),
    priorityKey: findColumnKey(columns, [/^priority$/, /priorit/]),
    slaStatusKey: findColumnKey(columns, [/^sla\s*status$/, /sla\s*adherence/]),
    status2Key: findColumnKey(columns, [/^status\s*2$/, /^status$/, /^user\s*status$/]),
    ageingKey: findColumnKey(columns, [/^ageing$/, /^aging$/]),
    plannerKey: findColumnKey(columns, [/^planner\s*group$/, /planner/]),
    codingKey: findColumnKey(columns, [/^coding\s*code\s*txt$/, /coding/, /^notifictn\s*type$/]),
    areaKey: findColumnKey(columns, [/^area$/, /region|site/]),
    elapsedKey: findColumnKey(columns, [/^elapsed\s*to\s*closure$/, /elapsed/, /lead\s*time/]),
    requestAgeKey: findColumnKey(columns, [/^request\s*age$/, /^prf\s*age$/]),
    notifDateKey: findColumnKey(columns, [/^notif\.?\s*date$/, /created/, /^date$/]),
    completnDateKey: findColumnKey(columns, [/^completn\s*date$/, /completion\s*date/]),
    yearKey: findColumnKey(columns, [/^year$/, /^year2$/]),
    monthKey: findColumnKey(columns, [/^month$/]),
    notificationKey: findColumnKey(columns, [/^notification$/, /^id$/]),
    descriptionKey: findColumnKey(columns, [/^description$/, /^description2$/]),
    reportedByKey: findColumnKey(columns, [/^reported\s*by$/]),
    createdByKey: findColumnKey(columns, [/^created\s*by$/]),
  };
}

function classifyRowOutcome(row, keys) {
  const statusVal = keys.status2Key ? String(row.cells[keys.status2Key] ?? '').trim().toLowerCase() : '';
  const slaVal = keys.slaStatusKey ? String(row.cells[keys.slaStatusKey] ?? '').trim().toLowerCase() : '';
  const isClosed =
    statusVal.includes('closed') ||
    statusVal.includes('comp') ||
    statusVal.includes('done') ||
    (keys.completnDateKey ? Boolean(row.cells[keys.completnDateKey]) : false);

  const isOverdue = slaVal.includes('overdue') || slaVal.includes('breach') || slaVal.includes('late');
  const isOnTime =
    !isOverdue && (slaVal.includes('on time') || slaVal.includes('met') || slaVal.includes('adher') || slaVal.includes('within'));

  return { isClosed, isOverdue, isOnTime };
}

export function buildCustomPivot(rows, rowKey, colKey, metricMode, keys, rowFieldLabel, colFieldLabel) {
  const isAverageMetric = metricMode !== 'count';
  const metricLabel =
    metricMode === 'count' ? 'Count' : metricMode === 'avgElapsed' ? 'Avg Elapsed (d)' : 'Avg Request Age (d)';

  if (!rowKey || rows.length === 0) {
    return {
      rowFieldLabel,
      colFieldLabel,
      metricLabel,
      isAverageMetric,
      colValues: ['Total'],
      rows: [],
      colTotals: { Total: 0 },
      grandTotal: 0,
    };
  }

  const colGlobalCounts = new Map();
  const colGlobalMetricSums = new Map();
  const colGlobalMetricCounts = new Map();
  const rowMap = new Map();

  let grandMetricSum = 0;
  let grandMetricCnt = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rValRaw = r.cells[rowKey];
    const rVal = rValRaw !== null && rValRaw !== undefined && String(rValRaw).trim() !== '' ? String(rValRaw).trim() : '(Blank)';
    const cValRaw = colKey ? r.cells[colKey] : 'Total';
    const cVal = cValRaw !== null && cValRaw !== undefined && String(cValRaw).trim() !== '' ? String(cValRaw).trim() : '(Blank)';

    colGlobalCounts.set(cVal, (colGlobalCounts.get(cVal) || 0) + 1);

    let entry = rowMap.get(rVal);
    if (!entry) {
      entry = {
        counts: {},
        metricSums: {},
        metricCounts: {},
        total: 0,
        rowMetricSum: 0,
        rowMetricCnt: 0,
        elapsedSum: 0,
        elapsedCount: 0,
        overdueCount: 0,
      };
      rowMap.set(rVal, entry);
    }

    entry.counts[cVal] = (entry.counts[cVal] || 0) + 1;
    entry.total += 1;

    const elapsedVal = keys.elapsedKey ? toNum(r.cells[keys.elapsedKey]) : null;
    if (elapsedVal !== null) {
      entry.elapsedSum += elapsedVal;
      entry.elapsedCount += 1;
    }

    const ageVal = keys.requestAgeKey ? toNum(r.cells[keys.requestAgeKey]) : null;
    const metricVal = metricMode === 'avgElapsed' ? elapsedVal : metricMode === 'avgAge' ? ageVal : 1;
    if (metricVal !== null) {
      entry.metricSums[cVal] = (entry.metricSums[cVal] || 0) + metricVal;
      entry.metricCounts[cVal] = (entry.metricCounts[cVal] || 0) + 1;
      entry.rowMetricSum += metricVal;
      entry.rowMetricCnt += 1;
      colGlobalMetricSums.set(cVal, (colGlobalMetricSums.get(cVal) || 0) + metricVal);
      colGlobalMetricCounts.set(cVal, (colGlobalMetricCounts.get(cVal) || 0) + 1);
      grandMetricSum += metricVal;
      grandMetricCnt += 1;
    }

    const { isOverdue } = classifyRowOutcome(r, keys);
    if (isOverdue) entry.overdueCount += 1;
  }

  const sortedCols = Array.from(colGlobalCounts.entries())
    .sort(([a, ca], [b, cb]) => {
      if (a === '(Blank)') return 1;
      if (b === '(Blank)') return -1;
      return cb - ca || a.localeCompare(b);
    })
    .map(([k]) => k);

  let colValues = sortedCols;
  const overflowCols = new Set();
  if (sortedCols.length > 8) {
    colValues = [...sortedCols.slice(0, 7), 'Other Columns'];
    for (const c of sortedCols.slice(7)) overflowCols.add(c);
  }

  const sortedEntries = Array.from(rowMap.entries()).sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
  const finalEntries = [];
  if (sortedEntries.length <= 40) {
    finalEntries.push(...sortedEntries);
  } else {
    finalEntries.push(...sortedEntries.slice(0, 39));
    const otherBucket = {
      counts: {},
      metricSums: {},
      metricCounts: {},
      total: 0,
      rowMetricSum: 0,
      rowMetricCnt: 0,
      elapsedSum: 0,
      elapsedCount: 0,
      overdueCount: 0,
    };
    for (const [, b] of sortedEntries.slice(39)) {
      otherBucket.total += b.total;
      otherBucket.rowMetricSum += b.rowMetricSum;
      otherBucket.rowMetricCnt += b.rowMetricCnt;
      otherBucket.elapsedSum += b.elapsedSum;
      otherBucket.elapsedCount += b.elapsedCount;
      otherBucket.overdueCount += b.overdueCount;
      for (const [ck, cnt] of Object.entries(b.counts)) {
        otherBucket.counts[ck] = (otherBucket.counts[ck] || 0) + cnt;
      }
      for (const [ck, ms] of Object.entries(b.metricSums)) {
        otherBucket.metricSums[ck] = (otherBucket.metricSums[ck] || 0) + ms;
      }
      for (const [ck, mc] of Object.entries(b.metricCounts)) {
        otherBucket.metricCounts[ck] = (otherBucket.metricCounts[ck] || 0) + mc;
      }
    }
    finalEntries.push([`Other (${sortedEntries.length - 39} groups)`, otherBucket]);
  }

  const colTotals = {};
  for (const cv of colValues) colTotals[cv] = 0;

  const builtRows = finalEntries.map(([rowValue, entry]) => {
    const cells = {};
    for (const cv of colValues) {
      if (cv === 'Other Columns') {
        let sumCount = 0;
        let sumM = 0;
        let cntM = 0;
        for (const oc of overflowCols) {
          sumCount += entry.counts[oc] || 0;
          sumM += entry.metricSums[oc] || 0;
          cntM += entry.metricCounts[oc] || 0;
        }
        cells[cv] = isAverageMetric ? (cntM > 0 ? Number((sumM / cntM).toFixed(1)) : 0) : sumCount;
      } else if (isAverageMetric) {
        const cnt = entry.metricCounts[cv] || 0;
        cells[cv] = cnt > 0 ? Number((entry.metricSums[cv] / cnt).toFixed(1)) : 0;
      } else {
        cells[cv] = entry.counts[cv] || 0;
      }
    }

    const totalVal = isAverageMetric
      ? entry.rowMetricCnt > 0
        ? Number((entry.rowMetricSum / entry.rowMetricCnt).toFixed(1))
        : 0
      : entry.total;

    const avgElapsed = entry.elapsedCount > 0 ? Number((entry.elapsedSum / entry.elapsedCount).toFixed(1)) : 0;
    const overdueRate = entry.total > 0 ? Number(((entry.overdueCount / entry.total) * 100).toFixed(1)) : 0;
    const sharePct = rows.length > 0 ? Number(((entry.total / rows.length) * 100).toFixed(1)) : 0;

    return {
      rowValue,
      cells,
      total: totalVal,
      sharePct,
      avgElapsed,
      overdueCount: entry.overdueCount,
      overdueRate,
    };
  });

  if (isAverageMetric) {
    for (const cv of colValues) {
      if (cv === 'Other Columns') {
        let s = 0;
        let c = 0;
        for (const oc of overflowCols) {
          s += colGlobalMetricSums.get(oc) || 0;
          c += colGlobalMetricCounts.get(oc) || 0;
        }
        colTotals[cv] = c > 0 ? Number((s / c).toFixed(1)) : 0;
      } else {
        const s = colGlobalMetricSums.get(cv) || 0;
        const c = colGlobalMetricCounts.get(cv) || 0;
        colTotals[cv] = c > 0 ? Number((s / c).toFixed(1)) : 0;
      }
    }
  } else {
    for (const r of builtRows) {
      for (const cv of colValues) {
        colTotals[cv] += r.cells[cv] || 0;
      }
    }
  }

  const grandTotal = isAverageMetric
    ? grandMetricCnt > 0
      ? Number((grandMetricSum / grandMetricCnt).toFixed(1))
      : 0
    : rows.length;

  return {
    rowFieldLabel,
    colFieldLabel,
    metricLabel,
    isAverageMetric,
    colValues,
    rows: builtRows,
    colTotals,
    grandTotal,
  };
}

function buildBarSeries(rows, groupKey, keys) {
  if (!groupKey) return [];
  const map = new Map();

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const raw = r.cells[groupKey];
    const name = raw !== null && raw !== undefined && String(raw).trim() !== '' ? String(raw).trim() : '(Blank)';
    let rec = map.get(name);
    if (!rec) {
      rec = { total: 0, onTime: 0, overdue: 0, other: 0, elapsedSum: 0, elapsedCnt: 0 };
      map.set(name, rec);
    }
    rec.total += 1;
    const { isOverdue, isOnTime } = classifyRowOutcome(r, keys);
    if (isOverdue) rec.overdue += 1;
    else if (isOnTime) rec.onTime += 1;
    else rec.other += 1;

    const elapsedVal = keys.elapsedKey ? toNum(r.cells[keys.elapsedKey]) : null;
    if (elapsedVal !== null) {
      rec.elapsedSum += elapsedVal;
      rec.elapsedCnt += 1;
    }
  }

  return Array.from(map.entries())
    .map(([name, rec]) => {
      const denom = rec.onTime + rec.overdue;
      return {
        name,
        total: rec.total,
        onTime: rec.onTime,
        overdue: rec.overdue,
        other: rec.other,
        avgElapsed: rec.elapsedCnt > 0 ? Number((rec.elapsedSum / rec.elapsedCnt).toFixed(1)) : 0,
        compliancePct: denom > 0 ? Number(((rec.onTime / denom) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, 12);
}

export function computeBatchAnalytics(batch, yearFilter = 'ALL') {
  const keys = resolveSchemaKeys(batch.columns);
  const allRows = batch.rows;

  const yearSet = new Set();
  for (let i = 0; i < allRows.length; i++) {
    const r = allRows[i];
    let yr = null;
    if (keys.notifDateKey) {
      const dt = parseFlexibleDate(r.cells[keys.notifDateKey]);
      if (dt) yr = String(dt.getUTCFullYear());
    }
    if (!yr && keys.yearKey && r.cells[keys.yearKey]) {
      yr = String(r.cells[keys.yearKey]).trim();
    }
    if (yr && /^\d{4}$/.test(yr)) yearSet.add(yr);
  }
  const availableYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));

  const targetRows =
    yearFilter === 'ALL'
      ? allRows
      : allRows.filter((r) => {
          if (keys.notifDateKey) {
            const dt = parseFlexibleDate(r.cells[keys.notifDateKey]);
            if (dt) return String(dt.getUTCFullYear()) === yearFilter;
          }
          if (keys.yearKey && String(r.cells[keys.yearKey] ?? '').trim() === yearFilter) return true;
          return false;
        });

  let closedCount = 0;
  let overdueCount = 0;
  let onTimeCount = 0;
  let elapsedSum = 0;
  let elapsedCount = 0;
  let ageSum = 0;
  let ageCount = 0;

  const dailyMap = new Map();
  const monthlyMap = new Map();
  const weeklyMap = new Map();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  for (let i = 0; i < targetRows.length; i++) {
    const r = targetRows[i];
    const { isClosed, isOverdue, isOnTime } = classifyRowOutcome(r, keys);
    if (isClosed) closedCount++;
    if (isOverdue) overdueCount++;
    else if (isOnTime) onTimeCount++;

    const elapsedVal = keys.elapsedKey ? toNum(r.cells[keys.elapsedKey]) : null;
    if (elapsedVal !== null) {
      elapsedSum += elapsedVal;
      elapsedCount++;
    }

    const ageVal = keys.requestAgeKey ? toNum(r.cells[keys.requestAgeKey]) : null;
    if (ageVal !== null) {
      ageSum += ageVal;
      ageCount++;
    }

    let dt = keys.notifDateKey ? parseFlexibleDate(r.cells[keys.notifDateKey]) : null;
    if (!dt && keys.completnDateKey) {
      dt = parseFlexibleDate(r.cells[keys.completnDateKey]);
    }
    if (!dt && keys.yearKey && keys.monthKey) {
      const y = toNum(r.cells[keys.yearKey]);
      const m = toNum(r.cells[keys.monthKey]);
      if (y && m && m >= 1 && m <= 12) {
        dt = new Date(Date.UTC(y, m - 1, 1));
      }
    }

    if (dt) {
      const ymdKey = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      const ymdLabel = `${monthNames[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
      let dEntry = dailyMap.get(ymdKey);
      if (!dEntry) {
        dEntry = { label: ymdLabel, total: 0, closed: 0, overdue: 0, onTime: 0, elapsedSum: 0, elapsedCnt: 0 };
        dailyMap.set(ymdKey, dEntry);
      }
      dEntry.total += 1;
      if (isClosed) dEntry.closed += 1;
      if (isOverdue) dEntry.overdue += 1;
      else if (isOnTime) dEntry.onTime += 1;
      if (elapsedVal !== null) {
        dEntry.elapsedSum += elapsedVal;
        dEntry.elapsedCnt += 1;
      }

      const ymKey = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      const ymLabel = `${monthNames[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
      let mEntry = monthlyMap.get(ymKey);
      if (!mEntry) {
        mEntry = { label: ymLabel, total: 0, closed: 0, overdue: 0, onTime: 0, elapsedSum: 0, elapsedCnt: 0 };
        monthlyMap.set(ymKey, mEntry);
      }
      mEntry.total += 1;
      if (isClosed) mEntry.closed += 1;
      if (isOverdue) mEntry.overdue += 1;
      else if (isOnTime) mEntry.onTime += 1;
      if (elapsedVal !== null) {
        mEntry.elapsedSum += elapsedVal;
        mEntry.elapsedCnt += 1;
      }

      const wk = getISOWeekInfo(dt);
      let wEntry = weeklyMap.get(wk.key);
      if (!wEntry) {
        wEntry = { label: wk.label, total: 0, closed: 0, overdue: 0, onTime: 0, elapsedSum: 0, elapsedCnt: 0 };
        weeklyMap.set(wk.key, wEntry);
      }
      wEntry.total += 1;
      if (isClosed) wEntry.closed += 1;
      if (isOverdue) wEntry.overdue += 1;
      else if (isOnTime) wEntry.onTime += 1;
      if (elapsedVal !== null) {
        wEntry.elapsedSum += elapsedVal;
        wEntry.elapsedCnt += 1;
      }
    }
  }

  const finalizeSeries = (map) =>
    Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => {
        const denom = v.onTime + v.overdue;
        return {
          key,
          label: v.label,
          total: v.total,
          closed: v.closed,
          overdue: v.overdue,
          onTime: v.onTime,
          slaCompliancePct: denom > 0 ? Number(((v.onTime / denom) * 100).toFixed(1)) : 0,
          avgElapsed: v.elapsedCnt > 0 ? Number((v.elapsedSum / v.elapsedCnt).toFixed(1)) : 0,
        };
      });

  const slaDenom = onTimeCount + overdueCount;
  const slaCompliancePct = slaDenom > 0 ? Number(((onTimeCount / slaDenom) * 100).toFixed(1)) : 0;

  return {
    totalRows: allRows.length,
    filteredRows: targetRows.length,
    closedCount,
    openCount: targetRows.length - closedCount,
    overdueCount,
    onTimeCount,
    slaCompliancePct,
    avgElapsedDays: elapsedCount > 0 ? Number((elapsedSum / elapsedCount).toFixed(1)) : 0,
    avgRequestAge: ageCount > 0 ? Number((ageSum / ageCount).toFixed(1)) : 0,
    availableYears,
    dailySeries: finalizeSeries(dailyMap),
    monthlySeries: finalizeSeries(monthlyMap),
    weeklySeries: finalizeSeries(weeklyMap),
    workCenterBars: buildBarSeries(targetRows, keys.workCenterKey, keys),
    priorityBars: buildBarSeries(targetRows, keys.priorityKey, keys),
    ageingBars: buildBarSeries(targetRows, keys.ageingKey, keys),
    workCenterPivot: buildCustomPivot(targetRows, keys.workCenterKey, keys.slaStatusKey, 'count', keys, 'Main WorkCtr', 'SLA Status'),
    prioritySlaPivot: buildCustomPivot(targetRows, keys.priorityKey, keys.slaStatusKey, 'count', keys, 'Priority', 'SLA Status'),
    priorityAgeingPivot: buildCustomPivot(targetRows, keys.priorityKey, keys.ageingKey, 'count', keys, 'Priority', 'Ageing'),
    plannerCodingPivot: buildCustomPivot(targetRows, keys.plannerKey, keys.codingKey, 'count', keys, 'Planner group', 'Coding code txt'),
  };
}

export function computeBatchDiff(baseline, target) {
  const baseAn = computeBatchAnalytics(baseline, 'ALL');
  const targAn = computeBatchAnalytics(target, 'ALL');

  const baseKeys = resolveSchemaKeys(baseline.columns);
  const targKeys = resolveSchemaKeys(target.columns);

  let hasNotificationIds = false;
  let addedNotifications = 0;
  let removedNotifications = 0;
  let newlyClosedCount = 0;
  let newlyOverdueCount = 0;
  let unchangedCount = 0;

  if (baseKeys.notificationKey && targKeys.notificationKey) {
    hasNotificationIds = true;
    const baseMap = new Map();
    for (let i = 0; i < baseline.rows.length; i++) {
      const r = baseline.rows[i];
      const id = String(r.cells[baseKeys.notificationKey] ?? '').trim();
      if (!id) continue;
      const outcome = classifyRowOutcome(r, baseKeys);
      baseMap.set(id, { isClosed: outcome.isClosed, isOverdue: outcome.isOverdue });
    }

    const seenInTarget = new Set();
    for (let i = 0; i < target.rows.length; i++) {
      const r = target.rows[i];
      const id = String(r.cells[targKeys.notificationKey] ?? '').trim();
      if (!id) continue;
      seenInTarget.add(id);
      const outcome = classifyRowOutcome(r, targKeys);
      const prev = baseMap.get(id);
      if (!prev) {
        addedNotifications += 1;
      } else {
        if (!prev.isClosed && outcome.isClosed) newlyClosedCount += 1;
        if (!prev.isOverdue && outcome.isOverdue) newlyOverdueCount += 1;
        if (prev.isClosed === outcome.isClosed && prev.isOverdue === outcome.isOverdue) unchangedCount += 1;
      }
    }

    for (const id of baseMap.keys()) {
      if (!seenInTarget.has(id)) removedNotifications += 1;
    }
  }

  const baseWcMap = new Map(baseAn.workCenterBars.map((w) => [w.name, w]));
  const targWcMap = new Map(targAn.workCenterBars.map((w) => [w.name, w]));
  const allWcNames = Array.from(new Set([...baseWcMap.keys(), ...targWcMap.keys()]));

  const workCenterDiffs = allWcNames
    .map((name) => {
      const b = baseWcMap.get(name);
      const t = targWcMap.get(name);
      const baselineTotal = b?.total ?? 0;
      const targetTotal = t?.total ?? 0;
      const baselineOverdue = b?.overdue ?? 0;
      const targetOverdue = t?.overdue ?? 0;
      const baselineCompliancePct = b?.compliancePct ?? 0;
      const targetCompliancePct = t?.compliancePct ?? 0;
      return {
        name,
        baselineTotal,
        targetTotal,
        deltaTotal: targetTotal - baselineTotal,
        baselineOverdue,
        targetOverdue,
        deltaOverdue: targetOverdue - baselineOverdue,
        baselineCompliancePct,
        targetCompliancePct,
        deltaCompliancePct: Number((targetCompliancePct - baselineCompliancePct).toFixed(1)),
      };
    })
    .sort((a, b) => Math.max(b.targetTotal, b.baselineTotal) - Math.max(a.targetTotal, a.baselineTotal))
    .slice(0, 12);

  return {
    baselineFileName: baseline.fileName,
    targetFileName: target.fileName,
    baselineTotal: baseAn.totalRows,
    targetTotal: targAn.totalRows,
    deltaTotal: targAn.totalRows - baseAn.totalRows,
    baselineClosed: baseAn.closedCount,
    targetClosed: targAn.closedCount,
    deltaClosed: targAn.closedCount - baseAn.closedCount,
    baselineOpen: baseAn.openCount,
    targetOpen: targAn.openCount,
    deltaOpen: targAn.openCount - baseAn.openCount,
    baselineOverdue: baseAn.overdueCount,
    targetOverdue: targAn.overdueCount,
    deltaOverdue: targAn.overdueCount - baseAn.overdueCount,
    baselineCompliancePct: baseAn.slaCompliancePct,
    targetCompliancePct: targAn.slaCompliancePct,
    deltaCompliancePct: Number((targAn.slaCompliancePct - baseAn.slaCompliancePct).toFixed(1)),
    hasNotificationIds,
    addedNotifications,
    removedNotifications,
    newlyClosedCount,
    newlyOverdueCount,
    unchangedCount,
    workCenterDiffs,
  };
}
