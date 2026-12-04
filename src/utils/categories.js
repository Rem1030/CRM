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

export function normalizeHeaderKey(header, index) {
  const clean = String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || `col_${index + 1}`;
}

export function classifyColumnCategory(header, sampleValues) {
  const h = String(header || '').trim().toLowerCase();

  let category = 'step5_ageing_summary';
  let isDate = false;
  let isNumericHint = false;

  if (/^(area|status\s*2|request\s*age|elapsed\s*to\s*closure|date\s*today|priorit\s*based\s*sla|required\s*end\s*sla|sla\s*adherence|due\s*date)$/.test(h)) {
    category = 'step1_sla_timing';
    if (/^(request\s*age|elapsed\s*to\s*closure|priorit\s*based\s*sla|required\s*end\s*sla)$/.test(h)) {
      isNumericHint = true;
    }
    if (/^(date\s*today|due\s*date)$/.test(h)) {
      isDate = true;
    }
  } else if (
    /^(sort\s*field|main\s*workctr|planner\s*group|notifictn\s*type|coding\s*code\s*txt|priority)$/.test(h) ||
    /(sort\s*field|work\s*ctr|workcenter|planner\s*group|notifictn|coding\s*code|^priority$)/.test(h)
  ) {
    category = 'step2_work_priority';
  } else if (/^(notif\.?\s*date|completn\s*date|completion\s*date|notification|description)$/.test(h)) {
    category = 'step3_notif_details';
    if (/date/.test(h)) isDate = true;
  } else if (
    /^(system\s*status|user\s*status|equipment|description2|created\s*by|reported\s*by|partner\s*resp\.?|descempl\.?\s*resp\.?)$/.test(h) ||
    /(system\s*status|user\s*status|equipment|description\s*2|created\s*by|reported\s*by|partner\s*resp|descempl)/.test(h)
  ) {
    category = 'step4_equip_personnel';
  } else if (
    /(lead\s*time|sla\s*due\s*date|procurement|incomplete|sla\s*status|prf\s*age|prf\s*description|age\s*difference|ageing|aging|column1|^year2?$|^month$)/.test(h)
  ) {
    category = 'step5_ageing_summary';
    if (/(lead\s*time|sla\s*due\s*date|prf\s*age|age\s*difference|^year2?$|^month$)/.test(h)) {
      isNumericHint = true;
    }
  } else if (/(area|elapsed|request\s*age|adherence|due\s*date)/.test(h)) {
    category = 'step1_sla_timing';
  } else if (/(dept|department|team|category|group|type|priority)/.test(h)) {
    category = 'step2_work_priority';
  } else if (/(date|time|notif|desc)/.test(h)) {
    category = 'step3_notif_details';
    if (/(date|time)/.test(h)) isDate = true;
  } else if (/(user|staff|employee|owner|system|equip|name)/.test(h)) {
    category = 'step4_equip_personnel';
  }

  const nonEmpty = (sampleValues || []).filter((v) => v !== null && String(v).trim() !== '').slice(0, 200);
  let isNumeric = isNumericHint;
  if (!isNumeric && nonEmpty.length > 0 && !isDate) {
    const numericMatches = nonEmpty.filter((v) => {
      if (typeof v === 'number') return Number.isFinite(v);
      return /^-?\d+(\.\d+)?$/.test(String(v).trim());
    }).length;
    if (numericMatches / nonEmpty.length >= 0.75 && !/(notification|equipment|sort\s*field|due\s*date)/.test(h)) {
      isNumeric = true;
    }
  }

  return {
    category,
    categoryLabel: CATEGORY_MAP[category].label,
    isNumeric,
    isDate,
  };
}

export function formatExcelSerialDate(serial) {
  if (!Number.isFinite(serial) || serial < 1 || serial > 100000) return null;
  const wholeDays = Math.floor(serial + 1e-9);
  const utcMs = Date.UTC(1899, 11, 30) + wholeDays * 86400000;
  const date = new Date(utcMs);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`;
}

export function formatCellDisplay(value, isDateCol = false) {
  if (value === null || value === undefined || value === '') return '—';
  if (isDateCol && typeof value === 'number') {
    const s = String(value);
    if (/^\d{8}$/.test(s)) return s;
    const formatted = formatExcelSerialDate(value);
    if (formatted) return formatted;
  }
  return String(value);
}
