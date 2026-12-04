import { escapeHtml } from '../utils/dom.js';
import { svgIcon } from '../utils/icons.js';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileIconName(mime, name) {
  const lower = String(name || '').toLowerCase();
  if (String(mime || '').startsWith('image/')) return 'image';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) return 'file-spreadsheet';
  if (lower.endsWith('.pdf') || lower.endsWith('.doc') || lower.endsWith('.docx') || lower.endsWith('.txt')) return 'file-text';
  return 'file';
}

export function createPersonalInfoViewController(container, callbacks) {
  const state = {
    profile: null,
    form: null,
    files: [],
    searchQuery: '',
    savedNotice: false,
    isSaving: false,
  };

  function handlePhotoUpload(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      state.form = { ...state.form, photoDataUrl: dataUrl, updatedAt: new Date().toISOString() };
      await callbacks.onSaveProfile(state.form);
      state.savedNotice = true;
      render();
      setTimeout(() => { state.savedNotice = false; }, 2500);
    };
    reader.readAsDataURL(file);
  }

  function render() {
    if (!state.form) {
      container.innerHTML = '';
      return;
    }

    const f = state.form;
    const q = state.searchQuery.trim().toLowerCase();
    const filteredFiles = !q
      ? state.files
      : state.files.filter((it) => it.name.toLowerCase().includes(q) || it.mimeType.toLowerCase().includes(q));

    const initials = (f.fullName || 'User')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');

    container.innerHTML = `
      <div class="lg-animate-in space-y-6">
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950">
          <div>
            <div class="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-200">
              ${svgIcon('user', 'h-4 w-4')} User Profile &amp; Personal Document Vault
            </div>
            <h1 class="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">Personal Information</h1>
            <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Update your profile photo and details (displayed live at the bottom of the sidebar) and store your personal reference files.
            </p>
          </div>
          ${
            state.savedNotice
              ? `<span class="lg-animate-in inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                  ${svgIcon('check', 'h-3.5 w-3.5')} Saved to profile
                </span>`
              : ''
          }
        </div>

        <div class="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <!-- Profile Form -->
          <form id="pi-form" class="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 xl:col-span-7 dark:border-zinc-800 dark:bg-zinc-950">
            <div class="flex flex-wrap items-center gap-5 border-b border-zinc-100 pb-5 dark:border-zinc-800">
              <div class="group relative">
                <button type="button" id="pi-avatar-btn" title="Upload profile photo"
                  class="lg-transition relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-zinc-300 bg-zinc-950 text-xl font-bold text-white hover:border-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-white">
                  ${
                    f.photoDataUrl
                      ? `<img src="${escapeHtml(f.photoDataUrl)}" alt="${escapeHtml(f.fullName || 'User profile')}" class="h-full w-full object-cover" />`
                      : `<span>${escapeHtml(initials || 'U')}</span>`
                  }
                  <span class="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    ${svgIcon('camera', 'h-5 w-5 text-white')}
                  </span>
                </button>
                <input id="pi-photo-input" type="file" accept="image/*" class="hidden" />
              </div>

              <div class="min-w-0 flex-1 space-y-2">
                <h2 class="text-base font-semibold text-zinc-950 dark:text-white">${escapeHtml(f.fullName || 'Add Your Name')}</h2>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">
                  ${escapeHtml(f.role || 'Role / Job Title')}${f.department ? ` · ${escapeHtml(f.department)}` : ''}
                </p>
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <button type="button" id="pi-upload-photo-btn"
                    class="lg-transition inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
                    ${svgIcon('camera', 'h-3.5 w-3.5')} Upload Photo
                  </button>
                  ${
                    f.photoDataUrl
                      ? `<button type="button" id="pi-remove-photo-btn"
                          class="lg-transition inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800">
                          Remove Photo
                        </button>`
                      : ''
                  }
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label class="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Full Name</label>
                <input id="pi-fullName" type="text" value="${escapeHtml(f.fullName)}" placeholder="e.g. Juan Dela Cruz"
                  class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Role / Position</label>
                <input id="pi-role" type="text" value="${escapeHtml(f.role)}" placeholder="e.g. Maintenance Planner"
                  class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Department / Plant Area</label>
                <input id="pi-department" type="text" value="${escapeHtml(f.department)}" placeholder="e.g. Engineering Operations"
                  class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
              </div>
              <div>
                <label class="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Employee / Staff ID</label>
                <input id="pi-employeeId" type="text" value="${escapeHtml(f.employeeId)}" placeholder="e.g. EMP-2048"
                  class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
              </div>
              <div>
                <label class="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  ${svgIcon('mail', 'h-3.5 w-3.5 text-zinc-400')} Email Address
                </label>
                <input id="pi-email" type="email" value="${escapeHtml(f.email)}" placeholder="name@company.com"
                  class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
              </div>
              <div>
                <label class="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  ${svgIcon('phone', 'h-3.5 w-3.5 text-zinc-400')} Phone / Contact
                </label>
                <input id="pi-phone" type="text" value="${escapeHtml(f.phone)}" placeholder="+63 9XX XXX XXXX"
                  class="lg-transition h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
              </div>
            </div>

            <div>
              <label class="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">Operational Notes / Shift Info</label>
              <textarea id="pi-notes" rows="3" placeholder="Add shift schedule, assigned work centers, or reporting notes..."
                class="lg-transition w-full rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-950 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white">${escapeHtml(f.notes)}</textarea>
            </div>

            <div class="flex items-center justify-end gap-3 pt-2">
              <button type="submit" ${state.isSaving ? 'disabled' : ''}
                class="lg-transition inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-950 px-5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
                ${svgIcon('check', 'h-3.5 w-3.5')} ${state.isSaving ? 'Saving...' : 'Save Personal Information'}
              </button>
            </div>
          </form>

          <!-- Personal Files Vault -->
          <section class="flex flex-col space-y-4 rounded-xl border border-zinc-200 bg-white p-6 xl:col-span-5 dark:border-zinc-800 dark:bg-zinc-950">
            <div class="flex items-center justify-between gap-2">
              <div>
                <h2 class="text-base font-semibold text-zinc-950 dark:text-white">Personal Files</h2>
                <p class="text-xs text-zinc-500 dark:text-zinc-400">${state.files.length} stored document${state.files.length === 1 ? '' : 's'}</p>
              </div>
              <button type="button" id="pi-add-files-btn"
                class="lg-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800">
                ${svgIcon('upload', 'h-3.5 w-3.5')} Add Files
              </button>
              <input id="pi-files-input" type="file" multiple class="hidden" />
            </div>

            <div id="pi-files-drop"
              class="lg-transition cursor-pointer rounded-xl border-2 border-dashed border-zinc-200 bg-zinc-50 p-5 text-center hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-zinc-600">
              <div class="mx-auto flex justify-center text-zinc-700 dark:text-zinc-300">${svgIcon('upload', 'h-5 w-5')}</div>
              <p class="mt-2 text-xs font-semibold text-zinc-900 dark:text-white">Drop personal files here or click to browse</p>
              <p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">PDFs, IDs, spreadsheets, templates, SOPs, or photos</p>
            </div>

            <div class="lg-scrollbar max-h-[360px] flex-1 space-y-2 overflow-y-auto pr-1">
              ${
                filteredFiles.length === 0
                  ? `<div class="rounded-lg border border-zinc-100 bg-zinc-50/70 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">No personal files uploaded yet.</div>`
                  : filteredFiles
                      .map(
                        (item) => `
                      <div class="lg-card-hover group flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 hover:border-zinc-950 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-zinc-500">
                        <div class="flex min-w-0 items-center gap-3">
                          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-zinc-900 transition-colors group-hover:bg-zinc-950 group-hover:text-white dark:bg-zinc-800 dark:text-zinc-100 dark:group-hover:bg-white dark:group-hover:text-zinc-950">
                            ${svgIcon(getFileIconName(item.mimeType, item.name), 'h-4 w-4')}
                          </div>
                          <div class="min-w-0">
                            <p class="truncate text-xs font-semibold text-zinc-950 dark:text-white">${escapeHtml(item.name)}</p>
                            <p class="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">${formatBytes(item.size)} · ${escapeHtml(new Date(item.uploadedAt).toLocaleDateString())}</p>
                          </div>
                        </div>
                        <div class="flex shrink-0 items-center gap-1">
                          <a href="${escapeHtml(item.dataUrl)}" download="${escapeHtml(item.name)}" title="Download file"
                            class="lg-transition inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-950 hover:text-white dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-white dark:hover:text-zinc-950">
                            ${svgIcon('download', 'h-3.5 w-3.5')}
                          </a>
                          <button type="button" data-del-file="${escapeHtml(item.id)}" title="Delete file"
                            class="pi-del-file lg-transition inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:border-rose-500 hover:bg-rose-50 hover:text-rose-600 dark:border-zinc-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400">
                            ${svgIcon('trash', 'h-3.5 w-3.5')}
                          </button>
                        </div>
                      </div>`,
                      )
                      .join('')
              }
            </div>
          </section>
        </div>
      </div>
    `;

    const photoInput = container.querySelector('#pi-photo-input');
    const filesInput = container.querySelector('#pi-files-input');
    const filesDrop = container.querySelector('#pi-files-drop');

    container.querySelector('#pi-avatar-btn')?.addEventListener('click', () => photoInput?.click());
    container.querySelector('#pi-upload-photo-btn')?.addEventListener('click', () => photoInput?.click());
    photoInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handlePhotoUpload(file);
      e.target.value = '';
    });

    container.querySelector('#pi-remove-photo-btn')?.addEventListener('click', async () => {
      state.form = { ...state.form, photoDataUrl: '', updatedAt: new Date().toISOString() };
      await callbacks.onSaveProfile(state.form);
      render();
    });

    ['fullName', 'role', 'department', 'employeeId', 'email', 'phone', 'notes'].forEach((field) => {
      container.querySelector(`#pi-${field}`)?.addEventListener('input', (e) => {
        state.form[field] = e.target.value;
      });
    });

    container.querySelector('#pi-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.isSaving = true;
      render();
      try {
        state.form.updatedAt = new Date().toISOString();
        await callbacks.onSaveProfile(state.form);
        state.savedNotice = true;
        setTimeout(() => { state.savedNotice = false; }, 2500);
      } finally {
        state.isSaving = false;
        render();
      }
    });

    container.querySelector('#pi-add-files-btn')?.addEventListener('click', () => filesInput?.click());
    filesDrop?.addEventListener('click', () => filesInput?.click());
    filesDrop?.addEventListener('dragover', (e) => {
      e.preventDefault();
      filesDrop.classList.add('border-zinc-950', 'bg-zinc-100', 'dark:border-white');
    });
    filesDrop?.addEventListener('dragleave', () => {
      filesDrop.classList.remove('border-zinc-950', 'bg-zinc-100', 'dark:border-white');
    });
    filesDrop?.addEventListener('drop', async (e) => {
      e.preventDefault();
      filesDrop.classList.remove('border-zinc-950', 'bg-zinc-100', 'dark:border-white');
      if (e.dataTransfer.files?.length > 0) await callbacks.onUploadPersonalFiles(e.dataTransfer.files);
    });
    filesInput?.addEventListener('change', async (e) => {
      if (e.target.files?.length > 0) await callbacks.onUploadPersonalFiles(e.target.files);
      e.target.value = '';
    });

    container.querySelectorAll('.pi-del-file').forEach((btn) => {
      btn.addEventListener('click', () => callbacks.onDeletePersonalFile(btn.dataset.delFile));
    });
  }

  return {
    update({ profile, files, searchQuery }) {
      const profileChanged = state.profile !== profile;
      state.profile = profile;
      if (profileChanged || !state.form) state.form = { ...profile };
      state.files = files || [];
      state.searchQuery = searchQuery || '';
      render();
    },
  };
}
