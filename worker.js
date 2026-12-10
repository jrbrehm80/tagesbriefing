// Cloudflare Worker für das Tagesbriefing
// 1) Proxy für News, Kalender und Fahrpläne  →  https://NAME.workers.dev/?url=...
// 2) Abgleich der Einstellungen zwischen Geräten  →  https://NAME.workers.dev/sync
// 3) Benachrichtigungen (Web-Push)  →  /push/...  plus Zeitplan (Cron-Trigger alle 5 Minuten)
//    Benötigt: KV-Namespace mit der Bindung BRIEFING und die geheime Variable SYNC_KEY
//    Optional: Variable ERLAUBT_EXTRA = "www.beispiel.de, feuerwehr-beispiel.de" für weitere Seiten
//              Variable VAPID_SUB = "mailto:du@beispiel.de" (Kontaktadresse für die Push-Dienste)

const ERLAUBT = [
  'www.tagesschau.de', 'www.bing.com', 'efa.vgn.de', 'dbf.finalrewind.org',
  'calendar.google.com', 'outlook.live.com', 'outlook.office365.com'
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key'
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    // ---- Abgleich und Benachrichtigungen: nur mit Schlüssel ----
    if (url.pathname === '/sync' || url.pathname.startsWith('/push/')) {
      if (!env.BRIEFING || !env.SYNC_KEY)
        return new Response('Abgleich nicht eingerichtet (KV-Bindung BRIEFING oder SYNC_KEY fehlt)', { status: 501, headers: CORS });
      if (url.pathname === '/push/key') return json({ key: (await vapidKeys(env)).pub });
      if (req.headers.get('X-Sync-Key') !== env.SYNC_KEY)
        return new Response('Falscher Abgleich-Schlüssel', { status: 401, headers: CORS });

      if (url.pathname === '/sync') {
        if (req.method === 'GET') {
          const v = await env.BRIEFING.get('daten');
          return new Response(v || '{}', { headers: { ...CORS, 'Content-Type': 'application/json' } });
        }
        if (req.method === 'PUT') {
          const t = await req.text();
          if (t.length > 1000000) return new Response('Daten zu groß', { status: 413, headers: CORS });
          try { JSON.parse(t); } catch { return new Response('Ungültige Daten', { status: 400, headers: CORS }); }
          await env.BRIEFING.put('daten', t);
          return new Response('ok', { headers: CORS });
        }
        return new Response('Methode nicht erlaubt', { status: 405, headers: CORS });
      }
      // Gerät an- und abmelden
      if (url.pathname === '/push/sub') {
        const body = await req.json().catch(() => ({}));
        let subs = JSON.parse(await env.BRIEFING.get('subs') || '[]');
        if (req.method === 'POST' && body.endpoint && body.keys?.p256dh && body.keys?.auth) {
          subs = subs.filter(s => s.endpoint !== body.endpoint).concat([{ endpoint: body.endpoint, keys: body.keys, name: String(body.name || 'Gerät').slice(0, 40), at: Date.now() }]);
        } else if (req.method === 'DELETE' && body.endpoint) subs = subs.filter(s => s.endpoint !== body.endpoint);
        else return new Response('Ungültige Anmeldung', { status: 400, headers: CORS });
        await env.BRIEFING.put('subs', JSON.stringify(subs.slice(-10)));
        return json({ ok: true, devices: subs.length });
      }
      // Tagesplan vom Briefing (Homeoffice, frei, Ankunftsziel je Tag)
      if (url.pathname === '/push/plan' && req.method === 'PUT') {
        const t = await req.text(); if (t.length > 20000) return new Response('zu groß', { status: 413, headers: CORS });
        await env.BRIEFING.put('plan', t);
        return json({ ok: true });
      }
      if (url.pathname === '/push/test' && req.method === 'POST') {
        const r = await notifyAll(env, { title: 'Tagesbriefing', body: 'Benachrichtigungen funktionieren.', tag: 'test' });
        return json(r);
      }
      if (url.pathname === '/push/check' && req.method === 'POST') return json(await check(env, true));
      return new Response('Unbekannt', { status: 404, headers: CORS });
    }

    // ---- Proxy ----
    try {
      const u = url.searchParams.get('url');
      if (!u) return new Response('url fehlt', { status: 400, headers: CORS });
      const ziel = new URL(u);
      if (!ERLAUBT.concat((env.ERLAUBT_EXTRA || '').split(/[,\s]+/).filter(Boolean)).includes(ziel.hostname))
        return new Response('Host nicht erlaubt: ' + ziel.hostname, { status: 403, headers: CORS });
      const r = await fetch(ziel, { headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36',
        'Accept': 'application/json, application/xml, text/calendar, text/plain, */*',
        'Accept-Language': 'de-DE,de;q=0.9',
        'Cookie': 'CONSENT=YES+; SOCS=CAI'
      }});
      return new Response(r.body, { status: r.status, headers: {
        ...CORS, 'Content-Type': r.headers.get('Content-Type') || 'text/plain'
      }});
    } catch (e) {
      return new Response('Proxy-Fehler: ' + e.message, { status: 502, headers: CORS });
    }
  },

  // Zeitplan: in Cloudflare unter Settings → Triggers → Cron „*/5 * * * *“ anlegen
  async scheduled(event, env, ctx) { ctx.waitUntil(check(env, false).catch(() => {})); }
};

/* ================= Prüfung: Losfahr-Erinnerung, Stau, Wetterwarnungen ================= */
const TZ = 'Europe/Berlin';
function local(d = new Date()) {   // Datum/Uhrzeit in deutscher Zeit
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`;
const toMin = t => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + (m || 0); };

async function holidays(env, year) {
  const k = 'hol-' + year, c = await env.BRIEFING.get(k); if (c) return JSON.parse(c);
  try {
    const r = await fetch(`https://openholidaysapi.org/PublicHolidays?countryIsoCode=DE&languageIsoCode=DE&subdivisionCode=DE-BY&validFrom=${year}-01-01&validTo=${year}-12-31`);
    const days = (await r.json()).map(h => h.startDate);
    await env.BRIEFING.put(k, JSON.stringify(days), { expirationTtl: 60 * 60 * 24 * 40 });
    return days;
  } catch { return []; }
}
function onVacation(S, ymd) {
  return String(S.urlaub || '').split('\n').some(l => {
    const m = l.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s*[-–bis]+\s*(\d{1,2})\.(\d{1,2})\.(\d{4}))?/); if (!m) return false;
    const a = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, b = m[4] ? `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}` : a;
    return ymd >= a && ymd <= b;
  });
}

async function check(env, manual) {
  const D = JSON.parse(await env.BRIEFING.get('daten') || '{}'), S = D.settings || {}, P = S.push || {};
  if (!P.on && !manual) return { skipped: 'aus' };
  const subs = JSON.parse(await env.BRIEFING.get('subs') || '[]'); if (!subs.length) return { skipped: 'kein Gerät' };
  const now = local(), st = JSON.parse(await env.BRIEFING.get('pushstate') || '{}');
  if (st.day !== now.ymd) { st.day = now.ymd; st.sent = {}; }
  const plan = JSON.parse(await env.BRIEFING.get('plan') || '{}').days?.[now.ymd] || {};
  const hol = await holidays(env, now.ymd.slice(0, 4));
  const workday = (S.days || [1, 2, 3, 4, 5]).includes(now.wd) && !hol.includes(now.ymd) && !onVacation(S, now.ymd) && !plan.free;
  const atHome = (S.hoDays || []).includes(now.ymd) || plan.home;
  const out = [], quiet = now.min < 5 * 60 || now.min > 22 * 60;
  const send = async (key, msg) => { if (st.sent[key]) return; st.sent[key] = Date.now(); out.push(key); await notifyAll(env, msg); };

  // Wetterwarnungen des DWD (über Bright Sky)
  if (P.warn !== false && !quiet && S.home?.lat != null) {
    try {
      const j = await (await fetch(`https://api.brightsky.dev/alerts?lat=${S.home.lat}&lon=${S.home.lon}`)).json();
      for (const a of j.alerts || []) {
        if (!['moderate', 'severe', 'extreme'].includes(a.severity) || new Date(a.expires) < new Date()) continue;
        const ev = String(a.event_de || a.headline_de || 'Wetterwarnung').toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, x, y) => x + y.toUpperCase());
        await send('warn-' + (a.alert_id || a.id), { title: `Wetterwarnung: ${ev}`, body: (a.description_de || '').slice(0, 180), tag: 'warn' });
      }
    } catch {}
  }

  // Arbeitsweg nur an Arbeitstagen außerhalb des Homeoffice, mit TomTom-Key und Orten
  if (workday && !atHome && S.tt && S.home?.lat != null && S.work?.lat != null) {
    const target = toMin(plan.arrive || S.arrive || '08:00'), lead = +P.lead || 15, sw = toMin(S.switchAt || '11:30');
    const route = async (a, b) => {
      const r = await fetch(`https://api.tomtom.com/routing/1/calculateRoute/${a.lat},${a.lon}:${b.lat},${b.lon}/json?key=${encodeURIComponent(S.tt)}&traffic=true&travelMode=car&routeType=fastest`);
      const s = (await r.json()).routes?.[0]?.summary; if (!s) throw new Error('keine Route');
      return { min: Math.round(s.travelTimeInSeconds / 60), delay: Math.round((s.trafficDelayInSeconds || 0) / 60) };
    };
    // Hinweg: ab 2,5 Stunden vor dem Ziel bis zur Abfahrt
    if (now.min >= target - 150 && now.min < target - 5) {
      const r = await route(S.home, S.work), leave = target - r.min;
      st.leave = { day: now.ymd, leave, min: r.min, delay: r.delay };
      if (P.jam !== false && r.delay >= 10 && now.min < leave) {
        const lvl = Math.floor(r.delay / 10);
        await send('jam-am-' + lvl, { title: `Stau: +${r.delay} Min.`, body: `Fahrzeit ${r.min} Min. – spätestens um ${hhmm(leave)} losfahren.`, tag: 'commute' });
      }
      if (P.leave !== false && now.min >= leave - lead && now.min <= leave + 5)
        await send('leave', { title: `Um ${hhmm(leave)} losfahren`, body: `${r.min} Min. zur Arbeit${r.delay >= 3 ? `, davon ${r.delay} Min. Stau` : ', freie Fahrt'}.`, tag: 'commute' });
    }
    // Heimweg: ab der eingestellten Umschaltzeit 3 Stunden lang nur bei Stau
    if (P.jam !== false && now.min >= sw && now.min < sw + 180 && now.min % 15 === 0) {
      const r = await route(S.work, S.home);
      if (r.delay >= 10) await send('jam-pm-' + Math.floor(r.delay / 10), { title: `Heimweg: +${r.delay} Min. Stau`, body: `Fahrzeit gerade ${r.min} Min.`, tag: 'commute' });
    }
  }
  await env.BRIEFING.put('pushstate', JSON.stringify(st), { expirationTtl: 60 * 60 * 48 });
  return { ok: true, sent: out, workday, atHome };
}

/* ================= Web-Push (RFC 8291 Verschlüsselung, RFC 8292 VAPID) ================= */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const enc = s => new TextEncoder().encode(s);
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

async function vapidKeys(env) {
  const s = await env.BRIEFING.get('vapid'); if (s) return JSON.parse(s);
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const v = { jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)) };
  await env.BRIEFING.put('vapid', JSON.stringify(v));
  return v;
}
async function vapidHeader(env, endpoint) {
  const v = await vapidKeys(env), key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUB || 'mailto:tagesbriefing@example.com' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.pub}`;
}
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}
async function encryptPayload(text, p256dh, auth) {
  const uaPub = unb64u(p256dh), authSecret = unb64u(auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, cat(enc('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);   // Datensatzgröße 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
async function notifyAll(env, msg) {
  let subs = JSON.parse(await env.BRIEFING.get('subs') || '[]'); const res = []; let gone = false;
  for (const s of subs) {
    try {
      const body = await encryptPayload(JSON.stringify(msg), s.keys.p256dh, s.keys.auth);
      const r = await fetch(s.endpoint, { method: 'POST', body, headers: {
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high',
        Authorization: await vapidHeader(env, s.endpoint) } });
      if (r.status === 404 || r.status === 410) { s.gone = true; gone = true; }
      res.push({ name: s.name, status: r.status });
    } catch (e) { res.push({ name: s.name, error: e.message }); }
  }
  if (gone) await env.BRIEFING.put('subs', JSON.stringify(subs.filter(s => !s.gone)));
  return { sent: res };
}
