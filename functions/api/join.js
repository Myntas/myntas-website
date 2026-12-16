// POST /api/join (Cloudflare Pages Function): the /join waitlist. Checks Turnstile and the honeypot, computes the
// lead score and saves the signup to whichever of these is set up (Pages project → Variables and secrets):
//  - Notion: a row in "Richieste sito Myntas" (Tipo "Waitlist"), with NOTION_TOKEN (secret; same as /api/lead).
//  - Brevo: a new email gets the double opt-in email (the contact joins the list once confirmed); an email already
//    in Brevo is updated in place. BREVO_API_KEY (secret), BREVO_LIST_ID, BREVO_DOI_TEMPLATE_ID,
//    JOIN_CONFIRM_URL (optional, default https://www.myntas.com/join/confirmed/).
// TURNSTILE_SECRET (secret) turns on the anti-spam check. The signup counts as saved when at least one of the two works.
// Answers { ok: true, email, founding, number } (email: true when Brevo sends the confirmation email; founding: one of
// the first 1,000, who get the collector card; number: their place) or { ok: false, error: 'invalid' | 'captcha' | 'server' }.

import { pick } from '../../public/assets/js/join-pick.js';
import { COPY, CONFIG } from '../../public/join/copy.js';

const ROLES = ['token_investor', 'property_owner'];
const LIKELIHOOD = { very_likely: 3, maybe: 1, just_curious: 0 };
const TICKET = { '25k_plus': 3, '5k_25k': 2, '1k_5k': 1, under_1k: 0 };
const PRIORITY = ['income', 'growth', 'diversification'];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SRC_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// LEAD_SCORE 0-8 and HOT_LEAD (score 5 or more), from the brief: likelihood 3/1/0, ticket 3/2/1/0, LinkedIn +1, met in person (src not web) +1
export function score({ likelihood, ticket, linkedin, src }) {
  const s = (LIKELIHOOD[likelihood] ?? 0) + (TICKET[ticket] ?? 0) + (linkedin ? 1 : 0) + (src !== 'web' ? 1 : 0);
  return { LEAD_SCORE: s, HOT_LEAD: s >= 5 };
}

export function clean(d) {
  // one or more roles (an array; a single string is still accepted), kept in the order of ROLES
  const given = Array.isArray(d.role) ? d.role : [d.role];
  const roles = ROLES.filter(r => given.includes(r));
  const investor = roles.includes('token_investor');
  let linkedin = investor ? str(d.linkedin, 200) : '';
  if (linkedin && !/^https?:\/\//i.test(linkedin)) linkedin = 'https://' + linkedin; // loose: keep what was typed
  const src = SRC_RE.test(str(d.src, 40).toLowerCase()) ? str(d.src, 40).toLowerCase() : 'web';
  return {
    firstName: str(d.firstName, 80), lastName: str(d.lastName, 80), email: str(d.email, 160).toLowerCase(),
    country: /^[A-Z]{2}$|^OTHER$/.test(str(d.country, 5)) ? str(d.country, 5) : '',
    roles, role: roles.join(','),
    likelihood: investor && d.likelihood in LIKELIHOOD ? d.likelihood : '',
    ticket: investor && d.ticket in TICKET ? d.ticket : '',
    priority: investor && PRIORITY.includes(d.priority) ? d.priority : '',
    linkedin, src,
    newsletter: d.consentNewsletter === true,
    consent: d.consentUpdates === true,
    lang: d.lang === 'it' ? 'it' : 'en'
  };
}

async function brevo(env, path, method, body) {
  return fetch(`https://api.brevo.com/v3${path}`, {
    method, headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
}

const NOTION_DB = '1aa6cfcc660c411e9b90ecb66a8d9b88';
const INTEREST = { token_investor: 'Investire in token', property_owner: 'Tokenizzare un immobile' };
const txt = v => ({ rich_text: v ? [{ text: { content: v } }] : [] });

// the collector card the visitor got: the same pick as the page (from the email), written out for the team
export function cardText(email) {
  const { lm, tier, piece, of } = pick(email, CONFIG.landmarks, CONFIG.rarities);
  return `${lm.name}, ${lm.city} · #${piece}/${of} · ${COPY.en.cardRarity[tier]} (${COPY.en.cardType[lm.cls]})`;
}

// founding members: only the first 1,000 waitlist signups get the collector card. Notion is the count
// (rows with Tipo "Waitlist"); an email already on the list keeps its place and is not added twice.
export const FOUNDING_CAP = 1000;
const notionApi = (env, path, body) => fetch(`https://api.notion.com/v1${path}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${env.NOTION_TOKEN}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});
const WAITLIST = { property: 'Tipo', select: { equals: 'Waitlist' } };

async function waitlistCount(env) {
  let n = 0, cursor;
  do { // pages of 100; stops once the cap is reached, so at most 10 calls
    const r = await notionApi(env, `/databases/${env.NOTION_DB || NOTION_DB}/query`, { filter: WAITLIST, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    if (!r.ok) throw new Error(`notion count ${r.status}`);
    const j = await r.json(); n += j.results.length; cursor = j.has_more ? j.next_cursor : null;
  } while (cursor && n < FOUNDING_CAP);
  return n;
}

// returns { ok, founding, number }
async function toNotion(env, c, sc) {
  const db = env.NOTION_DB || NOTION_DB;
  const same = await notionApi(env, `/databases/${db}/query`, { filter: { and: [WAITLIST, { property: 'Email', email: { equals: c.email } }] }, page_size: 1 })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);
  const prev = same && same.results && same.results[0];
  if (prev) { // signed up before: same place, same card
    const p = prev.properties || {};
    return { ok: true, founding: p.Founding ? p.Founding.checkbox : true, number: p['Founding #'] ? p['Founding #'].number : null };
  }
  let count = 0;
  try { count = await waitlistCount(env); } catch (e) { console.error(e); } // if counting fails, the visitor is not penalised
  const founding = count < FOUNDING_CAP, number = founding ? count + 1 : null;
  const props = {
    Nome: { title: [{ text: { content: `${c.firstName} ${c.lastName}`.trim() || c.email } }] },
    Tipo: { select: { name: 'Waitlist' } },
    Email: { email: c.email },
    Interesse: { multi_select: c.roles.map(r => ({ name: INTEREST[r] })) },
    Card: txt(founding ? cardText(c.email) : ''),
    Founding: { checkbox: founding },
    Paese: txt(c.country), Fonte: txt(c.src), Pagina: txt('/join/'),
    Probabilità: txt(c.likelihood), Ticket: txt(c.ticket), Priorità: txt(c.priority),
    Punteggio: { number: sc.LEAD_SCORE }, 'Hot lead': { checkbox: sc.HOT_LEAD }, 'Newsletter sì': { checkbox: c.newsletter },
    Lingua: { select: { name: c.lang } }, Stato: { status: { name: 'Nuova' } }
  };
  if (number) props['Founding #'] = { number };
  if (c.linkedin) props.LinkedIn = { url: c.linkedin };
  const res = await notionApi(env, '/pages', { parent: { database_id: db }, properties: props });
  if (!res.ok) console.error('notion', res.status, await res.text());
  return { ok: res.ok, founding, number };
}

async function toBrevo(env, c, sc, founding) {
  const listId = Number(env.BREVO_LIST_ID);
  const attributes = {
    FIRSTNAME: c.firstName, LASTNAME: c.lastName, COUNTRY: c.country, ROLE: c.role,
    LIKELIHOOD: c.likelihood, TICKET: c.ticket, PRIORITY: c.priority, LINKEDIN: c.linkedin, SRC: c.src,
    NEWSLETTER_OPTIN: c.newsletter, SIGNUP_AT: new Date().toISOString().slice(0, 10), LANG: c.lang, CARD: founding ? cardText(c.email) : '', FOUNDING: founding, ...sc
  };
  // an email already in Brevo has confirmed before (double opt-in contacts exist only once confirmed): update it
  const found = await brevo(env, `/contacts/${encodeURIComponent(c.email)}`, 'GET');
  let res;
  if (found.ok) res = await brevo(env, `/contacts/${encodeURIComponent(c.email)}`, 'PUT', { attributes, listIds: [listId] });
  else if (found.status === 404) res = await brevo(env, '/contacts/doubleOptinConfirmation', 'POST', {
    email: c.email, attributes, includeListIds: [listId], templateId: Number(env.BREVO_DOI_TEMPLATE_ID),
    redirectionUrl: env.JOIN_CONFIRM_URL || 'https://www.myntas.com/join/confirmed/'
  });
  else res = found;
  if (!res.ok) console.error('brevo', res.status, await res.text());
  return res.ok;
}

export async function onRequestPost({ request, env }) {
  const notion = !!env.NOTION_TOKEN, brevoOn = !!(env.BREVO_API_KEY && env.BREVO_LIST_ID && env.BREVO_DOI_TEMPLATE_ID);
  if (!notion && !brevoOn) return json({ ok: false, error: 'server' }, 503);
  let d;
  try {
    if (Number(request.headers.get('content-length') || 0) > 20000) return json({ ok: false, error: 'invalid' }, 413);
    d = await request.json();
  } catch (e) { return json({ ok: false, error: 'invalid' }, 400); }
  if (str(d.website)) return json({ ok: true }); // honeypot: bots fill it, people never see it

  if (env.TURNSTILE_SECRET) {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET);
    form.append('response', str(d.captcha, 4096));
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) form.append('remoteip', ip);
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form }).then(r => r.json()).catch(() => ({}));
    if (!check.success) return json({ ok: false, error: 'captcha' }, 403);
  }

  const c = clean(d);
  if (!c.firstName || !c.lastName || !EMAIL_RE.test(c.email) || !c.country || !c.role || !c.consent) return json({ ok: false, error: 'invalid' }, 400);
  const sc = score(c);
  // Notion first: it decides whether this signup is one of the first 1,000 founding members
  const n = notion ? await toNotion(env, c, sc).catch(e => (console.error(e), { ok: false, founding: true, number: null })) : { ok: false, founding: true, number: null };
  const sent = brevoOn ? await toBrevo(env, c, sc, n.founding).catch(e => (console.error(e), false)) : false;
  return n.ok || sent ? json({ ok: true, email: !!sent, founding: n.founding, number: n.number }) : json({ ok: false, error: 'server' }, 502);
}

export const onRequest = () => json({ ok: false, error: 'invalid' }, 405);
