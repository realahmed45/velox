'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/fetcher';

export interface Field {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'number' | 'textarea' | 'select' | 'checkbox' | 'url';
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  defaultValue?: string | number | boolean | null;
  required?: boolean;
  datalist?: string[];
  help?: string;
  nullable?: boolean; // number fields: empty → null
  wide?: boolean;
  step?: string;
}

/** Generic JSON form: collects the fields, sends them to an admin API route, then refreshes the page. */
export function ApiForm(props: {
  url: string;
  method?: 'POST' | 'PATCH';
  fields: Field[];
  submitLabel?: string;
  extra?: Record<string, unknown>;
  reset?: boolean;
  success?: string;
  redirectPrefix?: string;
  redirectKey?: string;
  buttonClass?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const data: Record<string, unknown> = { ...(props.extra ?? {}) };
    for (const f of props.fields) {
      const raw = fd.get(f.name);
      if (f.type === 'checkbox') data[f.name] = raw === 'on';
      else if (f.type === 'number') {
        const s = String(raw ?? '').trim();
        if (s === '') {
          if (f.nullable) data[f.name] = null;
        } else data[f.name] = Number(s);
      } else data[f.name] = String(raw ?? '').trim();
    }
    setBusy(true);
    setError('');
    setDone('');
    try {
      const res = await api(props.url, { method: props.method ?? 'POST', body: data });
      if (props.redirectPrefix && props.redirectKey && res?.[props.redirectKey]) {
        router.push(props.redirectPrefix + res[props.redirectKey]);
        return;
      }
      if (props.reset) form.reset();
      setDone(props.success ?? 'Saved');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
      {props.fields.map((f) => {
        const id = `${props.url}-${f.name}`;
        const wide = f.wide || f.type === 'textarea';
        if (f.type === 'checkbox') {
          return (
            <label key={f.name} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={f.name} defaultChecked={!!f.defaultValue} className="h-4 w-4 accent-[#c5a358]" />
              {f.label}
            </label>
          );
        }
        return (
          <div key={f.name} className={wide ? 'sm:col-span-2' : ''}>
            <label className="label" htmlFor={id}>
              {f.label}
            </label>
            {f.type === 'textarea' ? (
              <textarea id={id} name={f.name} className="textarea" placeholder={f.placeholder} defaultValue={String(f.defaultValue ?? '')} required={f.required} />
            ) : f.type === 'select' ? (
              <select id={id} name={f.name} className="select" defaultValue={String(f.defaultValue ?? '')} required={f.required}>
                {(f.options ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <input
                  id={id}
                  name={f.name}
                  type={f.type ?? 'text'}
                  step={f.type === 'number' ? (f.step ?? 'any') : undefined}
                  className="input"
                  placeholder={f.placeholder}
                  defaultValue={f.defaultValue === null || f.defaultValue === undefined ? '' : String(f.defaultValue)}
                  required={f.required}
                  list={f.datalist ? `${id}-list` : undefined}
                  autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                />
                {f.datalist && (
                  <datalist id={`${id}-list`}>
                    {f.datalist.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                )}
              </>
            )}
            {f.help && <p className="mt-1 text-xs text-bone-dim">{f.help}</p>}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="submit" disabled={busy} className={props.buttonClass ?? 'btn-gold btn-sm'}>
          {busy ? 'Working…' : (props.submitLabel ?? 'Save')}
        </button>
        {error && <span className="text-sm text-bad">{error}</span>}
        {done && !error && <span className="text-sm text-ok">{done}</span>}
      </div>
    </form>
  );
}

/** One-click action: calls an admin API route, then refreshes (or navigates). */
export function ActionButton(props: {
  url: string;
  method?: 'POST' | 'PATCH' | 'DELETE';
  body?: Record<string, unknown>;
  label: string;
  confirm?: string;
  className?: string;
  redirectTo?: string;
  doneLabel?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function run() {
    if (props.confirm && !window.confirm(props.confirm)) return;
    setBusy(true);
    setError('');
    try {
      await api(props.url, { method: props.method ?? 'POST', body: props.body ?? (props.method === 'DELETE' ? undefined : {}) });
      setDone(true);
      if (props.redirectTo) router.push(props.redirectTo);
      else router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={run} disabled={busy} className={props.className ?? 'btn-outline btn-sm'}>
        {busy ? 'Working…' : done && props.doneLabel ? props.doneLabel : props.label}
      </button>
      {error && <span className="max-w-xs text-xs text-bad">{error}</span>}
    </span>
  );
}

/** A <select> that PATCHes one field as soon as it changes. */
export function InlineSelect(props: { url: string; name: string; value: string; options: Array<{ value: string; label: string }>; extra?: Record<string, unknown> }) {
  const router = useRouter();
  const [value, setValue] = useState(props.value);
  const [error, setError] = useState('');
  return (
    <span className="inline-flex flex-col">
      <select
        className="border border-ink-500 bg-ink-900 px-2 py-1 text-xs text-bone focus:border-gold focus:outline-none"
        value={value}
        onChange={async (e) => {
          const next = e.target.value;
          setValue(next);
          setError('');
          try {
            await api(props.url, { method: 'PATCH', body: { ...(props.extra ?? {}), [props.name]: next } });
            router.refresh();
          } catch (err) {
            setValue(props.value);
            setError(err instanceof Error ? err.message : 'Failed');
          }
        }}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error && <span className="text-xs text-bad">{error}</span>}
    </span>
  );
}

/** On/off switch that PATCHes a boolean field. */
export function Toggle(props: { url: string; name: string; value: boolean; label: string; danger?: boolean; hint?: string }) {
  const router = useRouter();
  const [on, setOn] = useState(props.value);
  const [error, setError] = useState('');
  useEffect(() => setOn(props.value), [props.value]);
  const active = props.danger ? 'border-bad bg-bad text-ink' : 'border-gold bg-gold text-ink';
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={async () => {
          const next = !on;
          setOn(next);
          setError('');
          try {
            await api(props.url, { method: 'PATCH', body: { [props.name]: next } });
            router.refresh();
          } catch (err) {
            setOn(!next);
            setError(err instanceof Error ? err.message : 'Failed');
          }
        }}
        className={`flex w-full items-center justify-between gap-3 border px-4 py-3 text-left text-sm font-bold uppercase tracking-wider transition-colors ${on ? active : 'border-ink-500 text-bone-muted hover:border-gold'}`}
      >
        <span>{props.label}</span>
        <span>{on ? 'ON' : 'OFF'}</span>
      </button>
      {props.hint && <p className="mt-1 text-xs text-bone-dim">{props.hint}</p>}
      {error && <p className="mt-1 text-xs text-bad">{error}</p>}
    </div>
  );
}

/** Re-renders the server page every few seconds while something is in progress. */
export function AutoRefresh({ active, ms = 3000 }: { active: boolean; ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), ms);
    return () => clearInterval(t);
  }, [active, ms, router]);
  return null;
}
