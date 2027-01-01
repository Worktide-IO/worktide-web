import { createContext, useContext } from 'react';

import { readCachedBranding, type Branding } from '@/lib/branding';

// Kept apart from BrandingProvider.tsx so that file exports only components
// (React Fast Refresh can then hot-swap it instead of reloading the page).
export const BrandingContext = createContext<Branding>(readCachedBranding());

/** Access the current branding (logo, name, colors, legal links). */
export function useBranding(): Branding {
  return useContext(BrandingContext);
}
