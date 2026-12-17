import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_MIME_TYPES,
  buildSystemPrompt,
  checkRateLimit,
  resolveModelForRequest
} from './_lib/emoConfig.js';

export const config = {
  maxDuration: 60
};

function sendSSE(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }
  return req.body;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metode tidak diizinkan. Gunakan POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY belum dikonfigurasi di environment server. Tambahkan GEMINI_API_KEY pada pengaturan Vercel atau file .env.'
    });
  }

  const clientIp =
    (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'anonymous';

  const rate = checkRateLimit(clientIp);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    return res.status(429).json({
      error: `Batas permintaan tercapai. Silakan coba lagi dalam ${rate.retryAfterSec} detik.`
    });
  }

  let body;
  try {
    body = parseBody(req);
  } catch {
    return res.status(400).json({ error: 'Format JSON tidak valid.' });
  }

  const {
    messages = [],
    mode = 'general',
    model = 'auto',
    language = 'auto',
    tone = 'balanced',
    enableSearch = false,
    memoryEnabled = true,
    customMemory = '',
    attachments = []
  } = body;

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Riwayat pesan tidak boleh kosong.' });
  }

  if (!Array.isArray(attachments) || attachments.length > 4) {
    return res.status(400).json({ error: 'Maksimal 4 lampiran per permintaan.' });
  }

  const validatedAttachments = [];
  for (const att of attachments) {
    if (!att || typeof att !== 'object') continue;
    if (att.kind === 'inline') {
      if (!ALLOWED_MIME_TYPES.has(att.mimeType)) {
        return res.status(400).json({ error: `Tipe file tidak didukung: ${att.mimeType}` });
      }
      if (typeof att.data !== 'string' || att.data.length > 4_200_000) {
        return res.status(400).json({ error: `Ukuran file "${att.name}" melebihi batas (~3 MB).` });
      }
      validatedAttachments.push(att);
    } else if (att.kind === 'text') {
      validatedAttachments.push({
        kind: 'text',
        name: String(att.name || 'dokumen.txt').slice(0, 120),
        textContent: String(att.textContent || '').slice(0, 120_000)
      });
    }
  }

  const selectedModelInfo = resolveModelForRequest({
    requestedModel: model,
    mode,
    hasAttachments: validatedAttachments.length > 0
  });

  const recentMessages = messages.slice(-24);
  const contents = recentMessages.map((msg, index) => {
    const isLastUserMessage = index === recentMessages.length - 1 && msg.role === 'user';
    const role = msg.role === 'assistant' ? 'model' : 'user';
    const text = String(msg.content || '').slice(0, 32_000);
    const parts = [];

    if (isLastUserMessage && validatedAttachments.length > 0) {
      for (const att of validatedAttachments) {
        if (att.kind === 'inline') {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.data
            }
          });
        } else if (att.kind === 'text') {
          parts.push({
            text: `[LAMPIRAN FILE: ${att.name}]\n\`\`\`\n${att.textContent}\n\`\`\``
          });
        }
      }
    }

    if (text.trim()) {
      parts.push({ text });
    } else if (parts.length === 0) {
      parts.push({ text: 'Analisis lampiran yang diberikan.' });
    }

    return { role, parts };
  });

  const systemInstruction = buildSystemPrompt({
    mode,
    language,
    tone,
    customMemory: memoryEnabled ? customMemory : ''
  });

  const useSearch = Boolean(enableSearch) && selectedModelInfo.capabilities.searchGrounding;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  let aborted = false;
  req.on('close', () => {
    aborted = true;
  });

  sendSSE(res, 'meta', {
    modelId: selectedModelInfo.id,
    modelLabel: selectedModelInfo.label,
    mode,
    searchEnabled: useSearch
  });

  try {
    const ai = new GoogleGenAI({ apiKey });
    const generateConfig = {
      systemInstruction,
      temperature: mode === 'coding' || mode === 'reasoning' ? 0.35 : mode === 'creative' ? 0.85 : 0.6
    };

    if (useSearch) {
      generateConfig.tools = [{ googleSearch: {} }];
    }

    let stream;
    try {
      stream = await ai.models.generateContentStream({
        model: selectedModelInfo.id,
        contents,
        config: generateConfig
      });
    } catch (toolErr) {
      if (useSearch && (toolErr?.status === 400 || toolErr?.status === 403)) {
        delete generateConfig.tools;
        sendSSE(res, 'delta', {
          text: '> *Info: Google Search Grounding hanya tersedia di Gemini Paid Tier. EMO melanjutkan jawaban menggunakan pengetahuan model Free Tier.*\n\n'
        });
        stream = await ai.models.generateContentStream({
          model: selectedModelInfo.id,
          contents,
          config: generateConfig
        });
      } else {
        throw toolErr;
      }
    }

    const collectedSources = new Map();
    let webQueries = [];

    for await (const chunk of stream) {
      if (aborted) break;

      if (chunk.text) {
        sendSSE(res, 'delta', { text: chunk.text });
      }

      const grounding = chunk.candidates?.[0]?.groundingMetadata;
      if (grounding) {
        if (Array.isArray(grounding.webSearchQueries)) {
          webQueries = [...new Set([...webQueries, ...grounding.webSearchQueries])];
        }
        if (Array.isArray(grounding.groundingChunks)) {
          for (const gChunk of grounding.groundingChunks) {
            if (gChunk.web?.uri) {
              collectedSources.set(gChunk.web.uri, {
                uri: gChunk.web.uri,
                title: gChunk.web.title || gChunk.web.uri
              });
            }
          }
        }
      }
    }

    if (!aborted) {
      if (collectedSources.size > 0 || webQueries.length > 0) {
        sendSSE(res, 'grounding', {
          queries: webQueries,
          sources: Array.from(collectedSources.values())
        });
      }
      sendSSE(res, 'done', { ok: true });
    }
  } catch (err) {
    console.error('[EMO /api/chat Error]', err);
    if (!aborted) {
      const status = err?.status || 500;
      let friendlyMessage = 'Terjadi gangguan saat menghubungi model AI.';
      if (status === 401 || status === 403) {
        friendlyMessage = `Akses ditolak untuk model "${selectedModelInfo.id}". Periksa GEMINI_API_KEY Anda.`;
      } else if (status === 404) {
        friendlyMessage = `Model "${selectedModelInfo.id}" tidak tersedia pada project API Anda. Coba ganti model di dropdown atas (misal gemini-3.8-flash atau gemini-3.5-flash-lite).`;
      } else if (status === 429) {
        friendlyMessage = 'Batas kuota gratis Gemini API (RPM/TPM) sedang penuh (429). Tunggu beberapa detik atau pilih EMO Swift (gemini-3.5-flash-lite).';
      } else if (err?.message) {
        friendlyMessage = `Error AI (${status}): ${err.message}`;
      }
      sendSSE(res, 'error', { message: friendlyMessage, status });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
