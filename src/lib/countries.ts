import { intlLocale } from '@/lib/intl';

/** Home markets first, then the EU and the usual trading partners. */
const HOME = ['DE', 'AT', 'CH'];
const OTHERS = [
  'BE', 'BG', 'CY', 'CZ', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LI', 'LT',
  'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'GB', 'US',
];

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames([intlLocale()], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** ISO codes for a country picker, names in the UI language; `extra` keeps an unusual stored value selectable. */
export function countryOptions(extra?: string | null): { code: string; name: string }[] {
  const rest = [...OTHERS];
  if (extra && !HOME.includes(extra) && !rest.includes(extra)) {
    rest.push(extra);
  }
  const named = (codes: string[]) => codes.map((code) => ({ code, name: countryName(code) }));
  return [...named(HOME), ...named(rest).sort((a, b) => a.name.localeCompare(b.name, intlLocale()))];
}
