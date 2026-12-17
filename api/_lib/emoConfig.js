export function getModelCatalog() {
  return [
    {
      key: 'general',
      id: process.env.EMO_MODEL_GENERAL || 'gemini-4-hydrogen',
      label: 'EMO Core (Gemini 4 Hydrogen — Free)',
      description: 'Model Gemini 4 gratis terbaik untuk percakapan umum, edukasi, dan penulisan.',
      capabilities: { text: true, vision: true, pdf: true, searchGrounding: true, reasoning: true },
      tier: 'free'
    },
    {
      key: 'coding',
      id: process.env.EMO_MODEL_CODING || 'gemini-3.8-flash',
      label: 'EMO Architect (Gemini 3.8 Flash — Free)',
      description: 'Model Flash gratis paling cerdas untuk coding, debugging, dan workflow kompleks.',
      capabilities: { text: true, vision: true, pdf: true, searchGrounding: true, reasoning: true },
      tier: 'free'
    },
    {
      key: 'reasoning',
      id: process.env.EMO_MODEL_REASONING || 'gemini-4-hydrogen',
      label: 'EMO DeepThink (Gemini 4 Hydrogen — Free)',
      description: 'Penalaran logis mendalam dan pemecahan masalah bertahap.',
      capabilities: { text: true, vision: true, pdf: true, searchGrounding: true, reasoning: true },
      tier: 'free'
    },
    {
      key: 'vision',
      id: process.env.EMO_MODEL_VISION || 'gemini-3.8-flash',
      label: 'EMO Vision & Docs (Gemini 3.8 Flash — Free)',
      description: 'Analisis gambar, OCR, diagram, grafik, dan dokumen PDF.',
      capabilities: { text: true, vision: true, pdf: true, searchGrounding: true, reasoning: true },
      tier: 'free'
    },
    {
      key: 'fast',
      id: process.env.EMO_MODEL_FAST || 'gemini-3.5-flash-lite',
      label: 'EMO Swift (Gemini 3.5 Flash-Lite — Free)',
      description: 'Latensi sangat rendah dengan kuota RPM gratis lebih tinggi untuk tugas ringan.',
      capabilities: { text: true, vision: true, pdf: true, searchGrounding: true, reasoning: false },
      tier: 'free-lite'
    }
  ];
}

export function resolveModelForRequest({ requestedModel, mode, hasAttachments }) {
  const catalog = getModelCatalog();

  if (requestedModel && requestedModel !== 'auto') {
    const found = catalog.find((m) => m.id === requestedModel || m.key === requestedModel);
    if (found) return found;
  }

  if (hasAttachments || mode === 'analysis' || mode === 'vision' || mode === 'coding') {
    return catalog.find((m) => m.key === 'coding') || catalog[0];
  }
  if (mode === 'reasoning' || mode === 'research') {
    return catalog.find((m) => m.key === 'reasoning') || catalog[0];
  }
  return catalog.find((m) => m.key === 'general') || catalog[0];
}

export function buildSystemPrompt({ mode = 'general', language = 'auto', tone = 'balanced', customMemory = '' }) {
  const baseIdentity = `Anda adalah EMO (Electronic Machine Intelligence), platform kecerdasan buatan modern dengan slogan "Think Beyond. Create Without Limits."
Karakteristik inti Anda:
- Cerdas, analitis, kreatif, responsif, dan terstruktur.
- JUJUR dan AKURAT: Jangan pernah mengarang fakta, angka, URL, atau hasil eksekusi yang tidak benar-benar ada. Jika Anda tidak yakin atau data tidak tersedia, katakan secara eksplisit.
- Gunakan Markdown yang rapi (heading, bullet points, tabel, dan blok kode dengan penanda bahasa) agar mudah dibaca.`;

  const modeDirectives = {
    general: 'Fokus pada kejelasan, pemahaman konteks multi-turn, dan solusi praktis yang langsung dapat diterapkan.',
    coding: 'Anda berperan sebagai Senior Software Engineer. Tulis kode yang aman, bersih, modular, bebas placeholder malas, jelaskan arsitektur atau akar masalah bug, serta berikan langkah pengujian.',
    learning: 'Anda berperan sebagai Tutor Akademik Sistematis. Jelaskan konsep dari fundamental ke lanjutan, gunakan analogi yang tepat, sertakan contoh nyata, rangkuman, dan latihan soal beserta pembahasan jika relevan.',
    research: 'Anda berperan sebagai Analis Riset. Bandingkan sudut pandang, pisahkan FAKTA terverifikasi dari OPINI/ASUMSI, sintesiskan temuan secara objektif, dan rujuk sumber jika tersedia.',
    analysis: 'Anda berperan sebagai Analis Data & Dokumen. Ekstrak poin kunci dari dokumen/tabel/gambar yang diunggah, identifikasi pola atau anomali, dan sajikan laporan terstruktur.',
    creative: 'Anda berperan sebagai Creative Director & Strategist. Hasilkan ide orisinal, struktur narasi kuat, copywriting tajam, atau konsep bisnis yang realistis.',
    reasoning: 'Anda berperan sebagai Problem Solver Analitis. Pecahkan masalah secara bertahap (step-by-step), evaluasi beberapa opsi solusi beserta pro/kontra dan risikonya, lalu berikan rekomendasi logis.',
    vision: 'Anda berperan sebagai Analis Visual. Deskripsikan objek, baca teks (OCR) secara akurat, interpretasikan diagram/grafik, dan jelaskan konteks visual tanpa menebak detail yang tidak terlihat.'
  };

  const toneDirectives = {
    balanced: 'Gunakan nada profesional, komunikatif, dan mudah dipahami.',
    concise: 'Berikan jawaban padat, langsung ke inti persoalan, minim basa-basi.',
    deep: 'Berikan analisis komprehensif, mendalam, dan mendetail.',
    friendly: 'Gunakan nada ramah, suportif, dan kolaboratif tanpa mengurangi akurasi teknis.'
  };

  const langRule =
    language === 'id'
      ? 'Selalu jawab dalam Bahasa Indonesia yang baik dan natural (kecuali istilah teknis).'
      : language === 'en'
      ? 'Always respond in clear, natural English.'
      : 'Sesuaikan bahasa jawaban dengan bahasa yang digunakan pengguna (mendukung Bahasa Indonesia dan English secara fasih).';

  const memoryBlock =
    customMemory && customMemory.trim()
      ? `\n\n[MEMORI & PREFERENSI PENGGUNA YANG DIAKTIFKAN]:\n${customMemory.trim().slice(0, 1500)}`
      : '';

  return `${baseIdentity}\n\n[MODE AKTIF: ${mode.toUpperCase()}]\n${modeDirectives[mode] || modeDirectives.general}\n\n[GAYA ADAPTIF]\n${toneDirectives[tone] || toneDirectives.balanced}\n${langRule}${memoryBlock}`;
}

const rateBucket = new Map();

export function checkRateLimit(identifier) {
  const maxRpm = Math.max(5, Number(process.env.RATE_LIMIT_RPM || 15));
  const now = Date.now();
  const windowMs = 60_000;

  const timestamps = (rateBucket.get(identifier) || []).filter((ts) => now - ts < windowMs);
  if (timestamps.length >= maxRpm) {
    return { allowed: false, retryAfterSec: Math.ceil((timestamps[0] + windowMs - now) / 1000) };
  }
  timestamps.push(now);
  rateBucket.set(identifier, timestamps);

  if (rateBucket.size > 2000) {
    for (const [key, list] of rateBucket.entries()) {
      if (!list.length || now - list[list.length - 1] > windowMs) rateBucket.delete(key);
    }
  }

  return { allowed: true, remaining: maxRpm - timestamps.length };
}

export const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf'
]);
