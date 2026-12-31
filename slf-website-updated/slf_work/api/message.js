import crypto from 'node:crypto';
const E = process.env;
const API = 'https://discord.com/api/v10';
const ROLE_ID = '1569006347402350682';
const CHANNEL_ID = '1568226297124098132';
const sign = v => crypto.createHmac('sha256', E.SESSION_SECRET).update(v).digest('base64url');
const cookie = (req, n) => (req.headers.cookie || '').split('; ').find(c => c.startsWith(n + '='))?.slice(n.length + 1);
const json = async (url, opt) => { const r = await fetch(url, opt); if (!r.ok) throw new Error('Discord API ' + r.status); return r.json(); };
const bot = (path, opt = {}) => json(API + path, { ...opt, headers: { Authorization: `Bot ${E.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json', ...(opt.headers || {}) } });

async function authorised(req) {
  const [data, sig] = (cookie(req, 'slf') || '').split('.');
  if (!data || !sig || sig !== sign(data)) return null;
  let user;
  try { user = JSON.parse(Buffer.from(data, 'base64url')); } catch { return null; }
  if (!user.id || user.exp < Date.now()) return null;
  const member = await bot(`/guilds/${E.GUILD_ID}/members/${user.id}`).catch(() => null);
  return member?.roles?.includes(ROLE_ID) ? user : null;
}

export default async function handler(req, res) {
  if (!E.SESSION_SECRET || !E.DISCORD_BOT_TOKEN || !E.GUILD_ID) return res.status(500).json({ error: 'The message service is not configured.' });
  try {
    const user = await authorised(req);
    if (!user) return res.status(401).json({ error: 'You are not authorised to use this feature.' });
    if (req.method === 'GET') return res.status(200).json({ allowed: true });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 1900) return res.status(400).json({ error: 'Enter a message between 1 and 1900 characters.' });
    await bot(`/channels/${CHANNEL_ID}/messages`, { method: 'POST', body: JSON.stringify({ content, allowed_mentions: { parse: [] } }) });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ sent: true });
  } catch (err) {
    console.error('message endpoint:', err.message);
    return res.status(502).json({ error: 'Discord could not accept the message. Please try again.' });
  }
}
