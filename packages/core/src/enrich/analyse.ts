// Reads one HTML page and pulls out what a salesperson wants to know: emails, WhatsApp, social links,
// booking and chat widgets, the technology behind the site, and basic problems. Pure function, no network.
import * as cheerio from 'cheerio';

export interface FoundEmail {
  address: string;
  source: string; // page it was found on
  confidence: 'high' | 'medium';
}

export interface PageFacts {
  emails: FoundEmail[];
  whatsappNumber: string | null;
  hasWhatsappButton: boolean;
  socialLinks: Record<string, string>;
  widgets: string[];
  techStack: string[];
  hasMetaPixel: boolean;
  hasViewport: boolean;
  contactLinks: string[];
}

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;
// "name [at] domain [dot] com", "name (at) domain.com"
const OBFUSCATED = /([a-z0-9._%+-]{1,64})\s*[\[(]\s*at\s*[\])]\s*([a-z0-9-]+(?:\s*(?:\.|[\[(]\s*dot\s*[\])])\s*[a-z0-9-]+)+)/gi;
const JUNK_EMAIL = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(sentry|example|domain|email|yourdomain|sentry-next)\.|wixpress\.com|@[0-9.]+$|^(your|name|email|user)@/i;

const SOCIAL: Array<[string, RegExp]> = [
  ['facebook', /^https?:\/\/(?:[a-z-]+\.)?facebook\.com\/(?!sharer|share|tr\b|plugins|dialog)[^?#\s]+/i],
  ['instagram', /^https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|explore)[^?#\s/]+/i],
  ['linkedin', /^https?:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:company|in|school)\/[^?#\s]+/i],
  ['x', /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/(?!intent|share|home)[^?#\s/]+/i],
  ['youtube', /^https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/|user\/)[^?#\s]+/i],
  ['tiktok', /^https?:\/\/(?:www\.)?tiktok\.com\/@[^?#\s/]+/i],
];

/** Simple fingerprints in the style of Wappalyzer: a name, and a pattern to look for in the page source. */
const TECH: Array<[string, RegExp]> = [
  ['WordPress', /wp-content\/|wp-includes\/|<meta[^>]+generator[^>]+WordPress/i],
  ['WooCommerce', /woocommerce/i],
  ['Elementor', /elementor/i],
  ['Shopify', /cdn\.shopify\.com|Shopify\.theme/i],
  ['Wix', /static\.wixstatic\.com|wix\.com\/|X-Wix-/i],
  ['Squarespace', /squarespace\.com|static1\.squarespace/i],
  ['Webflow', /webflow\.(?:com|io)|data-wf-site/i],
  ['GoDaddy Website Builder', /img1\.wsimg\.com|godaddy\.com\/websites/i],
  ['Weebly', /weebly\.com/i],
  ['Joomla', /<meta[^>]+generator[^>]+Joomla|\/media\/jui\//i],
  ['Drupal', /<meta[^>]+generator[^>]+Drupal|\/sites\/default\/files/i],
  ['Next.js', /\/_next\/static\//i],
  ['React', /data-reactroot|react-dom/i],
  ['Google Analytics', /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js|gtag\(['"]config/i],
  ['Google Tag Manager', /googletagmanager\.com\/gtm\.js/i],
  ['Google Ads tag', /googleadservices\.com|AW-\d{6,}/i],
  ['Meta Pixel', /connect\.facebook\.net\/[^"']+\/fbevents\.js|fbq\(['"]init/i],
  ['TikTok Pixel', /analytics\.tiktok\.com/i],
  ['Hotjar', /static\.hotjar\.com/i],
  ['Mailchimp', /chimpstatic\.com|list-manage\.com/i],
  ['HubSpot', /js\.hs-scripts\.com|hsforms\.(?:com|net)/i],
  ['Klaviyo', /klaviyo\.com/i],
  ['Cloudflare', /cdnjs\.cloudflare\.com|cf-ray|cloudflareinsights/i],
  ['jQuery', /jquery(?:\.min)?\.js/i],
];

const WIDGETS: Array<[string, RegExp]> = [
  ['Calendly (booking)', /calendly\.com/i],
  ['Acuity (booking)', /acuityscheduling\.com/i],
  ['Booksy (booking)', /booksy\.com/i],
  ['Fresha (booking)', /fresha\.com/i],
  ['SimplyBook (booking)', /simplybook\.(?:me|it)/i],
  ['Setmore (booking)', /setmore\.com/i],
  ['Square Appointments (booking)', /squareup\.com\/appointments|square\.site/i],
  ['OpenTable (booking)', /opentable\.[a-z.]+/i],
  ['Intercom (chat)', /widget\.intercom\.io|intercomSettings/i],
  ['Tawk.to (chat)', /embed\.tawk\.to/i],
  ['Crisp (chat)', /client\.crisp\.chat/i],
  ['Tidio (chat)', /code\.tidio\.co/i],
  ['Zendesk (chat)', /static\.zdassets\.com|zopim/i],
  ['LiveChat (chat)', /cdn\.livechatinc\.com/i],
  ['Drift (chat)', /js\.driftt\.com/i],
  ['Facebook Messenger (chat)', /connect\.facebook\.net\/[^"']+\/sdk\/xfbml\.customerchat/i],
];

const digits = (s: string) => s.replace(/[^0-9]/g, '');

/** The phone number inside a WhatsApp link, or '' when the link has none. Null when it is not a WhatsApp link. */
export function whatsappFromHref(href: string): string | null {
  const m =
    href.match(/(?:^|\/\/)(?:www\.)?wa\.me\/(?:message\/)?\+?([0-9][0-9\s-]{5,20})?/i) ??
    href.match(/(?:api|web|chat)\.whatsapp\.com\/send\/?\?[^"'\s]*?phone=\+?(?:%2B)?([0-9][0-9\s-]{5,20})?/i) ??
    href.match(/^whatsapp:\/\/send\/?\?[^"'\s]*?phone=\+?(?:%2B)?([0-9][0-9\s-]{5,20})?/i) ??
    href.match(/(?:^|\/\/)(?:www\.)?wa\.link\/()/i);
  if (!m) return null;
  return m[1] ? digits(m[1]) : '';
}

export function analysePage(html: string, pageUrl: string): PageFacts {
  const $ = cheerio.load(html);
  const emails = new Map<string, FoundEmail>();
  const add = (raw: string, confidence: FoundEmail['confidence']) => {
    const address = raw.trim().toLowerCase().replace(/[.,;:]+$/, '');
    if (!address || address.length > 100 || JUNK_EMAIL.test(address)) return;
    const had = emails.get(address);
    if (!had || (had.confidence === 'medium' && confidence === 'high')) emails.set(address, { address, source: pageUrl, confidence });
  };

  let whatsappNumber: string | null = null;
  let hasWhatsappButton = false;
  const socialLinks: Record<string, string> = {};
  const contactLinks: string[] = [];

  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') ?? '').trim();
    if (/^mailto:/i.test(href)) {
      const address = decodeURIComponent(href.slice(7).split('?')[0]);
      for (const part of address.split(/[,;]/)) {
        const found = part.match(EMAIL);
        if (found) add(found[0], 'high');
      }
      return;
    }
    const wa = whatsappFromHref(href);
    if (wa !== null) {
      hasWhatsappButton = true;
      if (wa && !whatsappNumber) whatsappNumber = wa;
      return;
    }
    for (const [name, pattern] of SOCIAL) {
      if (!socialLinks[name] && pattern.test(href)) socialLinks[name] = href.match(pattern)![0];
    }
    if (/contact|kontakt|contacto|contatt|get-in-touch|about/i.test(href) && !/^(?:tel|sms|javascript):/i.test(href)) {
      try {
        const full = new URL(href, pageUrl);
        if (full.origin === new URL(pageUrl).origin && !contactLinks.includes(full.toString())) contactLinks.push(full.toString());
      } catch {
        /* not a usable link */
      }
    }
  });

  // Emails written in the visible text (scripts and styles removed first).
  $('script, style, noscript, svg').remove();
  const text = $('body').text().replace(/\s+/g, ' ');
  for (const m of text.match(EMAIL) ?? []) add(m, 'medium');
  for (const m of text.matchAll(OBFUSCATED)) {
    const domain = m[2].replace(/\s*[\[(]\s*dot\s*[\])]\s*/gi, '.').replace(/\s+/g, '');
    add(`${m[1]}@${domain}`, 'medium');
  }

  const has = (pattern: RegExp) => pattern.test(html);
  const techStack = TECH.filter(([, p]) => has(p)).map(([name]) => name);
  return {
    emails: [...emails.values()],
    whatsappNumber,
    hasWhatsappButton,
    socialLinks,
    widgets: WIDGETS.filter(([, p]) => has(p)).map(([name]) => name),
    techStack,
    hasMetaPixel: techStack.includes('Meta Pixel'),
    hasViewport: /<meta[^>]+name=["']viewport["']/i.test(html),
    contactLinks,
  };
}

const ROLE = /^(info|contact|hello|hi|admin|office|sales|support|enquir(?:y|ies)|inquir(?:y|ies)|mail|team|reception|booking|bookings|help|service|accounts?|billing|marketing|hr|jobs|careers|noreply|no-reply)@/i;
export const isRoleAddress = (email: string) => ROLE.test(email);

/** A rough 0 to 100 score from how long the server took to deliver the home page HTML. Not a full page-load test. */
export function speedScore(ms: number): number {
  return Math.round(Math.max(5, Math.min(100, 100 - Math.max(0, ms - 600) / 50)));
}
