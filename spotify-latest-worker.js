/**
 * Vesper: latest-release feed (Cloudflare Worker)
 * ---------------------------------------------------------------
 * Asks the Spotify Web API for Vesper's newest release (album, EP or
 * single) and returns it as small JSON for the site's "Latest Release"
 * section (see latest-release.js). Responses are cached at the edge for
 * 6 hours, so Spotify is asked at most a few times a day.
 *
 * DEPLOY (one time, free):
 *   1. Spotify: at https://developer.spotify.com/dashboard create an app
 *      (any name; redirect URI e.g. https://www.vesper.mu). Copy its Client ID
 *      and Client Secret. Since Feb 2026 the app owner's account needs
 *      Spotify Premium.
 *   2. Cloudflare → Workers & Pages → Create Worker → paste this file → Deploy.
 *   3. Worker → Settings → Variables:
 *        SPOTIFY_CLIENT_ID      (Secret)
 *        SPOTIFY_CLIENT_SECRET  (Secret)
 *        ALLOWED_ORIGIN         (Variable) = https://www.vesper.mu
 *   4. Open the Worker URL in a browser: you should see JSON with the
 *      newest release. Paste that URL into LATEST_RELEASE_ENDPOINT in
 *      latest-release.js.
 *
 * If Spotify ever refuses the request, the Worker returns an error and the
 * site falls back to latest-release.json, so the section never breaks.
 */

const ARTIST_ID = '4KH913U1MSol2EvTL00KeI';
const MARKET = 'GB';
const CACHE_SECONDS = 6 * 3600;

export default {
  async fetch(request, env, ctx) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405, cors);

    const cache = caches.default;
    const key = new Request('https://cache.vesper.internal/latest-release-v1');
    const hit = await cache.match(key);
    if (hit) return withHeaders(hit, cors);

    try {
      const token = await getToken(env);
      const api = path => spotify(path, token);

      // Newest of the artist's albums and singles (singles include EPs on Spotify)
      const list = await api(`/artists/${ARTIST_ID}/albums?include_groups=album,single&market=${MARKET}&limit=10`);
      const items = (list.items || []).filter(a => a && a.id);
      if (!items.length) throw new Error('no_releases');
      const pad = d => (d + '-01-01').slice(0, 10);              // YYYY / YYYY-MM → comparable YYYY-MM-DD
      items.sort((a, b) => pad(b.release_date).localeCompare(pad(a.release_date)));
      const latest = items[0];

      const album = await api(`/albums/${latest.id}?market=${MARKET}`);
      let tracks = (album.tracks && album.tracks.items) || [];
      if (!tracks.length) tracks = (await api(`/albums/${latest.id}/tracks?market=${MARKET}&limit=50`)).items || [];
      const total = album.total_tracks || tracks.length;
      const mins = tracks.reduce((s, t) => s + (t.duration_ms || 0), 0) / 60000;
      let type = album.album_type || latest.album_type || 'album';
      if (type === 'single' && (total >= 4 || mins >= 30)) type = 'ep';   // Spotify files EPs under "single"

      const images = (album.images || latest.images || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0));
      const body = {
        id: album.id,
        type,
        title: album.name,
        artist: (album.artists || []).map(a => a.name).join(', ') || 'Vesper',
        releaseDate: album.release_date,
        url: (album.external_urls && album.external_urls.spotify) || `https://open.spotify.com/album/${album.id}`,
        image: images.length ? images[0].url : '',
        tracks: tracks.map(t => ({
          n: t.track_number,
          title: t.name,
          durationMs: t.duration_ms,
          url: (t.external_urls && t.external_urls.spotify) || `https://open.spotify.com/track/${t.id}`,
        })),
        source: 'Spotify Web API',
        fetched: new Date().toISOString(),
      };

      const res = json(body, 200, { 'Cache-Control': `public, max-age=300, s-maxage=${CACHE_SECONDS}` });
      ctx.waitUntil(cache.put(key, res.clone()));
      return withHeaders(res, cors);
    } catch (e) {
      return json({ ok: false, error: String((e && e.message) || e) }, 502, cors);
    }
  },
};

async function getToken(env) {
  if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) throw new Error('missing_credentials');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error('token_' + res.status);
  return (await res.json()).access_token;
}

async function spotify(path, token) {
  const res = await fetch('https://api.spotify.com/v1' + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('spotify_' + res.status);
  return res.json();
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function withHeaders(res, extra) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
  return r;
}
