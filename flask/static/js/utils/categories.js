export const REVISED_CATEGORIES = [
  {
    id: 'step1_sla_timing',
    stepNumber: 1,
    columnRange: 'Col A–I',
    label: '1. Area, Status & SLA Timing',
    shortLabel: 'A–I · SLA Timing',
    description: 'Area, Status 2, Request Age, Elapsed to Closure, Date today, Priorit Based SLA, Required End SLA, SLA Adherence, DUE DATE.',
    accentHex: '#4F46E5',
  },
  {
    id: 'step2_work_priority',
    stepNumber: 2,
    columnRange: 'Col J–O',
    label: '2. Work Center, Coding & Priority',
    shortLabel: 'J–O · WorkCtr',
    description: 'Sort field, Main WorkCtr, Planner group, Notifictn type, Coding code txt, Priority.',
    accentHex: '#0D9488',
  },
  {
    id: 'step3_notif_details',
    stepNumber: 3,
    columnRange: 'Col P–S',
    label: '3. Notification Dates & Details',
    shortLabel: 'P–S · Notification',
    description: 'Notif.date, Completn date, Notification, Description.',
    accentHex: '#0284C7',
  },
  {
    id: 'step4_equip_personnel',
    stepNumber: 4,
    columnRange: 'Col T–AA',
    label: '4. System, Equipment & Personnel',
    shortLabel: 'T–AA · Equipment',
    description: 'System status, User status, Equipment, Description2, Created by, Reported by, PartnerResp., DescEmpl.Resp..',
    accentHex: '#7C3AED',
  },
  {
    id: 'step5_ageing_summary',
    stepNumber: 5,
    columnRange: 'Col AB–AN',
    label: '5. Procurement, Ageing & Year',
    shortLabel: 'AB–AN · Ageing & Year',
    description: 'Lead Time Consumption, SLA DUE DATE IN, Procurement Status, Incomplete Status, Year, SLA Status, PRF Age, PRF Description, Age Difference, Month, Ageing, Column1, Year2.',
    accentHex: '#D97706',
  },
];

export const CATEGORY_MAP = REVISED_CATEGORIES.reduce((acc, item) => {
  acc[item.id] = item;
  return acc;
}, {});

export function formatCellDisplay(value) {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

export function resolveSchemaKeys(columns) {
  const findColumnKey = (patterns) => {
    for (const pat of patterns) {
      const match = columns.find((c) => pat.test(c.label.trim().toLowerCase()));
      if (match) return match.key;
    }
    return null;
  };
  return {
    workCenterKey: findColumnKey([/^main\s*workctr$/, /work\s*ctr/, /workcenter/, /dept|department|category|group/]),
    priorityKey: findColumnKey([/^priority$/, /priorit/]),
    slaStatusKey: findColumnKey([/^sla\s*status$/, /sla\s*adherence/]),
    status2Key: findColumnKey([/^status\s*2$/, /^status$/, /^user\s*status$/]),
    ageingKey: findColumnKey([/^ageing$/, /^aging$/]),
    plannerKey: findColumnKey([/^planner\s*group$/, /planner/]),
    codingKey: findColumnKey([/^coding\s*code\s*txt$/, /coding/, /^notifictn\s*type$/]),
    areaKey: findColumnKey([/^area$/, /region|site/]),
    elapsedKey: findColumnKey([/^elapsed\s*to\s*closure$/, /elapsed/, /lead\s*time/]),
    requestAgeKey: findColumnKey([/^request\s*age$/, /^prf\s*age$/]),
    notifDateKey: findColumnKey([/^notif\.?\s*date$/, /created/, /^date$/]),
    completnDateKey: findColumnKey([/^completn\s*date$/, /completion\s*date/]),
    yearKey: findColumnKey([/^year$/, /^year2$/]),
    monthKey: findColumnKey([/^month$/]),
    notificationKey: findColumnKey([/^notification$/, /^id$/]),
    descriptionKey: findColumnKey([/^description$/, /^description2$/]),
    reportedByKey: findColumnKey([/^reported\s*by$/]),
    createdByKey: findColumnKey([/^created\s*by$/]),
  };
}
