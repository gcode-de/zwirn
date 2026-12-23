import { useState } from 'react';
import { ArrowLeft, Check, Sparkles } from 'lucide-react';
import { blurred, type Item } from '../../shared.ts';
import { Picture } from '../mat.tsx';
import { api, attempt, goBack, poll, toast, update, useData } from '../state.ts';
import { Button, Empty, Page, Toggle } from '../ui.tsx';

/** What OpenCode charges for one picture in 1K, in dollars. */
export const PRICE = 0.034;
const cost = (n: number) => (n * PRICE).toLocaleString('de-DE', { style: 'currency', currency: 'USD' });

export function Pictures() {
  const { items, ai } = useData();
  const [all, setAll] = useState(false);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<string[]>([]);
  const usable = items.filter((i) => i.status === 'active' && i.images.original);
  const soft = usable.filter((i) => blurred(i.images));
  const list = (all ? usable : usable.filter((i) => blurred(i.images) || batch.includes(i.id))).sort((a, b) => Number(batch.includes(b.id)) - Number(batch.includes(a.id)) || (a.images.px ?? 9e3) - (b.images.px ?? 9e3));
  const running = usable.filter((i) => i.studioRunning);
  const picked = (i: Item) => !i.studioRunning && !batch.includes(i.id) && (blurred(i.images) ? !off.has(i.id) : extra.has(i.id));
  const chosen = list.filter(picked);
  const flip = (i: Item) => {
    const [set, put] = blurred(i.images) ? [off, setOff] : [extra, setExtra];
    const n = new Set(set);
    if (!n.delete(i.id)) n.add(i.id);
    put(n);
  };
  const start = async () => {
    const ids = chosen.map((i) => i.id);
    const r = await attempt(() => api.studioMany(ids));
    if (!r) return;
    setBatch((b) => [...b.filter((id) => running.some((i) => i.id === id)), ...ids]);
    setExtra(new Set());
    update(() => ({ items: r }));
    void poll();
  };
  const stop = async () => { const r = await attempt(() => api.studioStop()); if (r) { update(() => ({ items: r })); toast('Angehalten. Was schon läuft, wird noch fertig.'); } };
  const mine = batch.map((id) => items.find((i) => i.id === id)).filter((i): i is Item => !!i);
  const failed = mine.filter((i) => !i.studioRunning && i.problem);

  return (
    <Page wide title="Bilder auffrischen" actions={<Button kind="quiet" icon={<ArrowLeft />} aria-label="Zurück" className="back" onClick={() => goBack('einstellungen')} />}>
      <p className="lead">{soft.length
        ? `${soft.length} ${soft.length === 1 ? 'Bild ist' : 'Bilder sind'} klein und wirken unscharf. Die KI macht daraus neue, scharfe Produktbilder. Dein Foto bleibt erhalten.`
        : running.length ? 'Die neuen Bilder erscheinen hier und im Schrank, sobald sie fertig sind.' : 'Alle Bilder sind groß genug. Du kannst trotzdem einzelne neu erzeugen lassen.'}</p>
      {!ai.ready && <p className="notice notice-row">Dafür brauchst du einen KI-Zugang.<a className="btn btn-plain" href="#/einstellungen">Einrichten</a></p>}
      <p className="hint">Kleine Logos und Aufdrucke kann die KI falsch nachzeichnen. Schau die Ergebnisse kurz durch. Beim Teil kannst du jederzeit zum alten Bild zurück.</p>
      {failed.length > 0 && <p className="problem">{failed.length} {failed.length === 1 ? 'Bild hat' : 'Bilder haben'} nicht geklappt: {failed[0].problem}</p>}
      {list.length ? (
        <div className="tiles tiles-pick">{list.map((i) => (
          <button key={i.id} type="button" className="tile" aria-pressed={picked(i)} disabled={i.studioRunning || !ai.ready} onClick={() => flip(i)}>
            <span className="tile-pic"><span className={i.studioRunning ? 'working' : undefined}><Picture item={i} /></span>{picked(i) && <Check className="tile-check" aria-hidden />}</span>
            <span className="tile-name">{i.attrs.name}</span>
            <span className="tile-sub">{i.studioRunning ? 'KI arbeitet' : batch.includes(i.id) && i.images.use === 'studio' ? 'Fertig' : i.images.studio ? 'KI-Ansicht' : i.images.px ? `${i.images.px} Pixel` : ''}</span>
          </button>
        ))}</div>
      ) : <Empty title="Nichts zu tun" />}
      <Toggle label="Alle Teile zeigen" checked={all} onChange={setAll} />
      <div className="actions actions-stick">
        {running.length > 0
          ? <><span className="sending" role="status">{running.length > 1 ? `Noch ${running.length} Bilder` : 'Noch ein Bild'}, etwa {Math.max(1, Math.ceil((running.length / 3) * 0.5))} Min.</span><Button onClick={stop}>Anhalten</Button></>
          : <Button kind="primary" icon={<Sparkles />} disabled={!chosen.length || !ai.ready} onClick={start}>{chosen.length ? `${chosen.length} ${chosen.length === 1 ? 'Bild' : 'Bilder'} neu erzeugen, etwa ${cost(chosen.length)}` : 'Nichts ausgewählt'}</Button>}
      </div>
    </Page>
  );
}
