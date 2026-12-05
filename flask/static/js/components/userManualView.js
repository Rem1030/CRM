import { REVISED_CATEGORIES } from '../utils/categories.js';
import { escapeHtml } from '../utils/dom.js';
import { svgIcon } from '../utils/icons.js';

const WORKFLOW_STEPS = [
  { id: 'upload', step: 'Step 01', title: 'Upload Excel / CSV', caption: 'Drop 13k–126k+ rows', icon: 'upload', hoverBorder: 'hover:border-sky-500 dark:hover:border-sky-400', hoverBadge: 'group-hover:bg-sky-500 group-hover:text-white', hoverArrow: 'group-hover:text-sky-500' },
  { id: 'grid', step: 'Step 02', title: 'Browse 500-Row Grid', caption: 'Columns A–AN in order', icon: 'table', hoverBorder: 'hover:border-emerald-500 dark:hover:border-emerald-400', hoverBadge: 'group-hover:bg-emerald-500 group-hover:text-white', hoverArrow: 'group-hover:text-emerald-500' },
  { id: 'pivots', step: 'Step 03', title: 'Verify Pivot Tables', caption: '100% Grand Total match', icon: 'calculator', hoverBorder: 'hover:border-amber-500 dark:hover:border-amber-400', hoverBadge: 'group-hover:bg-amber-500 group-hover:text-white', hoverArrow: 'group-hover:text-amber-500' },
  { id: 'graphs', step: 'Step 04', title: 'Read Date Graphs', caption: 'Weekly & Monthly trends', icon: 'bar-chart', hoverBorder: 'hover:border-violet-500 dark:hover:border-violet-400', hoverBadge: 'group-hover:bg-violet-500 group-hover:text-white', hoverArrow: 'group-hover:text-violet-500' },
  { id: 'exports', step: 'Step 05', title: 'Export PDF & Excel', caption: 'History & Personal Vault', icon: 'printer', hoverBorder: 'hover:border-rose-500 dark:hover:border-rose-400', hoverBadge: 'group-hover:bg-rose-500 group-hover:text-white', hoverArrow: 'group-hover:text-rose-500' },
];

const MANUAL_SECTIONS = [
  {
    id: 'upload',
    title: '01. Upload 13k+ Row Workbooks Safely',
    icon: 'upload',
    accentHover: 'group-hover:bg-sky-500 group-hover:text-white',
    summary: 'Workspace starts clean and empty until you drop or select your Excel or CSV file.',
    actionLabel: 'Open Workspace',
    actionTarget: 'workspace',
    steps: [
      'Click "Upload Excel / CSV" in the top bar or drag any .xlsx, .xls, or .csv file into the Workspace dropzone.',
      'A live progress screen shows upload & parsing progress so large 13,000 to 126,117-row workbooks never look frozen.',
      'Multi-sheet workbooks automatically pick the "Raw Data" tab so every record and column A–AN stays intact.',
    ],
  },
  {
    id: 'grid',
    title: '02. Browse Complete 500-Row Batches & Search',
    icon: 'filter',
    accentHover: 'group-hover:bg-emerald-500 group-hover:text-white',
    summary: 'Inspect every row in 500-row pages, filter columns, or jump directly to any line number.',
    actionLabel: 'Go to Data Grid',
    actionTarget: 'workspace',
    steps: [
      'Use "Next 500" and "Prev 500" to move through 1–500, 501–1,000, and onward without lag.',
      'Use Area, Main WorkCtr, Priority, Status 2, SLA Status, Created By dropdowns and Primary/Secondary Multi-Sort.',
      'Click any row to open the Record Inspector showing all 40 columns cleanly grouped.',
    ],
  },
  {
    id: 'categories',
    title: '03. Follow Exact Excel Columns (A–AN)',
    icon: 'layers',
    accentHover: 'group-hover:bg-amber-500 group-hover:text-white',
    summary: 'Columns stay in your exact spreadsheet order from Column A through Column AN across 5 steps.',
    steps: REVISED_CATEGORIES.map((c) => `${c.label}: ${c.description}`),
  },
  {
    id: 'pivots',
    title: '04. Accurate Pivots & Exact-Date Graphs',
    icon: 'line-chart',
    accentHover: 'group-hover:bg-violet-500 group-hover:text-white',
    summary: 'Cross-tabulated pivot summaries reconcile 100% with Grand Total, paired with scoped charts.',
    actionLabel: 'View Graphs',
    actionTarget: 'workspace',
    steps: [
      'Switch between WorkCtr × SLA, Priority × SLA, Priority × Ageing, Planner × Coding, or Custom Pivot.',
      'Overflow rows/columns fold into "Other" so Row Totals, Column Totals, and Grand Total always reconcile 100%.',
      'Weekly and Monthly graphs read exact dates from your sheet and let you switch Last Week, Last Month, 3 Months, and Full Year.',
    ],
  },
  {
    id: 'exports',
    title: '05. History Diffs & Filtered PDF / Excel Exports',
    icon: 'history',
    accentHover: 'group-hover:bg-rose-500 group-hover:text-white',
    summary: 'Compare two uploaded workbooks side by side or export Filtered PDF and multi-sheet Excel reports.',
    actionLabel: 'Open History',
    actionTarget: 'history',
    steps: [
      'Open History & Exports in the sidebar to compare any two uploaded Excel batches using Batch-to-Batch Diff Comparison.',
      'Click "Filtered PDF" or "Print PDF" for a landscape summary containing KPIs, Pivot tables, Monthly trends, and matching rows.',
      'Click "Export Filtered Excel" or "Convert to Excel Report" to download a 3-sheet .xlsx workbook.',
    ],
  },
  {
    id: 'profile-ai',
    title: '06. Personal Information, Files & AI Bot Helper',
    icon: 'user',
    accentHover: 'group-hover:bg-teal-500 group-hover:text-white',
    summary: 'Manage your profile photo, personal files, and get instant help from the sidebar assistant.',
    actionLabel: 'Open Personal Info',
    actionTarget: 'profile',
    steps: [
      'Open "Personal Information" in the sidebar to upload your circular profile photo, name, role, and contact details.',
      'Upload and download personal reference files (SOPs, IDs, spreadsheets, PDFs) inside your Personal Files vault.',
      'Click "AI Bot Helper" at the bottom of the sidebar anytime to ask step-by-step questions about the system.',
    ],
  },
];

export function createUserManualViewController(container, onNavigate) {
  const state = {
    searchQuery: '',
    selectedStepId: null,
  };

  function render() {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = !q
      ? MANUAL_SECTIONS
      : MANUAL_SECTIONS.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.summary.toLowerCase().includes(q) ||
            s.steps.some((st) => st.toLowerCase().includes(q)),
        );

    container.innerHTML = `
      <div class="lg-animate-in space-y-6">
        <div class="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
          <div class="max-w-2xl">
            <div class="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-200">
              ${svgIcon('book-open', 'h-4 w-4')} Step-by-Step Interactive Guide
            </div>
            <h1 class="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
              LedgerGrid Operations — User Manual
            </h1>
            <p class="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">
              Follow the visual workflow arrows below or hover over any step card to explore how uploads, 500-row inspection, pivot tables, graphs, and exports work together.
            </p>
          </div>

          <div class="flex items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            ${svgIcon('file-spreadsheet', 'h-5 w-5 text-zinc-950 dark:text-white')}
            <div>
              <div class="font-semibold text-zinc-950 dark:text-white">Supported Workbooks</div>
              <div class="font-mono text-[11px]">.xlsx · .xls · .csv (100 MB / 126k+ rows)</div>
            </div>
          </div>
        </div>

        <section class="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
          <div class="mb-4 flex items-center justify-between">
            <h2 class="text-sm font-semibold text-zinc-950 dark:text-white">System Workflow Map — Click Any Step to Jump</h2>
            <span class="text-[11px] text-zinc-500 dark:text-zinc-400">Hover cards to preview</span>
          </div>

          <div class="flex flex-col items-stretch gap-2 lg:flex-row lg:items-center lg:gap-1.5">
            ${WORKFLOW_STEPS.map((item, idx) => {
              const isSelected = state.selectedStepId === item.id;
              return `
                <button type="button" data-step-jump="${item.id}"
                  class="um-step-btn group lg-transition flex flex-1 flex-col items-start rounded-xl border p-3.5 text-left hover:-translate-y-1 hover:shadow-md ${item.hoverBorder} ${
                isSelected ? 'border-zinc-950 bg-zinc-50 ring-1 ring-zinc-950/15 dark:border-white dark:bg-zinc-900' : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950'
              }">
                  <div class="flex w-full items-center justify-between gap-2">
                    <div class="lg-transition flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-100 text-zinc-950 dark:bg-zinc-900 dark:text-white ${item.hoverBadge}">
                      ${svgIcon(item.icon, 'h-4 w-4')}
                    </div>
                    <span class="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">${item.step}</span>
                  </div>
                  <div class="mt-3 text-xs font-bold text-zinc-950 dark:text-white">${item.title}</div>
                  <div class="mt-0.5 flex w-full items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>${item.caption}</span>
                    <span class="transition-transform duration-200 group-hover:translate-x-1 ${item.hoverArrow}">${svgIcon('arrow-right', 'h-3 w-3')}</span>
                  </div>
                </button>
                ${
                  idx < WORKFLOW_STEPS.length - 1
                    ? `<div class="flex shrink-0 items-center justify-center py-0.5 text-zinc-400 lg:px-1">
                        <span class="hidden lg:inline-flex">${svgIcon('arrow-right', 'h-4 w-4')}</span>
                        <span class="inline-flex lg:hidden">${svgIcon('arrow-down', 'h-4 w-4')}</span>
                      </div>`
                    : ''
                }
              `;
            }).join('')}
          </div>
        </section>

        ${
          filtered.length === 0
            ? `<div class="rounded-xl border border-zinc-200 bg-white p-10 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">No manual topics matched &ldquo;${escapeHtml(state.searchQuery)}&rdquo;.</div>`
            : `<div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
                ${filtered
                  .map((sec) => {
                    const isHighlighted = state.selectedStepId === sec.id;
                    return `
                    <article id="manual-card-${sec.id}"
                      class="group lg-transition rounded-xl border bg-white p-5 hover:-translate-y-0.5 hover:border-zinc-950 hover:shadow-md dark:bg-zinc-950 dark:hover:border-zinc-500 ${
                        isHighlighted ? 'border-zinc-950 ring-2 ring-zinc-950/10 dark:border-white dark:ring-white/15' : 'border-zinc-200 dark:border-zinc-800'
                      }">
                      <div class="flex items-start justify-between gap-3">
                        <div class="flex items-start gap-3">
                          <div class="lg-transition flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 ${sec.accentHover}">
                            ${svgIcon(sec.icon, 'h-4 w-4')}
                          </div>
                          <div>
                            <h2 class="text-sm font-semibold text-zinc-950 dark:text-white">${escapeHtml(sec.title)}</h2>
                            <p class="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">${escapeHtml(sec.summary)}</p>
                          </div>
                        </div>
                        ${
                          sec.actionTarget && sec.actionLabel
                            ? `<button type="button" data-nav-target="${sec.actionTarget}" class="um-nav-btn lg-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:border-zinc-950 hover:bg-zinc-950 hover:text-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-white dark:hover:bg-white dark:hover:text-zinc-950">
                                <span>${escapeHtml(sec.actionLabel)}</span>
                                ${svgIcon('arrow-right', 'h-3 w-3')}
                              </button>`
                            : ''
                        }
                      </div>
                      <ul class="mt-4 space-y-2 border-t border-zinc-100 pt-3.5 text-xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
                        ${sec.steps
                          .map(
                            (st, idx) => `
                          <li class="group/step lg-transition flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/70">
                            <span class="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 transition-transform duration-200 group-hover/step:translate-x-0.5 group-hover/step:bg-zinc-950 group-hover/step:text-white dark:bg-zinc-800 dark:text-zinc-300 dark:group-hover/step:bg-white dark:group-hover/step:text-zinc-950">
                              ${svgIcon(idx === sec.steps.length - 1 ? 'check-circle' : 'arrow-right', 'h-2.5 w-2.5')}
                            </span>
                            <span>${escapeHtml(st)}</span>
                          </li>`,
                          )
                          .join('')}
                      </ul>
                    </article>`;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;

    container.querySelectorAll('.um-step-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedStepId = btn.dataset.stepJump;
        render();
        container.querySelector(`#manual-card-${state.selectedStepId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    container.querySelectorAll('.um-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => onNavigate?.(btn.dataset.navTarget));
    });
  }

  return {
    update(searchQuery) {
      state.searchQuery = searchQuery || '';
      render();
    },
  };
}
