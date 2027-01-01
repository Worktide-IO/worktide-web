import { useList } from '@refinedev/core';
import { useTranslation } from 'react-i18next';
import { Package } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ProductJsonld } from '@/lib/catalog';
import type { Row } from '@/lib/refine';

/** Search the catalogue (variants included) and pick one article. */
export function ProductPicker({ disabled, onPick, label }: { disabled?: boolean; onPick: (p: Row<ProductJsonld>) => void; label?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(h);
  }, [query]);
  const { result } = useList<Row<ProductJsonld>>({
    resource: 'products',
    filters: debounced ? [{ field: 'name', operator: 'contains', value: debounced }] : [],
    pagination: { currentPage: 1, pageSize: 20 },
    sorters: [{ field: 'name', order: 'asc' }],
    queryOptions: { enabled: open },
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          <Package className="size-4" />
          {label ?? t('sales.add_product')}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={t('sales.search_product')} value={query} onValueChange={setQuery} />
          <CommandList>
            <CommandEmpty>{t('sales.no_products')}</CommandEmpty>
            <CommandGroup>
              {(result?.data ?? []).map((p) => (
                <CommandItem
                  key={p.id}
                  value={p.id}
                  onSelect={() => {
                    setOpen(false);
                    onPick(p);
                  }}
                >
                  <span className="truncate">{p.name}</span>
                  {p.sku ? <span className="ml-auto font-mono text-xs text-muted-foreground">{p.sku}</span> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
