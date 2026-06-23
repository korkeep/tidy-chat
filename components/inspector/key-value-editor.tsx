"use client";

import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { KeyValue } from "@/lib/mcp/types";

type KeyValueEditorProps = {
  value: KeyValue[];
  onChange: (value: KeyValue[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel: string;
  /** Mask values (for secrets such as tokens). */
  secret?: boolean;
};

export function KeyValueEditor({
  value,
  onChange,
  keyPlaceholder = "KEY",
  valuePlaceholder = "value",
  addLabel,
  secret,
}: KeyValueEditorProps) {
  function update(index: number, patch: Partial<KeyValue>) {
    onChange(value.map((kv, i) => (i === index ? { ...kv, ...patch } : kv)));
  }

  return (
    <div className="flex flex-col gap-2">
      {value.map((kv, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            value={kv.key}
            onChange={(e) => update(i, { key: e.target.value })}
            placeholder={keyPlaceholder}
            aria-label={`${addLabel} 키 ${i + 1}`}
            className="font-mono"
          />
          <Input
            value={kv.value}
            type={secret ? "password" : "text"}
            onChange={(e) => update(i, { value: e.target.value })}
            placeholder={valuePlaceholder}
            aria-label={`${addLabel} 값 ${i + 1}`}
            className="font-mono"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="삭제"
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            <X />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        onClick={() => onChange([...value, { key: "", value: "" }])}
      >
        <Plus />
        {addLabel} 추가
      </Button>
    </div>
  );
}
