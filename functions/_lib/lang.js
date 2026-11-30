// Language by country for the pages that exist in both languages: visitors from Italy (and San Marino, Vatican)
// get the Italian page, everyone else the English one. Only when they arrive from outside the site (no referrer,
// or a referrer that is not myntas.com): a click on the IT/EN switcher is always respected. Search engines and
// link previews are never redirected, so both languages stay indexed (the pages carry hreflang alternates).
// The country comes from Cloudflare (request.cf.country); without it the page is served as asked.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|linkedin|whatsapp|telegram|twitter|discord|slack|embedly|skype|pinterest|lighthouse|pagespeed|headless|curl|wget|python|node-fetch/i;
const ITALY = new Set(['IT', 'SM', 'VA']);

export function target(request, it, en, here) {
  const url = new URL(request.url);
  const country = request.cf && request.cf.country;
  if (!country || BOT.test(request.headers.get('user-agent') || '')) return null;
  const ref = request.headers.get('referer');
  if (ref) { try { const h = new URL(ref).hostname; if (h === url.hostname || h.endsWith('myntas.com') || h.endsWith('myntas.pages.dev')) return null; } catch (e) { /* bad referrer: treat as outside */ } }
  const want = ITALY.has(country) ? 'it' : 'en';
  return want === here ? null : (want === 'it' ? it : en) + url.search;
}

export const route = (it, en, here) => async ({ request, next }) => {
  const to = target(request, it, en, here);
  if (!to) return next();
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'private, no-store', Vary: 'Referer, User-Agent' } });
};
