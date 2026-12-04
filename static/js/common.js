function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getNiceInitials(name) {
  const parts = String(name || 'User').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

async function refreshSidebarUserBadge() {
  const circleEl = document.getElementById('sidebar-avatar-circle');
  const nameEl = document.getElementById('sidebar-avatar-name');
  const roleEl = document.getElementById('sidebar-avatar-role');
  if (!circleEl || !nameEl) return;

  try {
    const res = await fetch('/api/profile');
    if (!res.ok) return;
    const p = await res.json();
    const displayName = p.fullName || 'Your Profile';
    const displayRole = p.role || 'Personal Info & Vault';
    nameEl.textContent = displayName;
    if (roleEl) roleEl.textContent = displayRole;
    if (p.photoDataUrl) {
      circleEl.innerHTML = `<img src="${escapeHtml(p.photoDataUrl)}" alt="${escapeHtml(displayName)}" />`;
    } else {
      circleEl.textContent = getNiceInitials(displayName);
    }
  } catch {
    // Silent fallback
  }
}

function initAiHelper() {
  const trigger = document.getElementById('ai-helper-trigger');
  const drawer = document.getElementById('ai-helper-drawer');
  const closeBtn = document.getElementById('ai-helper-close');
  const form = document.getElementById('ai-helper-form');
  const input = document.getElementById('ai-helper-input');
  const messagesEl = document.getElementById('ai-helper-messages');
  if (!trigger || !drawer || !form || !input || !messagesEl) return;

  trigger.addEventListener('click', () => {
    drawer.hidden = !drawer.hidden;
    if (!drawer.hidden) input.focus();
  });

  closeBtn?.addEventListener('click', () => {
    drawer.hidden = true;
  });

  const appendMsg = (role, text) => {
    const div = document.createElement('div');
    div.className = `ai-msg ${role}`;
    div.textContent = text;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  const askQuestion = async (question) => {
    const trimmed = question.trim();
    if (!trimmed) return;
    appendMsg('user', trimmed);
    input.value = '';

    const typing = document.createElement('div');
    typing.className = 'ai-msg bot';
    typing.textContent = 'Checking system guide...';
    messagesEl.appendChild(typing);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      const res = await fetch('/api/ai-helper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          appContext: document.title,
        }),
      });
      const data = await res.json();
      typing.textContent = res.ok ? data.reply : (data.error || 'AI helper could not respond.');
    } catch {
      typing.textContent = 'Unable to connect to /api/ai-helper.';
    }
    messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    askQuestion(input.value);
  });

  document.querySelectorAll('.ai-chip').forEach((btn) => {
    btn.addEventListener('click', () => askQuestion(btn.dataset.prompt || btn.textContent || ''));
  });
}

document.addEventListener('DOMContentLoaded', () => {
  if (localStorage.getItem('lg_theme') === 'dark') {
    document.documentElement.classList.add('dark');
  }

  document.getElementById('sidebar-toggle')?.addEventListener('click', () => {
    document.getElementById('app-layout')?.classList.toggle('sidebar-collapsed');
  });

  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem('lg_theme', isDark ? 'dark' : 'light');
  });

  refreshSidebarUserBadge();
  initAiHelper();
});
