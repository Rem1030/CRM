import { escapeHtml } from '../utils/dom.js';
import { svgIcon } from '../utils/icons.js';

const QUICK_PROMPTS = [
  'How do I upload 13k+ Excel rows?',
  'Why is Workspace empty when opened?',
  'Explain Pivot Grand Totals & %',
  'How do I export PDF & Excel reports?',
];

export function createSidebarAiHelperController(container, onClose) {
  const state = {
    isOpen: false,
    appContext: '',
    loading: false,
    errorMsg: null,
    input: '',
    messages: [
      {
        id: 'welcome',
        role: 'assistant',
        text: 'Hi! I am your LedgerGrid Ops Helper. Ask me how to upload workbooks, navigate 500-row batches, verify pivot totals, or export PDF/Excel reports.',
      },
    ],
  };

  async function sendQuestion(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed || state.loading) return;

    state.messages.push({ id: `u_${Date.now()}`, role: 'user', text: trimmed });
    state.input = '';
    state.errorMsg = null;
    state.loading = true;
    render();

    try {
      const res = await fetch('/api/ai-helper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          appContext: state.appContext,
          history: state.messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI Helper could not respond right now.');
      state.messages.push({ id: `a_${Date.now()}`, role: 'assistant', text: data.reply });
    } catch (err) {
      state.errorMsg = err instanceof Error ? err.message : 'Unable to connect to AI Helper.';
    } finally {
      state.loading = false;
      render();
    }
  }

  function render() {
    if (!state.isOpen) {
      container.innerHTML = '';
      return;
    }

    container.innerHTML = `
      <div role="dialog" aria-label="System AI Bot Helper"
        class="no-print lg-animate-in fixed bottom-4 left-4 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl lg:left-[252px] dark:border-zinc-800 dark:bg-zinc-950">
        <div class="flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4 py-3 text-white">
          <div class="flex items-center gap-2.5">
            <div class="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-zinc-950">
              ${svgIcon('bot', 'h-4 w-4')}
            </div>
            <div>
              <div class="flex items-center gap-1.5 text-xs font-bold">
                <span>AI System Helper</span>
                ${svgIcon('sparkles', 'h-3 w-3 text-amber-400')}
              </div>
              <p class="text-[10px] text-zinc-400">Advice &amp; step-by-step system guides</p>
            </div>
          </div>
          <button type="button" id="ai-close-btn" aria-label="Close AI helper"
            class="lg-transition rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">
            ${svgIcon('x', 'h-4 w-4')}
          </button>
        </div>

        <div class="flex flex-wrap gap-1.5 border-b border-zinc-100 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/70">
          ${QUICK_PROMPTS.map(
            (q) => `
            <button type="button" data-q="${escapeHtml(q)}" ${state.loading ? 'disabled' : ''}
              class="ai-chip group lg-transition inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:border-zinc-950 hover:bg-zinc-950 hover:text-white disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-white dark:hover:bg-white dark:hover:text-zinc-950">
              <span>${escapeHtml(q)}</span>
              <span class="transition-transform group-hover:translate-x-0.5">${svgIcon('arrow-right', 'h-2.5 w-2.5')}</span>
            </button>`,
          ).join('')}
        </div>

        <div id="ai-scroll-area" class="lg-scrollbar max-h-64 space-y-2.5 overflow-y-auto p-3 text-xs">
          ${state.messages
            .map(
              (m) => `
            <div class="flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}">
              <div class="max-w-[88%] whitespace-pre-wrap rounded-xl px-3 py-2 leading-relaxed ${
                m.role === 'user'
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                  : 'border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
              }">${escapeHtml(m.text)}</div>
            </div>`,
            )
            .join('')}
          ${
            state.loading
              ? `<div class="flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">${svgIcon('loader', 'h-3.5 w-3.5')} Checking system guide...</div>`
              : ''
          }
          ${
            state.errorMsg
              ? `<div class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">${escapeHtml(state.errorMsg)}</div>`
              : ''
          }
        </div>

        <form id="ai-form" class="flex items-center gap-2 border-t border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
          <input id="ai-input" type="text" value="${escapeHtml(state.input)}" placeholder="Ask for system tips or guidance..."
            class="lg-transition h-8 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-white" />
          <button type="submit" ${state.loading ? 'disabled' : ''} aria-label="Send message"
            class="lg-transition inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200">
            ${svgIcon('send', 'h-3.5 w-3.5')}
          </button>
        </form>
      </div>
    `;

    const scrollArea = container.querySelector('#ai-scroll-area');
    if (scrollArea) scrollArea.scrollTop = scrollArea.scrollHeight;

    container.querySelector('#ai-close-btn')?.addEventListener('click', () => onClose());
    container.querySelectorAll('.ai-chip').forEach((btn) => btn.addEventListener('click', () => sendQuestion(btn.dataset.q)));
    container.querySelector('#ai-input')?.addEventListener('input', (e) => { state.input = e.target.value; });
    container.querySelector('#ai-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      sendQuestion(state.input);
    });
  }

  return {
    update({ isOpen, appContext }) {
      state.isOpen = Boolean(isOpen);
      state.appContext = appContext || '';
      render();
    },
  };
}
