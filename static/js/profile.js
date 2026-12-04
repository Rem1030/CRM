let currentPhotoDataUrl = '';
let allPersonalFiles = [];

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderPhotoPreview(name, photoUrl) {
  const box = document.getElementById('profile-avatar-preview');
  const removeBtn = document.getElementById('profile-photo-remove');
  if (!box) return;
  if (photoUrl) {
    box.innerHTML = `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(name)}" />`;
    if (removeBtn) removeBtn.hidden = false;
  } else {
    box.textContent = getNiceInitials(name || 'User');
    if (removeBtn) removeBtn.hidden = true;
  }
}

async function loadProfile() {
  const res = await fetch('/api/profile');
  if (!res.ok) return;
  const p = await res.json();
  document.getElementById('prof-fullname').value = p.fullName || '';
  document.getElementById('prof-role').value = p.role || '';
  document.getElementById('prof-department').value = p.department || '';
  document.getElementById('prof-employee-id').value = p.employeeId || '';
  document.getElementById('prof-email').value = p.email || '';
  document.getElementById('prof-phone').value = p.phone || '';
  document.getElementById('prof-notes').value = p.notes || '';
  currentPhotoDataUrl = p.photoDataUrl || '';
  document.getElementById('profile-display-name').textContent = p.fullName || 'Add Your Name';
  document.getElementById('profile-display-sub').textContent = `${p.role || 'Role / Job Title'}${p.department ? ` · ${p.department}` : ''}`;
  renderPhotoPreview(p.fullName, currentPhotoDataUrl);
}

async function saveProfile(e) {
  if (e) e.preventDefault();
  const payload = {
    fullName: document.getElementById('prof-fullname').value.trim(),
    role: document.getElementById('prof-role').value.trim(),
    department: document.getElementById('prof-department').value.trim(),
    employeeId: document.getElementById('prof-employee-id').value.trim(),
    email: document.getElementById('prof-email').value.trim(),
    phone: document.getElementById('prof-phone').value.trim(),
    notes: document.getElementById('prof-notes').value.trim(),
    photoDataUrl: currentPhotoDataUrl,
  };

  const res = await fetch('/api/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    document.getElementById('profile-display-name').textContent = payload.fullName || 'Add Your Name';
    document.getElementById('profile-display-sub').textContent = `${payload.role || 'Role / Job Title'}${payload.department ? ` · ${payload.department}` : ''}`;
    renderPhotoPreview(payload.fullName, currentPhotoDataUrl);
    refreshSidebarUserBadge();
    const notice = document.getElementById('profile-saved-notice');
    if (notice) {
      notice.hidden = false;
      setTimeout(() => { notice.hidden = true; }, 2400);
    }
  }
}

async function loadPersonalFiles() {
  const res = await fetch('/api/personal-files');
  if (!res.ok) return;
  allPersonalFiles = await res.json();
  renderVaultList();
}

function renderVaultList() {
  const q = (document.getElementById('vault-search')?.value || '').trim().toLowerCase();
  const filtered = q ? allPersonalFiles.filter((f) => f.name.toLowerCase().includes(q)) : allPersonalFiles;
  document.getElementById('vault-count').textContent = `${allPersonalFiles.length} stored document${allPersonalFiles.length === 1 ? '' : 's'}`;

  const list = document.getElementById('vault-list');
  if (!list) return;
  if (filtered.length === 0) {
    list.innerHTML = '<p class="muted-meta" style="text-align:center; padding: 24px 0;">No personal files uploaded yet.</p>';
    return;
  }

  list.innerHTML = filtered
    .map(
      (f) => `
      <div class="vault-item">
        <div style="min-width:0;">
          <div style="font-size:0.8rem; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(f.name)}</div>
          <div class="muted-meta tabular">${formatBytes(f.size)} · ${new Date(f.uploadedAt).toLocaleDateString()}</div>
        </div>
        <div style="display:flex; gap:6px; flex-shrink:0;">
          <a href="${escapeHtml(f.dataUrl)}" download="${escapeHtml(f.name)}" class="btn-sm">Download</a>
          <button type="button" class="btn-danger-sm vault-delete-btn" data-id="${escapeHtml(f.id)}">Delete</button>
        </div>
      </div>`,
    )
    .join('');

  list.querySelectorAll('.vault-delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await fetch(`/api/personal-files/${btn.dataset.id}`, { method: 'DELETE' });
      loadPersonalFiles();
    });
  });
}

async function uploadPersonalFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  const form = new FormData();
  for (const f of fileList) {
    form.append('files', f);
  }
  await fetch('/api/personal-files', { method: 'POST', body: form });
  loadPersonalFiles();
}

document.addEventListener('DOMContentLoaded', () => {
  loadProfile();
  loadPersonalFiles();

  document.getElementById('profile-form')?.addEventListener('submit', saveProfile);

  const photoInput = document.getElementById('profile-photo-input');
  document.getElementById('profile-avatar-preview')?.addEventListener('click', () => photoInput?.click());
  document.getElementById('profile-photo-btn')?.addEventListener('click', () => photoInput?.click());
  document.getElementById('profile-photo-remove')?.addEventListener('click', () => {
    currentPhotoDataUrl = '';
    saveProfile();
  });

  photoInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      currentPhotoDataUrl = typeof reader.result === 'string' ? reader.result : '';
      saveProfile();
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  });

  const vaultInput = document.getElementById('vault-files-input');
  document.getElementById('vault-dropzone')?.addEventListener('click', () => vaultInput?.click());
  document.getElementById('vault-add-btn')?.addEventListener('click', () => vaultInput?.click());
  vaultInput?.addEventListener('change', (e) => {
    uploadPersonalFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('vault-search')?.addEventListener('input', renderVaultList);
});
