export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  res.setHeader('Cache-Control', 'no-store');
  const url = process.env.SUPABASE_URL || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';
  return res.status(200).json({
    enabled: Boolean(url && anonKey),
    supabaseUrl: url,
    supabaseAnonKey: anonKey
  });
}
