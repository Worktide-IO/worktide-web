import { API_BASE } from '@/lib/api';

/**
 * White-label branding, fetched at runtime from the backend's public
 * GET /v1/branding endpoint. The backend is the single source of truth
 * (driven by BRAND_* env), so an operator rebrands the whole stack —
 * emails + this SPA + the customer portal — without any frontend rebuild.
 *
 * Colors are applied by overriding the shadcn `--primary` family of CSS
 * variables on :root; the logo, name and legal links are read via
 * useBranding() where components need them.
 */
export type Branding = {
  name: string;
  legalName: string;
  logoUrl: string;
  logoUrlDark: string;
  faviconUrl: string;
  primaryColor: string;
  accentColor: string;
  imprintUrl: string;
  privacyUrl: string;
  supportEmail: string;
  /** When true, a thin red demo banner is shown across the top of every page. */
  demoMode: boolean;
  /** Optional custom banner label; empty → the SPA's default text. */
  demoBannerText: string;
};

/** Stock Worktide look — used before the fetch resolves and as a fallback. */
export const DEFAULT_BRANDING: Branding = {
  name: 'Worktide',
  legalName: 'Worktide',
  logoUrl: '',
  logoUrlDark: '',
  faviconUrl: '',
  primaryColor: '#0F8C72',
  accentColor: '#E0623A',
  imprintUrl: '',
  privacyUrl: '',
  supportEmail: '',
  demoMode: false,
  demoBannerText: '',
};

/** Bundled logo shipped with the SPA; used when the backend gives no usable URL. */
export const FALLBACK_LOGO = '/brand/logo/worktide-lockup.svg';
export const FALLBACK_LOGO_DARK = '/brand/logo/worktide-lockup-dark.svg';

const CACHE_KEY = 'wt.branding';

/** Read the last-applied branding for a flash-free first paint. */
export function readCachedBranding(): Branding {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      return { ...DEFAULT_BRANDING, ...(JSON.parse(raw) as Partial<Branding>) };
    }
  } catch {
    /* ignore malformed cache */
  }
  return DEFAULT_BRANDING;
}

/**
 * Apply branding to the document: override the primary-color CSS variables and
 * the theme-color meta. Idempotent — safe to call with the cached value on boot
 * and again after the network fetch. (The tab title is set per-route by
 * <DocumentTitleHandler> — see lib/documentTitle.ts — which uses the brand name
 * as a suffix, so applyBranding no longer touches document.title.)
 */
export function applyBranding(b: Branding): void {
  const root = document.documentElement;
  // shadcn primary family — buttons, links, focus ring, active sidebar item.
  for (const varName of ['--primary', '--ring', '--sidebar-primary', '--sidebar-ring']) {
    root.style.setProperty(varName, b.primaryColor);
  }
  // Expose the accent for any brand-specific styling that wants it.
  root.style.setProperty('--brand-accent', b.accentColor);

  const themeColor = document.querySelector('meta[name="theme-color"]');
  themeColor?.setAttribute('content', b.primaryColor);

  applyFavicon(b.faviconUrl);
}

/**
 * Swap the browser-tab favicon at runtime. Empty URL keeps the bundled icon
 * (so the very first paint, before branding is known, still has one). Rewrites
 * the primary <link rel="icon"> in place so an operator can rebrand the tab icon
 * via BRAND_FAVICON_URL without rebuilding the SPA.
 */
function applyFavicon(url: string): void {
  if (!url) return;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = url.endsWith('.svg') ? 'image/svg+xml' : '';
  link.href = url;
}

/** Fetch branding from the public endpoint, applying defaults for missing keys. */
export async function fetchBranding(): Promise<Branding> {
  const res = await fetch(`${API_BASE}/branding`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`branding fetch failed: ${res.status}`);
  const data = (await res.json()) as Partial<Branding>;
  const branding = { ...DEFAULT_BRANDING, ...data };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(branding));
  } catch {
    /* ignore quota / private-mode errors */
  }
  return branding;
}

/** Logo URL for the current theme, with a bundled fallback. */
export function logoFor(b: Branding, dark = false): string {
  if (dark) return b.logoUrlDark || b.logoUrl || FALLBACK_LOGO_DARK;
  return b.logoUrl || FALLBACK_LOGO;
}
