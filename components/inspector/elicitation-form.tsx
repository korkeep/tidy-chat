"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

// Renders the restricted, flat JSON Schema that `elicitation/create` (form
// mode) allows: string (formats, length), number/integer (range), boolean,
// single-select enum (`enum` / `oneOf` const+title) and multi-select arrays.

type Option = { value: string; label: string };

type FieldSchema = {
  type?: string;
  title?: string;
  description?: string;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  format?: string;
  minimum?: number;
  maximum?: number;
  enum?: unknown[];
  enumNames?: string[];
  oneOf?: { const?: unknown; title?: string }[];
  minItems?: number;
  maxItems?: number;
  items?: { enum?: unknown[]; anyOf?: { const?: unknown; title?: string }[] };
};

export type ElicitationSchema = {
  type?: "object";
  properties?: Record<string, FieldSchema>;
  required?: string[];
};

export type ElicitationValues = Record<string, string | boolean | string[]>;

function optionsOf(field: FieldSchema): Option[] | null {
  const fromConsts = (list?: { const?: unknown; title?: string }[]) =>
    list?.map((o) => ({ value: String(o.const), label: o.title ?? String(o.const) }));
  if (field.type === "array") {
    return (
      fromConsts(field.items?.anyOf) ??
      field.items?.enum?.map((v) => ({ value: String(v), label: String(v) })) ??
      null
    );
  }
  return (
    fromConsts(field.oneOf) ??
    field.enum?.map((v, i) => ({ value: String(v), label: field.enumNames?.[i] ?? String(v) })) ??
    null
  );
}

export function initialElicitationValues(schema: ElicitationSchema): ElicitationValues {
  const values: ElicitationValues = {};
  for (const [name, f] of Object.entries(schema.properties ?? {})) {
    if (f.type === "boolean") values[name] = f.default === true;
    else if (f.type === "array") values[name] = Array.isArray(f.default) ? f.default.map(String) : [];
    else values[name] = f.default === undefined ? "" : String(f.default);
  }
  return values;
}

const FORMAT_CHECKS: Record<string, (v: string) => boolean> = {
  email: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  uri: (v) => {
    try {
      new URL(v);
      return true;
    } catch {
      return false;
    }
  },
  date: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)),
  "date-time": (v) => !Number.isNaN(Date.parse(v)),
};

/** Validates and converts the form into the `content` of an accept result. */
export function toElicitationContent(
  schema: ElicitationSchema,
  values: ElicitationValues,
): { content: Record<string, unknown> } | { error: string } {
  const content: Record<string, unknown> = {};
  const required = schema.required ?? [];

  for (const [name, f] of Object.entries(schema.properties ?? {})) {
    const label = f.title ?? name;
    const value = values[name];
    if (f.type === "boolean") {
      content[name] = value === true;
      continue;
    }
    if (f.type === "array") {
      const list = Array.isArray(value) ? value : [];
      if (list.length === 0 && !required.includes(name)) continue;
      if (f.minItems !== undefined && list.length < f.minItems)
        return { error: `"${label}": 최소 ${f.minItems}개를 선택하세요.` };
      if (f.maxItems !== undefined && list.length > f.maxItems)
        return { error: `"${label}": 최대 ${f.maxItems}개까지 선택할 수 있습니다.` };
      content[name] = list;
      continue;
    }

    const text = typeof value === "string" ? value.trim() : "";
    if (!text) {
      if (required.includes(name)) return { error: `"${label}"은(는) 필수입니다.` };
      continue;
    }
    if (f.type === "number" || f.type === "integer") {
      const n = Number(text);
      if (Number.isNaN(n) || (f.type === "integer" && !Number.isInteger(n)))
        return { error: `"${label}"은(는) ${f.type === "integer" ? "정수" : "숫자"}여야 합니다.` };
      if (f.minimum !== undefined && n < f.minimum)
        return { error: `"${label}"은(는) ${f.minimum} 이상이어야 합니다.` };
      if (f.maximum !== undefined && n > f.maximum)
        return { error: `"${label}"은(는) ${f.maximum} 이하여야 합니다.` };
      content[name] = n;
      continue;
    }
    if (f.minLength !== undefined && text.length < f.minLength)
      return { error: `"${label}"은(는) ${f.minLength}자 이상이어야 합니다.` };
    if (f.maxLength !== undefined && text.length > f.maxLength)
      return { error: `"${label}"은(는) ${f.maxLength}자 이하여야 합니다.` };
    if (f.format && FORMAT_CHECKS[f.format] && !FORMAT_CHECKS[f.format](text))
      return { error: `"${label}" 형식(${f.format})이 올바르지 않습니다.` };
    content[name] = text;
  }
  return { content };
}

const INPUT_TYPE: Record<string, string> = {
  email: "email",
  uri: "url",
  date: "date",
  "date-time": "datetime-local",
};

export function ElicitationForm({
  schema,
  values,
  onChange,
}: {
  schema: ElicitationSchema;
  values: ElicitationValues;
  onChange: (values: ElicitationValues) => void;
}) {
  const entries = Object.entries(schema.properties ?? {});
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">입력 항목이 없습니다.</p>;
  }
  const set = (name: string, v: string | boolean | string[]) => onChange({ ...values, [name]: v });

  return (
    <div className="flex flex-col gap-4">
      {entries.map(([name, f]) => {
        const id = `elicit-${name}`;
        const options = optionsOf(f);
        const required = schema.required?.includes(name);
        const label = (
          <Label htmlFor={id}>
            {f.title ?? name}
            {required && <span className="text-destructive">*</span>}
          </Label>
        );
        const hint = f.description && (
          <p className="text-xs text-muted-foreground">{f.description}</p>
        );

        if (f.type === "boolean") {
          return (
            <div key={name} className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                {label}
                {hint}
              </div>
              <Switch id={id} checked={values[name] === true} onCheckedChange={(c) => set(name, c)} />
            </div>
          );
        }

        if (f.type === "array" && options) {
          const selected = Array.isArray(values[name]) ? (values[name] as string[]) : [];
          return (
            <fieldset key={name} className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">
                {f.title ?? name}
                {required && <span className="text-destructive">*</span>}
              </legend>
              {options.map((o) => (
                <label key={o.value} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={selected.includes(o.value)}
                    onChange={(e) =>
                      set(
                        name,
                        e.target.checked
                          ? [...selected, o.value]
                          : selected.filter((v) => v !== o.value),
                      )
                    }
                  />
                  {o.label}
                </label>
              ))}
              {hint}
            </fieldset>
          );
        }

        const text = typeof values[name] === "string" ? (values[name] as string) : "";
        return (
          <div key={name} className="flex flex-col gap-1.5">
            {label}
            {options ? (
              <Select
                items={options}
                value={text || null}
                onValueChange={(v) => set(name, (v as string | null) ?? "")}
              >
                <SelectTrigger id={id} className="w-full">
                  <SelectValue placeholder="선택" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                id={id}
                type={
                  f.type === "number" || f.type === "integer"
                    ? "number"
                    : (f.format && INPUT_TYPE[f.format]) || "text"
                }
                min={f.minimum}
                max={f.maximum}
                minLength={f.minLength}
                maxLength={f.maxLength}
                value={text}
                onChange={(e) => set(name, e.target.value)}
              />
            )}
            {hint}
          </div>
        );
      })}
    </div>
  );
}
