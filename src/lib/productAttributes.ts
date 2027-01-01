import type { HydraItemBaseSchema } from '@/api/types/HydraItemBaseSchema.ts';
import { useWorkspaceList } from '@/lib/erpSettings';

/** Same codes as ws_commerce's `frontend_input` (API: ProductAttributeInputType). */
export type AttributeInputType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'select'
  | 'multiselect';

export const INPUT_TYPES: AttributeInputType[] = [
  'text',
  'textarea',
  'number',
  'decimal',
  'boolean',
  'date',
  'select',
  'multiselect',
];

export const hasOptions = (type: AttributeInputType) => type === 'select' || type === 'multiselect';
/** Mirrors the API rules in ProductAttribute::validateFlags(). */
export const canBeVariantAxis = (type: AttributeInputType) => type === 'select';
export const canBeTranslatable = (type: AttributeInputType) => type === 'text' || type === 'textarea';

export type ProductAttributeJsonld = HydraItemBaseSchema & {
  id?: string;
  code: string;
  name: string;
  nameTranslations: Record<string, string>;
  inputType: AttributeInputType;
  unit?: string | null;
  isRequired: boolean;
  isTranslatable: boolean;
  isChannelScoped: boolean;
  isFilterable: boolean;
  isSearchable: boolean;
  isSortable: boolean;
  isComparable: boolean;
  isVariantAxis: boolean;
  isArchived: boolean;
  archivedAt?: string | null;
  position: number;
};

export type ProductAttributeOptionJsonld = HydraItemBaseSchema & {
  id?: string;
  attribute: string;
  name: string;
  nameTranslations: Record<string, string>;
  swatch?: string | null;
  position: number;
  isArchived: boolean;
};

export type ProductAttributeSetJsonld = HydraItemBaseSchema & {
  id?: string;
  name: string;
  position: number;
};

export type ProductAttributeGroupJsonld = HydraItemBaseSchema & {
  id?: string;
  attributeSet: string;
  name: string;
  nameTranslations: Record<string, string>;
  position: number;
};

export type ProductAttributeGroupItemJsonld = HydraItemBaseSchema & {
  id?: string;
  group: string;
  attributeSet: string;
  attribute: string;
  position: number;
};

export const useProductAttributes = () => useWorkspaceList<ProductAttributeJsonld>('product_attributes', true);
export const useAttributeOptions = () => useWorkspaceList<ProductAttributeOptionJsonld>('product_attribute_options', true);
export const useAttributeSets = () => useWorkspaceList<ProductAttributeSetJsonld>('product_attribute_sets', true);
export const useAttributeGroups = () => useWorkspaceList<ProductAttributeGroupJsonld>('product_attribute_groups', true);
export const useAttributeGroupItems = () =>
  useWorkspaceList<ProductAttributeGroupItemJsonld>('product_attribute_group_items', true);

export const attributeIri = (id: string) => `/v1/product_attributes/${id}`;

/** HTTP status of a failed axios call, if any. */
export const statusOf = (err: unknown): number | undefined =>
  (err as { response?: { status?: number } })?.response?.status;

/** Lowercase code suggested from a label: "Farbe außen" → "farbe_aussen". */
export function suggestCode(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .replace(/_+$/, '')
    .slice(0, 64);
}

/**
 * Violations of a 422 by field ("nameTranslations" etc.); messages arrive in
 * the user's language. Returns null for any other error.
 */
export function violationsByField(err: unknown): Record<string, string> | null {
  const violations = (err as { response?: { status?: number; data?: { violations?: { propertyPath: string; message: string }[] } } })
    ?.response;
  if (violations?.status !== 422 || !violations.data?.violations?.length) {
    return null;
  }
  const out: Record<string, string> = {};
  for (const v of violations.data.violations) {
    const key = v.propertyPath || '_';
    out[key] = out[key] ? `${out[key]} ${v.message}` : v.message;
  }
  return out;
}
