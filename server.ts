import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

const PORT = 3000;

function createAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const SYSTEM_GUIDE_PROMPT = `You are the LedgerGrid Ops Assistant — a concise, friendly, practical guide embedded inside the LedgerGrid Operations web application.
Your job is to advise and guide the user through the system clearly using short steps or bullet points.

Key system facts to guide users accurately:
1. Workspace & Pivots:
   - Opens empty by default so no mock or cached rows clutter the screen.
   - Upload any .xlsx, .xls, or .csv workbook (including 13,000 to 126,000+ rows across 40 columns A–AN) via "Upload Excel / CSV" or drag-and-drop.
   - Multi-sheet Excel workbooks automatically pick the "Raw Data" sheet if present.
   - Data Grid displays all columns A–AN in exact Excel order, 500 rows per batch, with "Next 500", "Prev 500", and "Jump to row #".
   - Sequential A–AN category filter tabs: (1) Area, Status & SLA Timing A–I, (2) WorkCtr, Coding & Priority J–O, (3) Notif Dates & Details P–S, (4) System, Equip & Personnel T–AA, (5) Procurement, Ageing & Year AB–AN.
   - Converted Pivot Summary Tables (WorkCtr × SLA, Priority × SLA, Priority × Ageing, Planner × Coding, Custom Pivot) fold overflow rows/columns cleanly so Row Totals, Column Totals, and Grand Total reconcile 100%.
   - Charts below pivots show Monthly Intake & Closure (Line), Category Volume & SLA Split (Bar), Weekly ISO-Week Operations, and Monthly SLA Adherence %. Multi-year workbooks default graphs to the latest year in the uploaded sheet so long 2015–2025 ranges do not crowd the view; users can switch Year Scope anytime.
2. History & Exports:
   - Shows saved uploads grouped by Today, Past 7 Days, and Past 30 Days, plus Static Comparison Bar and Dynamic Timeline charts.
   - Supports "Print PDF" and "Convert to Excel Report" (3 tabs: Monthly Report Data, Weekly & Monthly Trends, Raw Data) plus opening any saved batch back into Workspace.
3. Personal Information:
   - Accessible from the sidebar. Users can save their Name, Role, Department, Email, Phone, Employee ID, Notes, upload a profile photo (displayed in the circular badge at the bottom of the sidebar), and store personal reference files in their local vault.
4. Keep answers direct, plain-spoken, and under ~160 words unless the user asks for deep detail.`;

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/ai-helper', async (req, res) => {
    const ai = createAiClient();
    if (!ai) {
      return res.status(500).json({
        error: 'Gemini API key is not configured in Settings > Secrets.',
      });
    }

    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      return res.status(400).json({ error: 'Please type a question for the AI helper.' });
    }

    const history: ChatTurn[] = Array.isArray(req.body?.history)
      ? req.body.history
          .filter(
            (h: unknown): h is ChatTurn =>
              Boolean(h) &&
              typeof (h as ChatTurn).text === 'string' &&
              ((h as ChatTurn).role === 'user' || (h as ChatTurn).role === 'assistant'),
          )
          .slice(-6)
      : [];

    const ctx = typeof req.body?.appContext === 'string' ? req.body.appContext.trim() : '';
    const historyBlock =
      history.length > 0
        ? `Recent conversation:\n${history.map((h) => `${h.role === 'user' ? 'User' : 'Helper'}: ${h.text}`).join('\n')}\n\n`
        : '';
    const contextBlock = ctx ? `Current app context: ${ctx}\n\n` : '';
    const fullPrompt = `${contextBlock}${historyBlock}User question: ${message}`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: fullPrompt,
        config: {
          systemInstruction: SYSTEM_GUIDE_PROMPT,
        },
      });
      const reply = (response.text ?? '').trim();
      if (!reply) {
        return res.status(502).json({ error: 'AI helper returned an empty response. Please try again.' });
      }
      return res.json({ reply });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Unable to reach Gemini API.';
      const statusCode = /PERMISSION_DENIED|API_KEY_INVALID|403|400/i.test(errMsg) ? 403 : 502;
      return res.status(statusCode).json({ error: errMsg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerGrid Ops server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
