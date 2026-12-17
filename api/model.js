impor { getModelCatalog } dari './_lib/emoConfig.js';

ekspor fungsi default handler(req, res) {
  jika (metode yang diminta !== 'GET') {
    return res.status(405).json({ error: 'Metode tidak diizinkan' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    models: getModelCatalog(),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY)
  });
}
