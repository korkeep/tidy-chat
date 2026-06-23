"use client";

import { useState } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ListItem = {
  id: string;
  title: string;
  subtitle?: string;
};

type ItemListProps = {
  items: ListItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  emptyText: string;
  /** Section heading shown above the list (omit for a single list). */
  heading?: string;
  searchable?: boolean;
};

export function ItemList({
  items,
  selectedId,
  onSelect,
  emptyText,
  heading,
  searchable = true,
}: ItemListProps) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q
    ? items.filter(
        (i) => i.title.toLowerCase().includes(q) || i.subtitle?.toLowerCase().includes(q),
      )
    : items;

  return (
    <div className="flex flex-col gap-2">
      {heading && (
        <h3 className="px-1 text-xs font-medium text-muted-foreground">
          {heading} <span className="tabular-nums">({items.length})</span>
        </h3>
      )}
      {searchable && items.length > 5 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="검색"
            aria-label="목록 검색"
            className="h-8 pl-8"
          />
        </div>
      )}
      {visible.length === 0 ? (
        <p className="px-1 py-2 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {visible.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={item.id === selectedId || undefined}
                className={cn(
                  "flex w-full flex-col items-start gap-0.5 rounded-md px-2.5 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                  item.id === selectedId && "bg-muted",
                )}
              >
                <span className="w-full truncate font-mono text-sm">{item.title}</span>
                {item.subtitle && (
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {item.subtitle}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
