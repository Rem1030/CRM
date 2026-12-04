import { computeBatchAnalytics } from './utils/analytics.js';
import { escapeHtml } from './utils/dom.js';
import { parseSpreadsheetFile } from './utils/excelParser.js';
import { exportBatchToExcelReport, exportBatchToPdf } from './utils/exporters.js';
import { svgIcon } from './utils/icons.js';
import {
  DEFAULT_USER_PROFILE,
  deleteBatchFromDb,
  deletePersonalFileFromDb,
  getAllBatchesFromDb,
  getAllPersonalFilesFromDb,
  getUserProfileFromDb,
  saveBatchToDb,
  savePersonalFileToDb,
  saveUserProfileToDb,
} from './utils/storage.js';
import { createChartsSectionController } from './components/chartsSection.js';
import { createDataGridController } from './components/dataGrid.js';
import { createHistoryViewController } from './components/historyView.js';
import { createPersonalInfoViewController } from './components/personalInfoView.js';
import { createPivotSectionController } from './components/pivotSection.js';
import { createSidebarAiHelperController } from './components/sidebarAiHelper.js';
import { createUserManualViewController } from './components/userManualView.js';

function deduplicateBatches(list) {
  const seenIds = new Set();
  const seenSignatures = new Set();
  const result = [];
  for (const item of list) {
    if (item.isDemo) continue;
    const sig = `${String(item.fileName || '').toLowerCase()}::${String(item.sheetName || '').toLowerCase()}::${item.rowCount}`;
    if (seenIds.has(item.id) || seenSignatures.has(sig)) continue;
    seenIds.add(item.id);
    seenSignatures.add(sig);
    result.push(item);
  }
  return result;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const NAV_ITEMS = [
  { id: 'workspace', label: 'Workspace & Pivots', topLabel: 'Workspace', icon: 'layout-grid', textHover: 'hover:bg-zinc-900 hover:text-sky-300', iconHover: 'group-hover:text-sky-400', dot: 'bg-sky-400' },
  { id: 'history', label: 'History & Exports', topLabel: 'History', icon: 'history', textHover: 'hover:bg-zinc-900 hover:text-emerald-300', iconHover: 'group-hover:text-emerald-400', dot: 'bg-emerald-400' },
  { id: 'manual', label: 'User Manual', topLabel: 'User Manual', icon: 'book-open', textHover: 'hover:bg-zinc-900 hover:text-amber-300', iconHover: 'group-hover:text-amber-400', dot: 'bg-amber-400' },
  { id: 'profile', label: 'Personal Information', topLabel: 'Personal Info', icon: 'user', textHover: 'hover:bg-zinc-900 hover:text-violet-300', iconHover: 'group-hover:text-violet-400', dot: 'bg-violet-400' },
];

export function mountApp(root) {
  const state = {
    batches: [],
    activeBatchId: null,
    activeSection: 'workspace',
    chartYearFilter: 'ALL',
    slaFilter: 'ALL',
    statusFilter: 'ALL',
    globalSearch: '',
    sidebarOpen: true,
    mobileDrawerOpen: false,
    aiHelperOpen: false,
    isLoading: true,
    uploadProgress: null,
    darkMode: false,
    banner: null,
    userProfile: { ...DEFAULT_USER_PROFILE },
    personalFiles: [],
  };

  let lastRenderedWorkspaceKey = '';
  let dataGridCtrl = null;
  let pivotCtrl = null;
  let chartsCtrl = null;
  let historyCtrl = null;
  let manualCtrl = null;
  let profileCtrl = null;
  let aiCtrl = null;

  function getActiveBatch() {
    return state.activeBatchId ? state.batches.find((b) => b.id === state.activeBatchId) || null : null;
  }

  function getAiContext() {
    const ab = getActiveBatch();
    const parts = [`Current page: ${state.activeSection}`, `Saved reports in history: ${state.batches.length}`];
    if (ab) {
      const fullAn = computeBatchAnalytics(ab, 'ALL');
      parts.push(`Loaded file: ${ab.fileName} (${ab.rowCount.toLocaleString()} rows, ${ab.columnCount} cols, SLA compliance ${fullAn.slaCompliancePct}%, overdue ${fullAn.overdueCount})`);
    } else {
      parts.push('Workspace is currently empty (awaiting upload or History selection).');
    }
    return parts.join(' | ');
  }

  function applyTheme() {
    document.documentElement.classList.toggle('dark', state.darkMode);
  }

  function setBanner(text, tone = 'info') {
    state.banner = text ? { text, tone } : null;
    renderBanner();
  }

  function renderBanner() {
    const slot = root.querySelector('#app-banner-slot');
    if (!slot) return;
    if (!state.banner) {
      slot.innerHTML = '';
      return;
    }
    slot.innerHTML = `
      <div class="lg-animate-in flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
        state.banner.tone === 'error'
          ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
          : 'border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100'
      }">
        <span>${escapeHtml(state.banner.text)}</span>
        <button type="button" id="app-banner-dismiss" class="font-semibold underline-offset-2 hover:underline">Dismiss</button>
      </div>`;
    slot.querySelector('#app-banner-dismiss')?.addEventListener('click', () => setBanner(null));
  }

  function renderUploadOverlay() {
    const slot = root.querySelector('#app-upload-slot');
    if (!slot) return;
    if (!state.uploadProgress) {
      slot.innerHTML = '';
      return;
    }
    const p = state.uploadProgress;
    slot.innerHTML = `
      <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-xs">
        <div class="lg-animate-in w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
              ${svgIcon('loader', 'h-5 w-5')}
            </div>
            <div class="min-w-0 flex-1">
              <h2 class="truncate text-sm font-semibold text-zinc-950 dark:text-white">Uploading &amp; Processing Workbook</h2>
              <p class="truncate text-xs text-zinc-500 dark:text-zinc-400">${escapeHtml(p.fileName)}</p>
            </div>
            <span class="font-mono text-xs font-bold tabular-nums text-zinc-950 dark:text-white">${p.percent}%</span>
          </div>
          <div class="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <div class="h-full rounded-full bg-zinc-950 transition-all duration-300 ease-out dark:bg-white" style="width:${p.percent}%"></div>
          </div>
          <p class="mt-3 text-xs text-zinc-600 dark:text-zinc-300">${escapeHtml(p.message)}</p>
        </div>
      </div>`;
  }

  function renderSidebarFooterHtml(isMobile) {
    const initials = (state.userProfile.fullName || 'User')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');

    return `
      <div class="min-w-[208px] space-y-2.5 border-t border-zinc-800 pt-4">
        <button type="button" data-ai-toggle="${isMobile ? 'mobile' : 'desktop'}"
          class="app-ai-toggle group lg-transition flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left ${
            state.aiHelperOpen
              ? 'border-white bg-white text-zinc-950'
              : 'border-zinc-800 bg-zinc-900/90 text-zinc-200 hover:border-amber-400/60 hover:bg-zinc-900'
          }">
          <span class="flex items-center gap-2.5">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
              state.aiHelperOpen ? 'bg-zinc-950 text-white' : 'bg-zinc-800 text-amber-400 group-hover:bg-amber-400 group-hover:text-zinc-950'
            }">${svgIcon('bot', 'h-4 w-4')}</span>
            <span class="min-w-0">
              <span class="flex items-center gap-1 text-xs font-semibold">
                AI Bot Helper ${svgIcon('sparkles', `h-3 w-3 ${state.aiHelperOpen ? 'text-amber-600' : 'text-amber-400'}`)}
              </span>
              <span class="block text-[10px] ${state.aiHelperOpen ? 'text-zinc-600' : 'text-zinc-400'}">${state.aiHelperOpen ? 'Helper open' : 'Tips & system guide'}</span>
            </span>
          </span>
          <span class="transition-transform duration-200 ${state.aiHelperOpen ? 'rotate-90 text-zinc-950' : 'text-zinc-500 group-hover:translate-x-0.5 group-hover:text-amber-400'}">${svgIcon('chevron-right', 'h-3.5 w-3.5')}</span>
        </button>

        <button type="button" data-nav="profile"
          class="app-nav-btn group lg-transition flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left ${
            state.activeSection === 'profile' ? 'border-white bg-white/10 text-white' : 'border-zinc-800/80 bg-zinc-900/60 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-900'
          }">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-zinc-600 bg-zinc-800 text-xs font-bold text-white transition-transform duration-200 group-hover:scale-105 group-hover:border-white">
            ${
              state.userProfile.photoDataUrl
                ? `<img src="${escapeHtml(state.userProfile.photoDataUrl)}" alt="${escapeHtml(state.userProfile.fullName || 'User avatar')}" class="h-full w-full object-cover" />`
                : `<span>${escapeHtml(initials || 'U')}</span>`
            }
          </div>
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-semibold text-white">${escapeHtml(state.userProfile.fullName || 'Set Your Name')}</div>
            <div class="truncate text-[10px] text-zinc-400">${escapeHtml(state.userProfile.role || 'Personal Information')}</div>
          </div>
        </button>

        <button type="button" class="app-dark-toggle lg-transition flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800">
          <span>${state.darkMode ? 'Light Mode' : 'Dark Mode'}</span>
          ${svgIcon(state.darkMode ? 'sun' : 'moon', `h-3.5 w-3.5 ${state.darkMode ? 'text-amber-400' : 'text-zinc-300'}`)}
        </button>
      </div>`;
  }

  function renderNavigationChrome() {
    const asideDesktop = root.querySelector('#app-desktop-sidebar');
    if (asideDesktop) {
      asideDesktop.className = `no-print hidden shrink-0 flex-col justify-between overflow-hidden border-r border-zinc-800 bg-zinc-950 text-zinc-100 transition-all duration-200 ease-out lg:flex ${
        state.sidebarOpen ? 'w-60 px-4 py-6 opacity-100' : 'w-0 border-r-0 px-0 py-6 opacity-0'
      }`;
      asideDesktop.innerHTML = `
        <div class="min-w-[208px] space-y-6">
          <div class="flex items-center gap-2.5 px-2">
            <span class="h-2.5 w-2.5 rounded-xs bg-white"></span>
            <span class="font-display text-lg font-bold tracking-tight whitespace-nowrap text-white">LedgerGrid Ops</span>
          </div>
          <nav class="space-y-1">
            ${NAV_ITEMS.map((item) => {
              const isActive = state.activeSection === item.id;
              return `
                <button type="button" data-nav="${item.id}"
                  class="app-nav-btn group lg-transition flex w-full items-center justify-between whitespace-nowrap rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                    isActive ? 'bg-white text-zinc-950 shadow-xs' : `text-zinc-400 hover:translate-x-1 ${item.textHover}`
                  }">
                  <span class="flex items-center gap-2.5">
                    ${svgIcon(item.icon, `h-4 w-4 shrink-0 transition-colors duration-200 ${isActive ? 'text-zinc-950' : `text-zinc-500 ${item.iconHover}`}`)}
                    <span>${item.label}</span>
                  </span>
                  ${!isActive ? `<span class="h-1.5 w-1.5 rounded-full opacity-0 transition-opacity duration-200 group-hover:opacity-100 ${item.dot}"></span>` : ''}
                </button>`;
            }).join('')}
          </nav>
        </div>
        ${renderSidebarFooterHtml(false)}`;
    }

    const mobileContainer = root.querySelector('#app-mobile-drawer');
    if (mobileContainer) {
      mobileContainer.className = `no-print fixed inset-0 z-40 lg:hidden ${state.mobileDrawerOpen ? 'pointer-events-auto' : 'pointer-events-none'}`;
      mobileContainer.innerHTML = `
        <div id="app-mobile-backdrop" class="fixed inset-0 bg-black/70 transition-opacity duration-200 ${state.mobileDrawerOpen ? 'opacity-100' : 'opacity-0'}"></div>
        <aside class="relative flex h-full w-64 flex-col justify-between border-r border-zinc-800 bg-zinc-950 px-4 py-6 text-zinc-100 shadow-2xl transition-transform duration-200 ease-out ${state.mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full'}">
          <div class="space-y-6">
            <div class="flex items-center justify-between px-2">
              <span class="font-display text-lg font-bold text-white">LedgerGrid Ops</span>
              <button type="button" id="app-mobile-close" class="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">${svgIcon('x', 'h-4 w-4')}</button>
            </div>
            <nav class="space-y-1">
              ${NAV_ITEMS.map((item) => {
                const isActive = state.activeSection === item.id;
                return `
                  <button type="button" data-nav="${item.id}"
                    class="app-nav-btn group lg-transition flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                      isActive ? 'bg-white text-zinc-950' : `text-zinc-400 hover:translate-x-1 ${item.textHover}`
                    }">
                    ${svgIcon(item.icon, `h-4 w-4 shrink-0 transition-colors duration-200 ${isActive ? 'text-zinc-950' : `text-zinc-500 ${item.iconHover}`}`)}
                    <span>${item.label}</span>
                  </button>`;
              }).join('')}
            </nav>
          </div>
          ${renderSidebarFooterHtml(true)}
        </aside>`;

      mobileContainer.querySelector('#app-mobile-backdrop')?.addEventListener('click', () => { state.mobileDrawerOpen = false; renderNavigationChrome(); });
      mobileContainer.querySelector('#app-mobile-close')?.addEventListener('click', () => { state.mobileDrawerOpen = false; renderNavigationChrome(); });
    }

    const topNav = root.querySelector('#app-top-nav');
    if (topNav) {
      topNav.innerHTML = NAV_ITEMS.map((link) => {
        const active = state.activeSection === link.id;
        return `
          <button type="button" data-nav="${link.id}"
            class="app-nav-btn lg-transition whitespace-nowrap shrink-0 border-b-2 py-1 text-xs font-semibold ${
              active ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
            }">${link.topLabel}</button>`;
      }).join('');
    }

    const searchEl = root.querySelector('#app-global-search');
    if (searchEl) {
      searchEl.placeholder =
        state.activeSection === 'history'
          ? 'Search uploaded reports in history...'
          : state.activeSection === 'manual'
            ? 'Search user manual...'
            : state.activeSection === 'profile'
              ? 'Search personal files...'
              : 'Search uploaded items, notifications, equipment...';
    }

    const topDarkBtn = root.querySelector('#app-top-dark-btn');
    if (topDarkBtn) {
      topDarkBtn.innerHTML = svgIcon(state.darkMode ? 'sun' : 'moon', 'h-4 w-4');
    }

    root.querySelectorAll('.app-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => selectSection(btn.dataset.nav));
    });
    root.querySelectorAll('.app-dark-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.darkMode = !state.darkMode;
        applyTheme();
        renderNavigationChrome();
      });
    });
    root.querySelectorAll('.app-ai-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aiHelperOpen = !state.aiHelperOpen;
        if (btn.dataset.aiToggle === 'mobile') state.mobileDrawerOpen = false;
        renderNavigationChrome();
        aiCtrl?.update({ isOpen: state.aiHelperOpen, appContext: getAiContext() });
      });
    });
  }

  function renderMainSection() {
    const viewSlot = root.querySelector('#app-view-slot');
    if (!viewSlot) return;

    if (state.isLoading) {
      lastRenderedWorkspaceKey = 'loading';
      viewSlot.innerHTML = `
        <div class="space-y-4">
          <div class="h-24 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800"></div>
          <div class="h-80 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800"></div>
        </div>`;
      return;
    }

    if (state.activeSection === 'workspace') {
      const ab = getActiveBatch();
      if (!ab) {
        lastRenderedWorkspaceKey = 'empty';
        viewSlot.innerHTML = `
          <div id="ws-empty-drop"
            class="lg-transition flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-zinc-300 bg-white px-6 py-24 text-center dark:border-zinc-800 dark:bg-zinc-950">
            <div class="flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
              ${svgIcon('file-spreadsheet', 'h-7 w-7')}
            </div>
            <h1 class="mt-5 text-xl font-bold text-zinc-950 dark:text-white">Workspace is Empty — Upload an Excel or CSV File</h1>
            <p class="mt-2 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              No sample or cached rows are loaded yet. Drag and drop your workbook here or click the button below to load all items, step-by-step A–AN categories, reconciled pivot summaries, and exact-date graphs.
            </p>
            <button type="button" id="ws-empty-upload-btn"
              class="lg-transition mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-zinc-950 px-5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
              ${svgIcon('upload', 'h-4 w-4')} Upload Excel / CSV Workbook
            </button>
          </div>`;

        const drop = viewSlot.querySelector('#ws-empty-drop');
        viewSlot.querySelector('#ws-empty-upload-btn')?.addEventListener('click', () => root.querySelector('#app-file-input')?.click());
        drop?.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('border-zinc-950', 'bg-zinc-100', 'dark:border-white', 'dark:bg-zinc-900'); });
        drop?.addEventListener('dragleave', () => drop.classList.remove('border-zinc-950', 'bg-zinc-100', 'dark:border-white', 'dark:bg-zinc-900'));
        drop?.addEventListener('drop', (e) => {
          e.preventDefault();
          drop.classList.remove('border-zinc-950', 'bg-zinc-100', 'dark:border-white', 'dark:bg-zinc-900');
          const f = e.dataTransfer.files?.[0];
          if (f) handleFileUpload(f);
        });
        return;
      }

      const fullAn = computeBatchAnalytics(ab, 'ALL');
      if (state.chartYearFilter !== 'ALL' && !fullAn.availableYears.includes(state.chartYearFilter)) {
        state.chartYearFilter = fullAn.availableYears[0] || 'ALL';
      }
      const chartAn = state.chartYearFilter === 'ALL' ? fullAn : computeBatchAnalytics(ab, state.chartYearFilter);
      const closedPct = fullAn.filteredRows > 0 ? Math.round((fullAn.closedCount / fullAn.filteredRows) * 100) : 0;

      // Build workspace header + stat cards + controller slots if not already mounted for workspace
      if (lastRenderedWorkspaceKey !== 'workspace_loaded') {
        viewSlot.innerHTML = `
          <div class="lg-animate-in space-y-6">
            <div id="ws-toolbar-slot"></div>
            <div id="ws-cards-slot"></div>
            <div id="ws-grid-slot"></div>
            <div id="ws-pivot-slot"></div>
            <div id="ws-charts-slot"></div>
          </div>`;
        dataGridCtrl = createDataGridController(viewSlot.querySelector('#ws-grid-slot'), {
          onSearchChange: (q) => {
            state.globalSearch = q;
            const searchEl = root.querySelector('#app-global-search');
            if (searchEl && searchEl.value !== q) searchEl.value = q;
          },
          onSlaFilterChange: (val) => {
            state.slaFilter = val;
            renderWorkspaceHeaderAndCards(ab, fullAn, closedPct);
          },
          onStatusFilterChange: (val) => {
            state.statusFilter = val;
            renderWorkspaceHeaderAndCards(ab, fullAn, closedPct);
          },
          onExportNotice: (txt) => setBanner(txt, 'info'),
        });
        pivotCtrl = createPivotSectionController(viewSlot.querySelector('#ws-pivot-slot'));
        chartsCtrl = createChartsSectionController(viewSlot.querySelector('#ws-charts-slot'), (yr) => {
          state.chartYearFilter = yr;
          const cur = getActiveBatch();
          if (cur) {
            const full = computeBatchAnalytics(cur, 'ALL');
            const scoped = yr === 'ALL' ? full : computeBatchAnalytics(cur, yr);
            chartsCtrl.update(scoped, yr);
          }
        });
        lastRenderedWorkspaceKey = 'workspace_loaded';
      }

      renderWorkspaceHeaderAndCards(ab, fullAn, closedPct);
      dataGridCtrl.update({
        batch: ab,
        searchQuery: state.globalSearch,
        slaFilter: state.slaFilter,
        statusFilter: state.statusFilter,
      });
      pivotCtrl.update(ab, fullAn);
      chartsCtrl.update(chartAn, state.chartYearFilter);
      return;
    }

    if (state.activeSection === 'history') {
      if (lastRenderedWorkspaceKey !== 'history') {
        viewSlot.innerHTML = '<div id="app-history-slot"></div>';
        historyCtrl = createHistoryViewController(viewSlot.querySelector('#app-history-slot'), {
          onOpenBatch: (id) => {
            state.activeBatchId = id;
            state.slaFilter = 'ALL';
            state.statusFilter = 'ALL';
            state.activeSection = 'workspace';
            const ab = getActiveBatch();
            if (ab) {
              const an = computeBatchAnalytics(ab, 'ALL');
              state.chartYearFilter = an.availableYears[0] || 'ALL';
            }
            renderNavigationChrome();
            renderMainSection();
          },
          onPrintPdf: (batch) => handlePrintPdf(batch),
          onExportExcel: (batch) => handleExportExcel(batch),
          onDeleteBatch: (id) => handleDeleteBatch(id),
        });
        lastRenderedWorkspaceKey = 'history';
      }
      historyCtrl.update({ batches: state.batches, activeBatchId: state.activeBatchId, searchQuery: state.globalSearch });
      return;
    }

    if (state.activeSection === 'manual') {
      if (lastRenderedWorkspaceKey !== 'manual') {
        viewSlot.innerHTML = '<div id="app-manual-slot"></div>';
        manualCtrl = createUserManualViewController(viewSlot.querySelector('#app-manual-slot'), (target) => selectSection(target));
        lastRenderedWorkspaceKey = 'manual';
      }
      manualCtrl.update(state.globalSearch);
      return;
    }

    if (state.activeSection === 'profile') {
      if (lastRenderedWorkspaceKey !== 'profile') {
        viewSlot.innerHTML = '<div id="app-profile-slot"></div>';
        profileCtrl = createPersonalInfoViewController(viewSlot.querySelector('#app-profile-slot'), {
          onSaveProfile: handleSaveProfile,
          onUploadPersonalFiles: handleUploadPersonalFiles,
          onDeletePersonalFile: handleDeletePersonalFile,
        });
        lastRenderedWorkspaceKey = 'profile';
      }
      profileCtrl.update({ profile: state.userProfile, files: state.personalFiles, searchQuery: state.globalSearch });
    }
  }

  function renderWorkspaceHeaderAndCards(ab, fullAn, closedPct) {
    const toolbarSlot = root.querySelector('#ws-toolbar-slot');
    const cardsSlot = root.querySelector('#ws-cards-slot');
    if (!toolbarSlot || !cardsSlot) return;

    toolbarSlot.innerHTML = `
      <div id="ws-top-drop" class="lg-transition flex flex-col justify-between gap-4 rounded-xl border border-zinc-200 bg-white px-5 py-4 xl:flex-row xl:items-center dark:border-zinc-800 dark:bg-zinc-950">
        <h1 class="text-lg font-bold tracking-tight text-zinc-950 dark:text-white">Work Order &amp; SLA Report Workspace</h1>
        <div class="flex flex-wrap items-center gap-2">
          <select id="ws-batch-select" class="h-9 max-w-[280px] rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
            ${state.batches.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === ab.id ? 'selected' : ''}>${escapeHtml(b.fileName)} (${b.rowCount.toLocaleString()} rows)</option>`).join('')}
          </select>
          <button type="button" id="ws-pdf-btn" class="lg-transition inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800">
            ${svgIcon('printer', 'h-3.5 w-3.5')} Print PDF
          </button>
          <button type="button" id="ws-xl-btn" class="lg-transition inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-950 px-3.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
            ${svgIcon('file-spreadsheet', 'h-3.5 w-3.5')} Convert to Excel Report
          </button>
        </div>
      </div>`;

    cardsSlot.innerHTML = `
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button type="button" id="ws-card-all" class="lg-card-hover group flex flex-col justify-between rounded-xl border bg-white p-4 text-left dark:bg-zinc-950 ${state.slaFilter === 'ALL' && state.statusFilter === 'ALL' ? 'border-zinc-950 ring-1 ring-zinc-950/10 dark:border-white dark:ring-white/15' : 'border-zinc-200 dark:border-zinc-800'}">
          <div class="flex w-full items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>Active Report Dataset</span>
            <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-950 dark:text-white">Show All ${svgIcon('arrow-right', 'h-3 w-3')}</span>
          </div>
          <div class="mt-2 flex items-baseline justify-between">
            <span class="font-mono text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">${fullAn.filteredRows.toLocaleString()}</span>
            <span class="font-mono text-xs text-zinc-500 dark:text-zinc-400">${state.batches.length} saved report${state.batches.length === 1 ? '' : 's'}</span>
          </div>
          <div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div class="h-full w-full rounded-full bg-zinc-950 dark:bg-white"></div></div>
        </button>

        <button type="button" id="ws-card-status" class="lg-card-hover group flex flex-col justify-between rounded-xl border bg-white p-4 text-left dark:bg-zinc-950 ${state.statusFilter !== 'ALL' ? 'border-zinc-950 ring-1 ring-zinc-950/10 dark:border-white dark:ring-white/15' : 'border-zinc-200 dark:border-zinc-800'}">
          <div class="flex w-full items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>Closure Rate (${closedPct}%)</span>
            <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-950 dark:text-white">${state.statusFilter === 'Open' ? 'Showing Open' : state.statusFilter === 'Closed' ? 'Showing Closed' : 'Filter Open/Closed'} ${svgIcon('arrow-right', 'h-3 w-3')}</span>
          </div>
          <div class="mt-2 flex items-baseline justify-between">
            <span class="font-mono text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">${fullAn.closedCount.toLocaleString()}</span>
            <span class="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">${fullAn.openCount.toLocaleString()} open</span>
          </div>
          <div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div class="h-full rounded-full bg-zinc-950 dark:bg-white" style="width:${closedPct}%"></div></div>
        </button>

        <button type="button" id="ws-card-sla" class="lg-card-hover group flex flex-col justify-between rounded-xl border bg-white p-4 text-left dark:bg-zinc-950 ${state.slaFilter !== 'ALL' ? 'border-zinc-950 ring-1 ring-zinc-950/10 dark:border-white dark:ring-white/15' : 'border-zinc-200 dark:border-zinc-800'}">
          <div class="flex w-full items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>SLA Compliance (${fullAn.slaCompliancePct}%)</span>
            <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-950 dark:text-white">${state.slaFilter !== 'ALL' ? `Filtered: ${escapeHtml(state.slaFilter)}` : 'Filter Overdue'} ${svgIcon('arrow-right', 'h-3 w-3')}</span>
          </div>
          <div class="mt-2 flex items-baseline justify-between">
            <span class="font-mono text-2xl font-bold tabular-nums text-teal-600 dark:text-teal-400">${fullAn.onTimeCount.toLocaleString()}</span>
            <span class="font-mono text-xs font-semibold tabular-nums text-rose-600 dark:text-rose-400">${fullAn.overdueCount.toLocaleString()} overdue</span>
          </div>
          <div class="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-rose-500/25 dark:bg-rose-950"><div class="h-full bg-teal-500" style="width:${fullAn.slaCompliancePct}%"></div></div>
        </button>

        <div class="lg-card-hover flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div class="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>Avg Closure &amp; Report Archive</span>
            <button type="button" id="ws-open-hist" class="text-[11px] font-semibold text-zinc-950 hover:underline dark:text-white">Open History →</button>
          </div>
          <div class="mt-2 flex items-baseline justify-between">
            <span class="font-mono text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">${fullAn.avgElapsedDays}d</span>
            <span class="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">Avg age: ${fullAn.avgRequestAge}d</span>
          </div>
          <div class="mt-3 flex items-center gap-2">
            <button type="button" id="ws-card-pdf" class="lg-transition flex-1 rounded-md border border-zinc-200 bg-zinc-50 py-1 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">PDF Report</button>
            <button type="button" id="ws-card-xl" class="lg-transition flex-1 rounded-md bg-zinc-950 py-1 text-[11px] font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">Excel Report</button>
          </div>
        </div>
      </div>`;

    const dropTop = toolbarSlot.querySelector('#ws-top-drop');
    dropTop?.addEventListener('dragover', (e) => { e.preventDefault(); dropTop.classList.add('border-zinc-950', 'bg-zinc-100', 'dark:border-white'); });
    dropTop?.addEventListener('dragleave', () => dropTop.classList.remove('border-zinc-950', 'bg-zinc-100', 'dark:border-white'));
    dropTop?.addEventListener('drop', (e) => {
      e.preventDefault();
      dropTop.classList.remove('border-zinc-950', 'bg-zinc-100', 'dark:border-white');
      const f = e.dataTransfer.files?.[0];
      if (f) handleFileUpload(f);
    });

    toolbarSlot.querySelector('#ws-batch-select')?.addEventListener('change', (e) => {
      state.activeBatchId = e.target.value;
      state.slaFilter = 'ALL';
      state.statusFilter = 'ALL';
      const nextB = getActiveBatch();
      if (nextB) {
        const an = computeBatchAnalytics(nextB, 'ALL');
        state.chartYearFilter = an.availableYears[0] || 'ALL';
      }
      renderMainSection();
    });
    toolbarSlot.querySelector('#ws-pdf-btn')?.addEventListener('click', () => handlePrintPdf(ab));
    toolbarSlot.querySelector('#ws-xl-btn')?.addEventListener('click', () => handleExportExcel(ab));

    const scrollToGrid = () => root.querySelector('#workspace-report-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    cardsSlot.querySelector('#ws-card-all')?.addEventListener('click', () => {
      state.slaFilter = 'ALL';
      state.statusFilter = 'ALL';
      renderWorkspaceHeaderAndCards(ab, fullAn, closedPct);
      dataGridCtrl?.update({ batch: ab, searchQuery: state.globalSearch, slaFilter: 'ALL', statusFilter: 'ALL' });
      scrollToGrid();
    });
    cardsSlot.querySelector('#ws-card-status')?.addEventListener('click', () => {
      state.slaFilter = 'ALL';
      state.statusFilter = state.statusFilter === 'Open' ? 'Closed' : 'Open';
      renderWorkspaceHeaderAndCards(ab, fullAn, closedPct);
      dataGridCtrl?.update({ batch: ab, searchQuery: state.globalSearch, slaFilter: 'ALL', statusFilter: state.statusFilter });
      scrollToGrid();
    });
    cardsSlot.querySelector('#ws-card-sla')?.addEventListener('click', () => {
      state.statusFilter = 'ALL';
      state.slaFilter = state.slaFilter === 'OVERDUE' ? 'ON TIME' : 'OVERDUE';
      renderWorkspaceHeaderAndCards(ab, fullAn, closedPct);
      dataGridCtrl?.update({ batch: ab, searchQuery: state.globalSearch, slaFilter: state.slaFilter, statusFilter: 'ALL' });
      scrollToGrid();
    });
    cardsSlot.querySelector('#ws-open-hist')?.addEventListener('click', () => selectSection('history'));
    cardsSlot.querySelector('#ws-card-pdf')?.addEventListener('click', () => handlePrintPdf(ab));
    cardsSlot.querySelector('#ws-card-xl')?.addEventListener('click', () => handleExportExcel(ab));
  }

  function selectSection(id) {
    state.activeSection = id;
    state.mobileDrawerOpen = false;
    renderNavigationChrome();
    renderMainSection();
    aiCtrl?.update({ isOpen: state.aiHelperOpen, appContext: getAiContext() });
  }

  async function handleFileUpload(file) {
    state.uploadProgress = { fileName: file.name, percent: 5, message: `Uploading ${file.name}...` };
    setBanner(null);
    renderUploadOverlay();
    try {
      const parsed = await parseSpreadsheetFile(file, (prog) => {
        state.uploadProgress = { fileName: file.name, percent: prog.percent, message: prog.message };
        renderUploadOverlay();
      });

      const duplicateIds = state.batches
        .filter(
          (b) =>
            b.fileName.toLowerCase() === parsed.fileName.toLowerCase() &&
            b.sheetName.toLowerCase() === parsed.sheetName.toLowerCase() &&
            b.rowCount === parsed.rowCount,
        )
        .map((b) => b.id);

      for (const dupId of duplicateIds) {
        await deleteBatchFromDb(dupId);
      }
      await saveBatchToDb(parsed);

      state.batches = deduplicateBatches([parsed, ...state.batches.filter((b) => !duplicateIds.includes(b.id))]);
      state.activeBatchId = parsed.id;
      state.slaFilter = 'ALL';
      state.statusFilter = 'ALL';
      state.activeSection = 'workspace';
      const fullAn = computeBatchAnalytics(parsed, 'ALL');
      state.chartYearFilter = fullAn.availableYears[0] || 'ALL';

      setBanner(`Loaded "${parsed.fileName}" (${parsed.sheetName}): ${parsed.rowCount.toLocaleString()} items across ${parsed.columnCount} columns.`, 'info');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Unable to parse the uploaded Excel or CSV file.', 'error');
    } finally {
      state.uploadProgress = null;
      renderUploadOverlay();
      renderNavigationChrome();
      renderMainSection();
      aiCtrl?.update({ isOpen: state.aiHelperOpen, appContext: getAiContext() });
    }
  }

  async function handleDeleteBatch(id) {
    await deleteBatchFromDb(id);
    state.batches = state.batches.filter((b) => b.id !== id);
    if (state.activeBatchId === id) state.activeBatchId = null;
    renderMainSection();
    aiCtrl?.update({ isOpen: state.aiHelperOpen, appContext: getAiContext() });
  }

  async function handleSaveProfile(nextProfile) {
    await saveUserProfileToDb(nextProfile);
    state.userProfile = nextProfile;
    renderNavigationChrome();
  }

  async function handleUploadPersonalFiles(fileList) {
    const uploaded = [];
    for (const file of Array.from(fileList)) {
      const dataUrl = await readFileAsDataUrl(file);
      const item = {
        id: `pf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        uploadedAt: new Date().toISOString(),
        dataUrl,
      };
      await savePersonalFileToDb(item);
      uploaded.push(item);
    }
    state.personalFiles = [...uploaded, ...state.personalFiles];
    setBanner(`Added ${uploaded.length} personal file${uploaded.length === 1 ? '' : 's'} to your vault.`, 'info');
    renderMainSection();
  }

  async function handleDeletePersonalFile(id) {
    await deletePersonalFileFromDb(id);
    state.personalFiles = state.personalFiles.filter((f) => f.id !== id);
    renderMainSection();
  }

  function handlePrintPdf(batch) {
    exportBatchToPdf(batch);
    setBanner(`PDF report generated for "${batch.fileName}" (${batch.rowCount.toLocaleString()} items).`, 'info');
  }

  function handleExportExcel(batch) {
    exportBatchToExcelReport(batch);
    setBanner(`Converted "${batch.fileName}" to multi-sheet Excel Report (Monthly Report Data, Weekly & Monthly Trends, Raw Data).`, 'info');
  }

  // Mount static page shell once
  root.innerHTML = `
    <div class="flex min-h-screen bg-zinc-50 text-zinc-950 dark:bg-black dark:text-zinc-100">
      <div id="app-upload-slot"></div>
      <div id="app-ai-slot"></div>
      <aside id="app-desktop-sidebar" aria-label="Primary sidebar"></aside>
      <div id="app-mobile-drawer"></div>

      <div class="flex min-w-0 flex-1 flex-col">
        <header class="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-zinc-200 bg-white/95 px-5 py-3 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/95">
          <div class="flex shrink-0 items-center gap-4">
            <button type="button" id="app-sidebar-toggle" aria-label="Toggle navigation sidebar"
              class="lg-transition inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-800 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
              ${svgIcon('panel-left', 'h-4 w-4')}
            </button>
            <span class="font-display text-base font-bold tracking-tight whitespace-nowrap text-zinc-950 dark:text-white">LedgerGrid Ops</span>
            <nav id="app-top-nav" class="hidden items-center gap-5 md:flex"></nav>
          </div>

          <div class="relative hidden max-w-md flex-1 sm:block">
            <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400">${svgIcon('search', 'h-3.5 w-3.5')}</span>
            <input id="app-global-search" type="search" placeholder="Search uploaded items, notifications, equipment..."
              class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 pr-8 pl-8 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white dark:focus:bg-zinc-950" />
            <button type="button" id="app-clear-search" aria-label="Clear search" class="hidden absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-950 dark:hover:text-white">
              ${svgIcon('x', 'h-3.5 w-3.5')}
            </button>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <button type="button" id="app-top-dark-btn" aria-label="Toggle dark mode"
              class="lg-transition inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-amber-400 dark:hover:bg-zinc-800">
              ${svgIcon('moon', 'h-4 w-4')}
            </button>
            <button type="button" id="app-upload-btn"
              class="lg-transition inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-zinc-950 px-4 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
              ${svgIcon('upload', 'h-3.5 w-3.5')} Upload Excel / CSV
            </button>
            <input id="app-file-input" type="file" accept=".xlsx,.xls,.csv" class="hidden" />
          </div>
        </header>

        <main class="mx-auto w-full max-w-[1440px] flex-1 space-y-6 p-6">
          <div id="app-banner-slot"></div>
          <div id="app-view-slot"></div>
        </main>
      </div>
    </div>
  `;

  aiCtrl = createSidebarAiHelperController(root.querySelector('#app-ai-slot'), () => {
    state.aiHelperOpen = false;
    renderNavigationChrome();
    aiCtrl.update({ isOpen: false, appContext: getAiContext() });
  });

  root.querySelector('#app-sidebar-toggle')?.addEventListener('click', () => {
    if (window.innerWidth >= 1024) state.sidebarOpen = !state.sidebarOpen;
    else state.mobileDrawerOpen = !state.mobileDrawerOpen;
    renderNavigationChrome();
  });

  root.querySelector('#app-top-dark-btn')?.addEventListener('click', () => {
    state.darkMode = !state.darkMode;
    applyTheme();
    renderNavigationChrome();
  });

  const fileInput = root.querySelector('#app-file-input');
  root.querySelector('#app-upload-btn')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFileUpload(file);
    e.target.value = '';
  });

  const globalSearchInput = root.querySelector('#app-global-search');
  const clearSearchBtn = root.querySelector('#app-clear-search');
  globalSearchInput?.addEventListener('input', (e) => {
    state.globalSearch = e.target.value;
    clearSearchBtn?.classList.toggle('hidden', !state.globalSearch);
    renderMainSection();
  });
  clearSearchBtn?.addEventListener('click', () => {
    state.globalSearch = '';
    if (globalSearchInput) globalSearchInput.value = '';
    clearSearchBtn.classList.add('hidden');
    renderMainSection();
  });

  applyTheme();
  renderNavigationChrome();
  renderMainSection();

  (async () => {
    try {
      const [storedBatches, storedProfile, storedFiles] = await Promise.all([
        getAllBatchesFromDb(),
        getUserProfileFromDb(),
        getAllPersonalFilesFromDb(),
      ]);
      for (const d of storedBatches.filter((b) => b.isDemo)) {
        await deleteBatchFromDb(d.id);
      }
      state.batches = deduplicateBatches(storedBatches);
      state.userProfile = storedProfile;
      state.personalFiles = storedFiles;
      state.activeBatchId = null;
    } catch (err) {
      console.error('Failed to load stored data:', err);
      state.batches = [];
      state.activeBatchId = null;
    } finally {
      state.isLoading = false;
      renderNavigationChrome();
      renderMainSection();
      aiCtrl.update({ isOpen: state.aiHelperOpen, appContext: getAiContext() });
    }
  })();
}
