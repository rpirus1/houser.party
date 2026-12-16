/**
 * Who sent an analytics event and where the visit came from (MET-01, D71). Pure: the Worker hands
 * in facts it already has (the user agent, Cloudflare's network number, the referrer host the page
 * read) and gets back coarse labels. Only the labels are stored; the user agent, the network number
 * and the referrer host are dropped.
 *
 * Bot labelling is best effort and only changes what the dashboard shows: nothing is blocked.
 *   ua          the browser says it is a crawler, a bot, a headless browser or an HTTP library
 *   webdriver   the page saw `navigator.webdriver` (Playwright, Puppeteer, Selenium by default)
 *   datacenter  the request came from a cloud provider's network (most scrapers; also some VPNs)
 */

export const BOT_REASONS = ['ua', 'webdriver', 'datacenter'] as const;
export type BotReason = (typeof BOT_REASONS)[number];

/**
 * Bots that say so. Broad on purpose: a real browser's user agent contains none of these words.
 * (`Mobile Safari` and friends never say bot, spider, crawl, headless or the library names; the
 * Cubot phone brand is the one real device name that ends in "bot".)
 */
const BOT_UA =
  /(?<!cu)bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|chrome-lighthouse|preview|python|curl\/|wget|httpclient|okhttp|axios|node-fetch|undici|go-http|java\/|libwww|phantomjs|puppeteer|playwright|selenium|scrapy|facebookexternalhit|embedly|ahrefs|semrush|mj12|yandex|petalsearch|bytespider|gptbot|claudebot|perplexity|ccbot|dataforseo|uptime|monitor|pingdom|statuscake/i;

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? '').trim();
  // No user agent at all is not a browser.
  return ua === '' || BOT_UA.test(ua);
}

/**
 * Cloud and hosting networks (autonomous system numbers). People rarely browse from these; scrapers
 * and headless browsers mostly do. Consumer VPN and privacy relays (Cloudflare WARP 13335, Apple
 * Private Relay on Akamai 36183 / Fastly 54113) are left out on purpose. Some VPNs rent servers in
 * these networks, so a few real visitors are labelled `datacenter`. Hosts that mostly serve VPN
 * companies (M247, Datacamp) are left out for the same reason.
 */
const CLOUD_NETWORKS: Record<string, readonly number[]> = {
  'Amazon AWS': [16509, 14618, 8987],
  'Google Cloud': [15169, 396982, 19527],
  'Microsoft Azure': [8075, 8068],
  DigitalOcean: [14061],
  Hetzner: [24940, 213230],
  OVH: [16276],
  'Akamai Connected Cloud (Linode)': [63949],
  Vultr: [20473],
  'Oracle Cloud': [31898],
  'Alibaba Cloud': [45102, 37963],
  'Tencent Cloud': [132203],
  Contabo: [51167, 40021],
  Scaleway: [12876],
  Leaseweb: [60781, 28753],
  UCloud: [135377],
  ServerMania: [55286],
};

export const DATACENTER_ASNS: ReadonlySet<number> = new Set(Object.values(CLOUD_NETWORKS).flat());

export function isDatacenterAsn(asn: number | null | undefined): boolean {
  return typeof asn === 'number' && DATACENTER_ASNS.has(asn);
}

// ------------------------------------------------------------------------------------ source

export const SOURCE_CLASSES = ['site', 'direct', 'search', 'social', 'ai', 'referral'] as const;
export type SourceClass = (typeof SOURCE_CLASSES)[number];

export interface Source {
  class: SourceClass;
  /** A known site's short name (`google`, `instagram`…), else ''. Never a raw host. */
  site: string;
}

/** Known referrers: short name, class, and the domains (a subdomain matches too). */
const KNOWN: readonly { site: string; class: SourceClass; domains: readonly string[] }[] = [
  { site: 'chatgpt', class: 'ai', domains: ['chatgpt.com', 'chat.openai.com'] },
  { site: 'perplexity', class: 'ai', domains: ['perplexity.ai'] },
  { site: 'claude', class: 'ai', domains: ['claude.ai'] },
  { site: 'gemini', class: 'ai', domains: ['gemini.google.com'] },
  { site: 'copilot', class: 'ai', domains: ['copilot.microsoft.com'] },
  {
    site: 'google',
    class: 'search',
    domains: ['google.com', 'com.google.android.googlequicksearchbox'],
  },
  { site: 'bing', class: 'search', domains: ['bing.com'] },
  { site: 'duckduckgo', class: 'search', domains: ['duckduckgo.com'] },
  { site: 'yahoo', class: 'search', domains: ['yahoo.com'] },
  { site: 'yandex', class: 'search', domains: ['yandex.ru', 'yandex.com'] },
  { site: 'ecosia', class: 'search', domains: ['ecosia.org'] },
  { site: 'brave', class: 'search', domains: ['search.brave.com'] },
  { site: 'startpage', class: 'search', domains: ['startpage.com'] },
  { site: 'qwant', class: 'search', domains: ['qwant.com'] },
  { site: 'baidu', class: 'search', domains: ['baidu.com'] },
  { site: 'instagram', class: 'social', domains: ['instagram.com', 'com.instagram.android'] },
  { site: 'facebook', class: 'social', domains: ['facebook.com', 'fb.com', 'com.facebook.katana'] },
  { site: 'threads', class: 'social', domains: ['threads.net', 'threads.com'] },
  { site: 'x', class: 'social', domains: ['x.com', 'twitter.com', 't.co'] },
  { site: 'tiktok', class: 'social', domains: ['tiktok.com'] },
  { site: 'reddit', class: 'social', domains: ['reddit.com'] },
  { site: 'youtube', class: 'social', domains: ['youtube.com', 'youtu.be'] },
  { site: 'linkedin', class: 'social', domains: ['linkedin.com', 'lnkd.in'] },
  { site: 'pinterest', class: 'social', domains: ['pinterest.com'] },
  { site: 'telegram', class: 'social', domains: ['t.me', 'telegram.org'] },
  { site: 'whatsapp', class: 'social', domains: ['whatsapp.com', 'wa.me'] },
  { site: 'discord', class: 'social', domains: ['discord.com', 'discord.gg'] },
  { site: 'bluesky', class: 'social', domains: ['bsky.app'] },
  { site: 'vk', class: 'social', domains: ['vk.com'] },
  { site: 'snapchat', class: 'social', domains: ['snapchat.com'] },
  { site: 'soundcloud', class: 'social', domains: ['soundcloud.com'] },
];

const matches = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`);

/** Google's country domains (`google.nl`, `google.co.uk`) are Google too. */
const GOOGLE_CC = /(^|\.)google\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/;

const HOST = /^[a-z0-9.-]{1,253}$/;

/** Strip `www.` so `www.houser.party` and `houser.party` compare equal. */
const bare = (host: string): string => host.replace(/^www\./, '');

/**
 * Where a page view came from, from the referrer's host (the page sends only the host, never the
 * URL) and the host the site is served on. An empty referrer is `direct` (typed, bookmarked, the
 * installed app, or a site that sends no referrer); our own host is `site` (a click inside Houser).
 */
export function classifySource(referrerHost: string | null | undefined, ownHost: string): Source {
  const ref = (referrerHost ?? '').trim().toLowerCase();
  if (ref === '' || !HOST.test(ref)) return { class: 'direct', site: '' };
  if (bare(ref) === bare(ownHost.toLowerCase())) return { class: 'site', site: '' };
  for (const k of KNOWN) {
    if (k.domains.some((d) => matches(ref, d))) return { class: k.class, site: k.site };
  }
  if (GOOGLE_CC.test(ref)) return { class: 'search', site: 'google' };
  return { class: 'referral', site: '' };
}

/**
 * `utm_source` of the landing URL, as a campaign tag: lower case, URL-safe, short. A tag that is
 * not is kept as `other` rather than stored as typed.
 */
export function normaliseCampaign(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const tag = raw.trim().toLowerCase();
  if (tag === '') return '';
  return /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(tag) ? tag : 'other';
}
