export const DEFAULT_USER_PROFILE = {
  id: 'primary_user',
  fullName: '',
  role: '',
  department: '',
  email: '',
  phone: '',
  employeeId: '',
  notes: '',
  photoDataUrl: '',
  updatedAt: '',
};

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function uploadWorkbookWithProgress(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const pct = Math.min(55, Math.max(8, Math.round((e.loaded / e.total) * 55)));
        onProgress?.({ percent: pct, message: `Uploading ${file.name}...` });
      }
    };

    xhr.upload.onload = () => {
      onProgress?.({ percent: 72, message: `Parsing & categorizing "${file.name}" on server...` });
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.({ percent: 100, message: 'Complete' });
          resolve(data);
        } else {
          reject(new Error(data.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Invalid response from upload server.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload.'));

    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

export function fetchBatches(includeSummary = false) {
  return jsonFetch(`/api/batches${includeSummary ? '?summary=1' : ''}`);
}

export function fetchBatchDetail(batchId, year = 'ALL') {
  return jsonFetch(`/api/batches/${encodeURIComponent(batchId)}?year=${encodeURIComponent(year)}`);
}

export function fetchBatchAnalytics(batchId, year = 'ALL') {
  return jsonFetch(`/api/batches/${encodeURIComponent(batchId)}/analytics?year=${encodeURIComponent(year)}`);
}

export function fetchBatchRows(batchId, params) {
  const qs = new URLSearchParams(params).toString();
  return jsonFetch(`/api/batches/${encodeURIComponent(batchId)}/rows?${qs}`);
}

export function fetchCustomPivot(batchId, rowKey, colKey, metric) {
  const qs = new URLSearchParams({ rowKey, colKey, metric }).toString();
  return jsonFetch(`/api/batches/${encodeURIComponent(batchId)}/custom-pivot?${qs}`);
}

export function fetchBatchDiff(baseId, targetId) {
  const qs = new URLSearchParams({ base: baseId, target: targetId }).toString();
  return jsonFetch(`/api/batches/diff?${qs}`);
}

export function deleteBatch(batchId) {
  return jsonFetch(`/api/batches/${encodeURIComponent(batchId)}`, { method: 'DELETE' });
}

export function getExportUrl(batchId, format, params = {}) {
  const qs = new URLSearchParams(params).toString();
  return `/api/batches/${encodeURIComponent(batchId)}/export/${format}${qs ? `?${qs}` : ''}`;
}

export function fetchUserProfile() {
  return jsonFetch('/api/profile');
}

export function saveUserProfile(profile) {
  return jsonFetch('/api/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
}

export function fetchPersonalFiles() {
  return jsonFetch('/api/personal-files');
}

export function uploadPersonalFiles(fileList) {
  const form = new FormData();
  for (const f of Array.from(fileList)) {
    form.append('files', f);
  }
  return jsonFetch('/api/personal-files', { method: 'POST', body: form });
}

export function deletePersonalFile(fileId) {
  return jsonFetch(`/api/personal-files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
}
