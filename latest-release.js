/* ═══════════════════════════════════════════════════════════════════
   LATEST RELEASE: fills the #album section (art, title, date, tracks,
   player, links) from Spotify data.

   Where the data comes from, in order:
     1. LATEST_RELEASE_ENDPOINT, the Cloudflare Worker in
        spotify-latest-worker.js, which asks the Spotify Web API for the
        newest release and so updates by itself. Leave it '' until that
        Worker is deployed.
     2. latest-release.json next to this page (a static snapshot), used
        if the Worker isn't set up or can't be reached.
   The HTML is pre-filled with the same snapshot, so the section still
   reads correctly with JavaScript off.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const LATEST_RELEASE_ENDPOINT = '';            // e.g. 'https://vesper-latest.<you>.workers.dev'
  const FALLBACK = 'latest-release.json';

  const $ = id => document.getElementById(id);
  if (!$('latest-release')) return;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mmss = ms => { const s = Math.round((ms || 0) / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const okSpotify = u => typeof u === 'string' && /^https:\/\/open\.spotify\.com\//.test(u);
  const okImage = u => typeof u === 'string' && (/^https:\/\/(i\.scdn\.co|image-cdn-[a-z]+\.spotifycdn\.com)\//.test(u) || /^uploads\/[\w.-]+$/.test(u));

  function fmtDate(d) {
    // Spotify dates come as YYYY, YYYY-MM or YYYY-MM-DD
    const p = String(d || '').split('-').map(Number);
    if (!p[0]) return '';
    if (p.length === 1) return String(p[0]);
    const dt = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
    const o = { month: 'long', year: 'numeric', timeZone: 'UTC' };
    if (p.length >= 3) o.day = 'numeric';
    return dt.toLocaleDateString('en-GB', o);
  }
  const TYPE = { single: 'Single', ep: 'EP', album: 'Album', compilation: 'Compilation' };

  function valid(r) {
    return r && typeof r.title === 'string' && r.title && /^[A-Za-z0-9]{22}$/.test(r.id || '') &&
      okSpotify(r.url) && okImage(r.image) && Array.isArray(r.tracks) && r.tracks.length > 0;
  }

  function render(r) {
    const type = TYPE[String(r.type || '').toLowerCase()] || 'Release';
    const n = r.tracks.length;
    const mins = Math.max(1, Math.round(r.tracks.reduce((a, t) => a + (t.durationMs || 0), 0) / 60000));
    $('lr-eyebrow').textContent = 'Latest Release · ' + type;
    $('lr-title').textContent = r.title;
    $('lr-meta').innerHTML = esc(r.artist || 'Vesper') + '<br>Released ' + esc(fmtDate(r.releaseDate)) + '<br>' +
      n + (n === 1 ? ' song' : ' songs') + ' · ' + mins + ' min';
    const art = $('lr-art');
    if (art.getAttribute('src') !== r.image) art.src = r.image;
    art.alt = r.title + ' cover art';
    ['lr-art-link', 'lr-listen'].forEach(id => { $(id).href = r.url; });
    $('lr-art-link').setAttribute('aria-label', r.title + ' on Spotify');
    $('lr-tracks').innerHTML = r.tracks.map((t, i) => {
      const href = okSpotify(t.url) ? t.url : r.url;
      return '<li><a href="' + esc(href) + '" target="_blank" rel="noopener"><span class="tl-num">' + String(t.n || i + 1).padStart(2, '0') +
        '</span><span class="tl-name">' + esc(t.title) + '</span><span class="tl-dur">' + mmss(t.durationMs) + '</span></a></li>';
    }).join('');
    const em = $('lr-embed');
    const src = 'https://open.spotify.com/embed/album/' + r.id + '?utm_source=generator&theme=0';
    if (em.getAttribute('src') !== src) em.src = src;
    em.title = r.title + ' on Spotify';
  }

  function get(url, ms) {
    const c = 'AbortController' in window ? new AbortController() : null;
    const tm = c && setTimeout(() => c.abort(), ms);
    return fetch(url, { signal: c && c.signal, cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .finally(() => tm && clearTimeout(tm));
  }

  (LATEST_RELEASE_ENDPOINT ? get(LATEST_RELEASE_ENDPOINT, 5000).then(r => { if (!valid(r)) throw new Error('bad data'); return r; }) : Promise.reject())
    .catch(() => get(FALLBACK, 5000))
    .then(r => { if (valid(r)) render(r); })
    .catch(() => { /* keep the pre-filled HTML */ });
})();
