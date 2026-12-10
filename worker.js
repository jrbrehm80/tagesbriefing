// Cloudflare Worker für das Tagesbriefing
// 1) Proxy für News, Kalender und Fahrpläne  →  https://NAME.workers.dev/?url=...
// 2) Abgleich der Einstellungen zwischen Geräten  →  https://NAME.workers.dev/sync
//    Benötigt: KV-Namespace mit der Bindung BRIEFING und die geheime Variable SYNC_KEY

// Weitere Seiten (z. B. Gemeinde oder Feuerwehr) ohne Codeänderung: Variable ERLAUBT_EXTRA = "www.beispiel.de, feuerwehr-beispiel.de"
const ERLAUBT = [
  'www.tagesschau.de', 'www.bing.com', 'efa.vgn.de', 'dbf.finalrewind.org',
  'calendar.google.com', 'outlook.live.com', 'outlook.office365.com'
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key'
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    // ---- Abgleich der Einstellungen ----
    if (url.pathname === '/sync') {
      if (!env.BRIEFING || !env.SYNC_KEY)
        return new Response('Abgleich nicht eingerichtet (KV-Bindung BRIEFING oder SYNC_KEY fehlt)', { status: 501, headers: CORS });
      if (req.headers.get('X-Sync-Key') !== env.SYNC_KEY)
        return new Response('Falscher Abgleich-Schlüssel', { status: 401, headers: CORS });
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
  }
};
