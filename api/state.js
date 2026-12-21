import crypto from 'crypto';

const REDIS_KEY = 'statlogue:app_state_v1';

function getRedisConfig() {
  const url =
    process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  const token =
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  return { url: url.replace(/\/$/, ''), token };
}

function isPasswordValid(provided, expected) {
  if (!expected) return true;
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  const { url, token } = getRedisConfig();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const authRequired = Boolean(adminPassword);

  if (!url || !token) {
    return res.status(503).json({
      error: 'Redis 환경변수가 연결되지 않았습니다.',
      authRequired,
    });
  }

  try {
    if (req.method === 'GET') {
      const r = await fetch(`${url}/get/${encodeURIComponent(REDIS_KEY)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await r.json();
      const raw = json?.result;
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw || null;
      return res.status(200).json({ ok: true, data, authRequired });
    }

    if (req.method === 'POST') {
      const providedPw = String(req.headers['x-admin-password'] || '');
      if (authRequired && !isPasswordValid(providedPw, adminPassword)) {
        return res.status(401).json({
          error: '관리자 비밀번호가 올바르지 않습니다.',
          authRequired: true,
        });
      }

      const body =
        typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

      if (body.action === 'verify') {
        return res.status(200).json({ ok: true, authRequired });
      }

      const data = body.data;
      if (!data || !Array.isArray(data.players)) {
        return res.status(400).json({ error: '잘못된 데이터 형식입니다.' });
      }

      const r = await fetch(`${url}/set/${encodeURIComponent(REDIS_KEY)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(JSON.stringify(data)),
      });
      if (!r.ok) {
        const text = await r.text();
        return res.status(502).json({ error: text });
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: '허용되지 않은 메서드입니다.' });
  } catch (err) {
    return res.status(500).json({ error: String(err?.message || err) });
  }
}
