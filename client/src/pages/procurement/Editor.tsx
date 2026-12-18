import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, X } from 'lucide-react';
import { api } from '../../services';
import { type Data } from './types';
import { type Field, type EditorSpec, num, price } from './forms';
import { Button, Input, Select } from '@/components';

function Control({ f, prefix = '' }: { f: Field; prefix?: string }) {
  const name = prefix + f.name;
  return (
    <label className="block space-y-1.5 text-xs font-semibold text-foreground">
      <span>{f.label}</span>
      {f.choices ? (
        <Select name={name} required defaultValue={f.value ?? ''}>
          <option value="">Choose…</option>
          {f.choices.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </Select>
      ) : (
        <Input
          required
          name={name}
          type={
            f.kind === 'money' || f.kind === 'number' || f.kind === 'delta'
              ? 'number'
              : (f.kind ?? 'text')
          }
          defaultValue={f.value}
          step={f.kind === 'money' ? '0.01' : undefined}
          min={f.kind === 'money' ? 0.01 : f.kind === 'number' ? 0 : undefined}
        />
      )}
    </label>
  );
}

export function Editor({
  spec,
  data,
  close,
}: {
  spec: EditorSpec;
  data: Data;
  close: (saved?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [key] = useState(() => crypto.randomUUID());
  const { rows } = spec;
  const [indices, setIndices] = useState(
    () => rows?.values.map((_, i) => i) ?? [],
  );
  const counter = useRef(indices.length);

  useEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  const save = useMutation({
    mutationFn: (command: Record<string, unknown>) =>
      api<{ id: string }>(
        '/procurement?source=' + (data.synthetic ? 'synthetic' : 'operational'),
        'POST',
        { command, key },
      ),
    onSuccess: ({ id }) => {
      for (const k of data.synthetic
        ? ['procurement']
        : ['procurement', 'inventory', 'catalog'])
        cache.invalidateQueries({ queryKey: [k] });
      close(id);
    },
  });

  const fields = (i: number): Field[] => {
    const x = rows?.values[i];
    const line = x && 'quantity' in x ? x : undefined;
    const offer = x && 'price' in x ? x : undefined;
    return [
      {
        name: 'material',
        label: 'Raw material',
        value: x?.material,
        choices: data.materials
          .filter(
            (m) => m.active || m._id === x?.material || rows?.key === 'waste',
          )
          .map((m) => [m._id, m.name + ' (' + m.unit + ')']),
      },
      ...(rows?.key === 'offers'
        ? [
            price(offer?.price),
            num('minimum', 'Minimum order', offer?.minimum),
            num('lead', 'Lead days', offer?.lead),
            num('available', 'Available', offer?.available),
          ]
        : [
            num(
              'quantity',
              rows?.key === 'inputs'
                ? 'Units per ream'
                : 'Extra wasted units',
              line?.quantity,
            ),
          ]),
    ];
  };

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!save.isPending) close();
      }}
      className="m-auto w-[min(94vw,600px)] max-h-[88vh] overflow-y-auto rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-elevated"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          function parse(list: Field[], prefix = '') {
            return Object.fromEntries(
              list.map((f) => {
                const v = String(fd.get(prefix + f.name));
                return [
                  f.name,
                  f.kind === 'money'
                    ? Math.round(Number(v) * 100)
                    : f.kind === 'date'
                      ? new Date(v + 'T23:59:59+05:30').toISOString()
                      : f.kind === 'number' || f.kind === 'delta'
                        ? Number(v)
                        : v,
                ];
              }),
            );
          }
          const command = { ...spec.command, ...parse(spec.fields ?? []) };
          if (rows)
            command[rows.key] = indices.map((i) => parse(fields(i), i + '-'));
          save.mutate(command);
        }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-3">
          <div>
            <h2 className="font-display text-xl font-bold">{spec.title}</h2>
            {spec.hint && (
              <p className="mt-1 text-xs text-muted-foreground">{spec.hint}</p>
            )}
          </div>
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => close()}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {spec.fields?.map((f) => (
            <Control key={f.name} f={f} />
          ))}
        </div>

        {indices.map((i) => (
          <fieldset
            className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-3"
            key={i}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {fields(i).map((f) => (
                <Control key={f.name} f={f} prefix={i + '-'} />
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="softDestructive"
              onClick={() => setIndices(indices.filter((n) => n !== i))}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove line
            </Button>
          </fieldset>
        ))}

        {rows && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setIndices([...indices, counter.current++])}
          >
            <Plus className="h-3.5 w-3.5" />+ Add{' '}
            {rows.key === 'offers'
              ? 'offer'
              : rows.key === 'inputs'
                ? 'ingredient'
                : 'waste'}
          </Button>
        )}

        {save.error && (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {save.error.message}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-border/70 pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={() => close()}
          >
            Back
          </Button>
          <Button type="submit" variant="accent" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Confirm'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
