import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services';
import { type Data } from './types';
import { type Field, type EditorSpec, num, price } from './forms';
function Control({ f, prefix = '' }: { f: Field; prefix?: string }) {
  const name = prefix + f.name;
  return (
    <label>
      {f.label}
      {f.choices ? (
        <select name={name} required defaultValue={f.value ?? ''}>
          <option value="">Choose…</option>
          {f.choices.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      ) : (
        <input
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
    d.showModal();
    return () => d.close();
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
              rows?.key === 'inputs' ? 'Units per ream' : 'Extra wasted units',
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
    >
      <form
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
        <h2>{spec.title}</h2>
        <p>{spec.hint}</p>
        <div className="fields">
          {spec.fields?.map((f) => (
            <Control key={f.name} f={f} />
          ))}
        </div>
        {indices.map((i) => (
          <fieldset className="fields" key={i}>
            {fields(i).map((f) => (
              <Control key={f.name} f={f} prefix={i + '-'} />
            ))}
            <button
              type="button"
              className="quiet"
              onClick={() => setIndices(indices.filter((n) => n !== i))}
            >
              Remove line
            </button>
          </fieldset>
        ))}
        {rows && (
          <button
            type="button"
            className="quiet"
            onClick={() => setIndices([...indices, counter.current++])}
          >
            + Add{' '}
            {rows.key === 'offers'
              ? 'offer'
              : rows.key === 'inputs'
                ? 'ingredient'
                : 'waste'}
          </button>
        )}
        {save.error && <p role="alert">{save.error.message}</p>}
        <div className="actions">
          <button
            type="button"
            className="quiet"
            disabled={save.isPending}
            onClick={() => close()}
          >
            Back
          </button>
          <button disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Confirm'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
