import { describe, expect, it } from 'vitest';
import {
  DATACENTER_ASNS,
  classifySource,
  isBotUserAgent,
  isDatacenterAsn,
  normaliseCampaign,
} from './traffic';

describe('isBotUserAgent', () => {
  it('recognises crawlers, headless browsers, HTTP libraries and monitors', () => {
    for (const ua of [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36',
      'Mozilla/5.0 (Linux; Android 11; moto g power) AppleWebKit/537.36 Chrome-Lighthouse',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'TelegramBot (like TwitterBot)',
      'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
      'GPTBot/1.2',
      'python-requests/2.32',
      'curl/8.7.1',
      'Go-http-client/2.0',
      'UptimeRobot/2.0',
      '',
    ]) {
      expect(isBotUserAgent(ua), ua).toBe(true);
    }
    expect(isBotUserAgent(null)).toBe(true);
  });

  it('leaves real browsers alone, including the Cubot phone brand', () => {
    for (const ua of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0',
      'Mozilla/5.0 (Linux; Android 12; Cubot X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0',
    ]) {
      expect(isBotUserAgent(ua), ua).toBe(false);
    }
  });
});

describe('isDatacenterAsn', () => {
  it('knows the big clouds and leaves consumer relays out', () => {
    expect(isDatacenterAsn(16509)).toBe(true); // AWS
    expect(isDatacenterAsn(24940)).toBe(true); // Hetzner
    expect(isDatacenterAsn(13335)).toBe(false); // Cloudflare WARP users
    expect(isDatacenterAsn(36183)).toBe(false); // Apple Private Relay egress
    expect(isDatacenterAsn(3320)).toBe(false); // a home ISP (Deutsche Telekom)
    expect(isDatacenterAsn(undefined)).toBe(false);
    expect(isDatacenterAsn(null)).toBe(false);
    expect(DATACENTER_ASNS.has(54113)).toBe(false);
  });
});

describe('classifySource', () => {
  const own = 'houser.party';
  it('direct, our own site, and the www form', () => {
    expect(classifySource('', own)).toEqual({ class: 'direct', site: '' });
    expect(classifySource(undefined, own)).toEqual({ class: 'direct', site: '' });
    expect(classifySource('houser.party', own)).toEqual({ class: 'site', site: '' });
    expect(classifySource('www.houser.party', own)).toEqual({ class: 'site', site: '' });
  });

  it('search engines, including Google country domains and the Android app', () => {
    expect(classifySource('www.google.com', own)).toEqual({ class: 'search', site: 'google' });
    expect(classifySource('www.google.co.uk', own)).toEqual({ class: 'search', site: 'google' });
    expect(classifySource('google.nl', own)).toEqual({ class: 'search', site: 'google' });
    expect(classifySource('com.google.android.googlequicksearchbox', own)).toEqual({
      class: 'search',
      site: 'google',
    });
    expect(classifySource('duckduckgo.com', own)).toEqual({ class: 'search', site: 'duckduckgo' });
  });

  it('social networks and AI assistants', () => {
    expect(classifySource('l.instagram.com', own)).toEqual({ class: 'social', site: 'instagram' });
    expect(classifySource('com.instagram.android', own)).toEqual({
      class: 'social',
      site: 'instagram',
    });
    expect(classifySource('t.co', own)).toEqual({ class: 'social', site: 'x' });
    expect(classifySource('out.reddit.com', own)).toEqual({ class: 'social', site: 'reddit' });
    expect(classifySource('chatgpt.com', own)).toEqual({ class: 'ai', site: 'chatgpt' });
    expect(classifySource('gemini.google.com', own)).toEqual({ class: 'ai', site: 'gemini' });
  });

  it('anything else is a referral, and the host itself is never returned', () => {
    expect(classifySource('someones-blog.example', own)).toEqual({ class: 'referral', site: '' });
    expect(classifySource('notgoogle.com', own)).toEqual({ class: 'referral', site: '' });
    expect(classifySource('evil host!', own)).toEqual({ class: 'direct', site: '' });
  });
});

describe('normaliseCampaign', () => {
  it('keeps short URL-safe tags in lower case, else `other`', () => {
    expect(normaliseCampaign('Instagram')).toBe('instagram');
    expect(normaliseCampaign('ig_bio')).toBe('ig_bio');
    expect(normaliseCampaign('  reel-12 ')).toBe('reel-12');
    expect(normaliseCampaign('a b')).toBe('other');
    expect(normaliseCampaign('x'.repeat(41))).toBe('other');
    expect(normaliseCampaign('')).toBe('');
    expect(normaliseCampaign(5)).toBe('');
    expect(normaliseCampaign(undefined)).toBe('');
  });
});
