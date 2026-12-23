import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import type { Reason } from '../style/score.ts';

export const verdict = (score: number) => (score >= 85 ? 'Sitzt' : score >= 70 ? 'Passt gut' : score >= 55 ? 'Geht' : score >= 40 ? 'Gewagt' : 'Passt nicht');

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: ReactNode };
export const Button = ({ kind = 'plain', icon, children, className = '', ...rest }: BtnProps) => (
  <button type="button" {...rest} className={`btn btn-${kind} ${children ? '' : 'btn-icon'} ${className}`}>{icon}{children}</button>
);

/** The tape measure: pulled out as far as the score reaches. */
export function Tape({ value, small }: { value: number; small?: boolean }) {
  return (
    <div className={small ? 'tape tape-small' : 'tape'} role="img" aria-label={`${value} von 100, ${verdict(value)}`}>
      <div className="tape-out" style={{ width: `${Math.max(4, value)}%` }}><span className="tape-hook" /></div>
    </div>
  );
}
export const Score = ({ value }: { value: number }) => (
  <div className="score">
    <div className="score-line"><strong>{value}</strong><span>{verdict(value)}</span></div>
    <Tape value={value} />
  </div>
);

export function Reasons({ list, max = 4 }: { list: Reason[]; max?: number }) {
  // At least one objection stays visible when there is one
  const bad = list.filter((r) => !r.good), good = list.filter((r) => r.good && !r.text.startsWith('Passt '));
  const show = [...good.slice(0, max - Math.min(bad.length, 2)), ...bad.slice(0, 2)];
  if (!show.length) return null;
  return <ul className="reasons">{show.map((r) => <li key={r.text} data-good={r.good}>{r.good ? <Plus aria-label="Dafür" /> : <Minus aria-label="Dagegen" />}{r.text}</li>)}</ul>;
}

export function Chips<T extends string>({ options, value, onChange, label, multi }: { options: { id: T; label: ReactNode }[]; value: T | undefined | T[]; onChange: (v: T) => void; label: string; multi?: boolean }) {
  const on = (id: T) => (Array.isArray(value) ? value.includes(id) : value === id);
  return (
    <div className={multi ? 'chips' : 'chips chips-scroll'} role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} type="button" className="chip" aria-pressed={on(o.id)} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

/** One of a few steps for a row in a list. */
export function Segment<T extends string>({ label, note, value, options, onChange }: { label: string; note?: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="segment-row">
      <span id={id}>{label}{note && <small>{note}</small>}</span>
      <div className="segment" role="group" aria-labelledby={id}>{options.map((o) => <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>)}</div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <p className="hint">{hint}</p>}</div>;
}
export const Toggle = ({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) => (
  <label className="toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>
);
export function Stepper({ label, value, min, max, onChange, unit = '' }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; unit?: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span className="stepper-label">{label}</span>
      <button type="button" aria-label={`${label} weniger`} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus /></button>
      <output>{value}{unit}</output>
      <button type="button" aria-label={`${label} mehr`} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus /></button>
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="dialog-body">
        <header><h2 id={id}>{title}</h2><Button kind="quiet" icon={<X />} aria-label="Schließen" onClick={() => ref.current!.close()} /></header>
        {children}
      </div>
    </dialog>
  );
}

export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>
);
export const Page = ({ title, actions, children, wide }: { title: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) => (
  <main className={wide ? 'page page-wide' : 'page'} id="inhalt"><header className="page-head"><h1>{title}</h1>{actions && <div className="page-actions">{actions}</div>}</header>{children}</main>
);
