"use client";

import { useRef, useState } from "react";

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
import { Textarea } from "@/components/ui/textarea";
import type { JsonSchema, JsonSchemaProperty } from "@/lib/mcp/types";

export type FormValues = Record<string, string | boolean>;

export function initialValues(schema: JsonSchema): FormValues {
  const values: FormValues = {};
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    if (prop.type === "boolean") values[name] = prop.default === true;
    else if (prop.default !== undefined)
      values[name] =
        typeof prop.default === "string" ? prop.default : JSON.stringify(prop.default);
    else values[name] = "";
  }
  return values;
}

/** Converts form strings into typed arguments. Throws with a field-specific message. */
export function toArguments(schema: JsonSchema, values: FormValues): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const [name, prop] of Object.entries(schema.properties ?? {})) {
    const raw = values[name];
    if (prop.type === "boolean") {
      args[name] = raw === true;
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (text === "") {
      if (schema.required?.includes(name)) throw new Error(`"${name}"은(는) 필수입니다.`);
      continue;
    }
    if (prop.type === "number" || prop.type === "integer") {
      const n = Number(text);
      if (Number.isNaN(n)) throw new Error(`"${name}"은(는) 숫자여야 합니다.`);
      args[name] = n;
    } else if (prop.type === "object" || prop.type === "array") {
      try {
        args[name] = JSON.parse(text);
      } catch {
        throw new Error(`"${name}"은(는) 올바른 JSON이어야 합니다.`);
      }
    } else {
      args[name] = text;
    }
  }
  return args;
}

/** Returns completion suggestions for a string field (`completion/complete`). */
export type Completer = (name: string, value: string, values: FormValues) => Promise<string[]>;

type SchemaFormProps = {
  schema: JsonSchema;
  values: FormValues;
  onChange: (values: FormValues) => void;
  completer?: Completer;
};

export function SchemaForm({ schema, values, onChange, completer }: SchemaFormProps) {
  const entries = Object.entries(schema.properties ?? {});
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">입력 인자가 없습니다.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {entries.map(([name, prop]) => (
        <Field
          key={name}
          name={name}
          prop={prop}
          required={schema.required?.includes(name) ?? false}
          value={values[name]}
          onChange={(v) => onChange({ ...values, [name]: v })}
          complete={
            completer && (!prop.type || prop.type === "string") && !prop.enum
              ? (value) => completer(name, value, values)
              : undefined
          }
        />
      ))}
    </div>
  );
}

function Field({
  name,
  prop,
  required,
  value,
  onChange,
  complete,
}: {
  name: string;
  prop: JsonSchemaProperty;
  required: boolean;
  complete?: (value: string) => Promise<string[]>;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const id = `field-${name}`;
  const label = (
    <Label htmlFor={id} className="font-mono">
      {name}
      {required && <span className="text-destructive">*</span>}
      <span className="font-sans text-xs font-normal text-muted-foreground">
        {prop.type ?? "any"}
      </span>
    </Label>
  );
  const description = prop.description && (
    <p className="text-xs text-muted-foreground">{prop.description}</p>
  );

  if (prop.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          {label}
          {description}
        </div>
        <Switch id={id} checked={value === true} onCheckedChange={(c) => onChange(c)} />
      </div>
    );
  }

  const text = typeof value === "string" ? value : "";
  let control;
  if (prop.enum) {
    control = (
      <Select value={text || null} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger id={id} className="w-full font-mono">
          <SelectValue placeholder="선택" />
        </SelectTrigger>
        <SelectContent>
          {prop.enum.map((option) => (
            <SelectItem key={option} value={option} className="font-mono">
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (prop.type === "object" || prop.type === "array") {
    control = (
      <Textarea
        id={id}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder={prop.type === "array" ? "[]" : "{}"}
        className="min-h-20 font-mono text-xs"
      />
    );
  } else if (complete) {
    control = <CompletingInput id={id} value={text} onChange={onChange} complete={complete} />;
  } else {
    control = (
      <Input
        id={id}
        type={prop.type === "number" || prop.type === "integer" ? "number" : "text"}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono"
      />
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {label}
      {control}
      {description}
    </div>
  );
}

/** Text input that asks the server for `completion/complete` suggestions. */
function CompletingInput({
  id,
  value,
  onChange,
  complete,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  complete: (value: string) => Promise<string[]>;
}) {
  const [options, setOptions] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(0);

  // Debounced; only the newest response is kept.
  function request(next: string) {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const ticket = ++latest.current;
      try {
        const values = await complete(next);
        if (ticket === latest.current) setOptions(values);
      } catch {
        if (ticket === latest.current) setOptions([]);
      }
    }, 300);
  }

  return (
    <>
      <Input
        id={id}
        list={`${id}-options`}
        value={value}
        autoComplete="off"
        onFocus={() => request(value)}
        onChange={(e) => {
          onChange(e.target.value);
          request(e.target.value);
        }}
        className="font-mono"
      />
      <datalist id={`${id}-options`}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}
