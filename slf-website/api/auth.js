import crypto from 'node:crypto';
const E = process.env;
const BASIC = '1570105181306228756', CLAIMS = '1585548745741967442';
const API = 'https://discord.com/api/v10';
const sign = v => crypto.createHmac('sha256', E.SESSION_SECRET).update(v).digest('base64url');
const cookie = (req, n) => (req.headers.cookie || '').split('; ').find(c => c.startsWith(n + '='))?.slice(n.length + 1);
const set = (n, v, age) => `${n}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const json = async (url, opt) => { const r = await fetch(url, opt); if (!r.ok) throw new Error(url.split('?')[0] + ' ' + r.status); return r.json(); };
const bot = path => json(API + path, { headers: { Authorization: `Bot ${E.DISCORD_BOT_TOKEN}` } });

async function count(channel, id) {
  if (!channel) return null;
  let before = '', total = 0;
  for (let page = 0; page < 5; page++) {
    const list = await bot(`/channels/${channel}/messages?limit=100${before}`);
    total += list.filter(m => JSON.stringify([m.content, m.embeds]).includes(id)).length;
    if (list.length < 100) break;
    before = '&before=' + list.at(-1).id;
  }
  return total;
}

export default async function handler(req, res) {
  const a = req.query.a, redirect = E.SITE_URL + '/callback';
  if (!E.SESSION_SECRET) return res.status(500).json({ error: 'not configured' });
  try {
    if (a === 'login') {
      const state = crypto.randomUUID();
      res.setHeader('Set-Cookie', set('state', state, 600));
      return res.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({ client_id: E.CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: 'identify', state }));
    }
    if (a === 'callback') {
      if (!req.query.code || req.query.state !== cookie(req, 'state')) return res.redirect('/#profile');
      const t = await json(API + '/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: E.CLIENT_ID, client_secret: E.CLIENT_SECRET, grant_type: 'authorization_code', code: req.query.code, redirect_uri: redirect }) });
      const auth = { headers: { Authorization: `Bearer ${t.access_token}` } };
      const u = await json(API + '/users/@me', auth);
      const data = Buffer.from(JSON.stringify({ id: u.id, name: u.username, display: u.global_name, avatar: u.avatar, exp: Date.now() + 36e5 })).toString('base64url');
      res.setHeader('Set-Cookie', set('slf', `${data}.${sign(data)}`, 3600));
      return res.redirect('/#profile');
    }
    if (a === 'logout') { res.setHeader('Set-Cookie', set('slf', '', 0)); return res.redirect('/#profile'); }

    const [data, sig] = (cookie(req, 'slf') || '').split('.');
    if (!data || sig !== sign(data)) return res.status(401).json({ error: 'login' });
    const u = JSON.parse(Buffer.from(data, 'base64url'));
    if (u.exp < Date.now()) return res.status(401).json({ error: 'login' });
    const out = { discord: { id: u.id, name: u.name, display: u.display || u.name, avatar: u.avatar && `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` } };

    // Bloxlink: the member's verified Roblox account in this server
    const link = await json(`https://api.blox.link/v4/public/guilds/${E.GUILD_ID}/discord-to-roblox/${u.id}`, { headers: { Authorization: E.BLOXLINK_API_KEY } })
      .catch(e => { console.error('Bloxlink:', e.message); return null; });
    const roblox = link?.robloxID;
    if (roblox) {
      const r = await json('https://users.roblox.com/v1/users/' + roblox).catch(() => null);
      const pic = await json(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${roblox}&size=150x150&format=Png`).catch(() => null);
      if (r) out.roblox = { id: r.id, name: r.name, display: r.displayName, created: r.created, avatar: pic?.data?.[0]?.imageUrl };
    }
    const member = await bot(`/guilds/${E.GUILD_ID}/members/${u.id}`).catch(() => null);
    const claims = member?.roles.includes(CLAIMS), basic = claims || member?.roles.includes(BASIC);
    if (basic) {
      const wanted = [['Infractions', E.INFRACTIONS_CHANNEL_ID], ['Promotions', E.PROMOTIONS_CHANNEL_ID], ['Tickets opened', E.TICKETS_CHANNEL_ID]];
      if (claims) wanted.push(['Tickets claimed', E.CLAIMS_CHANNEL_ID]);
      out.records = await Promise.all(wanted.map(async ([label, ch]) => ({ label, value: await count(ch, u.id).catch(() => null) })));
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json(out);
  } catch (err) {
    console.error(err.message);
    return res.status(502).json({ error: 'failed' });
  }
}
