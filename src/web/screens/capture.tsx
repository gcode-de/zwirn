import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Camera, Check, Images, Link2, Trash2 } from 'lucide-react';
import type { Item } from '../../shared.ts';
import { Picture, Placeholder } from '../mat.tsx';
import { api, attempt, getData, go, putItem, toast, useData } from '../state.ts';
import { Button, Dialog, Empty, Page } from '../ui.tsx';
import { Editor, PictureTools, removeItem, useAttrs } from './item.tsx';

/** Shrinks on the device: quicker on mobile data, and it turns HEIC into JPEG where the browser can read it. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
    const g = canvas.getContext('2d')!;
    // Transparent shop pictures would turn black in JPEG
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.88));
    return blob ?? file;
  } catch {
    if (/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) throw new Error('HEIC');
    return file;
  }
}

export function Capture() {
  const { items } = useData();
  const [sending, setSending] = useState<{ done: number; of: number }>();
  const [over, setOver] = useState(false);
  const [url, setUrl] = useState('');
  const [fetching, setFetching] = useState(false);
  const waiting = items.filter((i) => i.status === 'processing' || i.status === 'review');
  const ready = waiting.filter((i) => i.status === 'review').length;

  const add = async (files: File[]) => {
    const pics = files.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name));
    if (!pics.length) return;
    setSending({ done: 0, of: pics.length });
    let heic = 0;
    for (const [n, f] of pics.entries()) {
      const small = await shrink(f).catch(() => { heic++; });
      const added = small && (await attempt(() => api.upload([small])));
      added?.forEach(putItem);
      setSending({ done: n + 1, of: pics.length });
    }
    setSending(undefined);
    if (heic) toast(`${heic} HEIC-Foto${heic > 1 ? 's' : ''} kann dieser Browser nicht lesen. In Safari oder als JPEG klappt es.`);
  };
  const addLink = async (link: string) => {
    setFetching(true);
    const i = await attempt(() => api.addLink(link.trim()));
    setFetching(false);
    if (i) { putItem(i); setUrl(''); }
  };

  const latest = useRef({ add, addLink });
  latest.current = { add, addLink };
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) { e.preventDefault(); void latest.current.add(files); return; }
      const text = e.clipboardData?.getData('text') ?? '';
      if (/^https?:\/\/\S+$/.test(text.trim()) && !(e.target instanceof HTMLInputElement)) void latest.current.addLink(text);
    };
    addEventListener('paste', paste);
    return () => removeEventListener('paste', paste);
  }, []);
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); };

  return (
    <Page title="Teile aufnehmen">
      <div className="drop" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <div className="row">
          <label className="btn btn-primary btn-big only-touch"><Camera />Fotografieren<input type="file" className="sr" accept="image/*" capture="environment" onChange={(e) => { void add([...e.target.files!]); e.target.value = ''; }} /></label>
          <label className="btn btn-plain btn-big"><Images />Fotos auswählen<input type="file" className="sr" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => { void add([...e.target.files!]); e.target.value = ''; }} /></label>
        </div>
        <p><span className="only-mouse">Oder Bilder hierher ziehen oder einfügen. </span>Ein Teil pro Foto, am besten flach auf ruhigem Untergrund. Du kannst gleich den ganzen Stapel auf einmal nehmen.</p>
        {sending && <p role="status" className="sending">{sending.done} von {sending.of} hochgeladen</p>}
      </div>
      <form className="linkform" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void addLink(url); }}>
        <div className="search"><Link2 /><input type="url" placeholder="Link aus einem Shop einfügen" aria-label="Link aus einem Shop" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <Button type="submit" disabled={fetching || !url.trim()}>{fetching ? 'Lädt' : 'Holen'}</Button>
      </form>
      {waiting.length > 0 && (
        <section className="rail">
          <h2>Eingang<small>{waiting.length}</small></h2>
          <div className="tiles">{waiting.map((i) => (
            <button key={i.id} type="button" className="tile" disabled={i.status === 'processing'} onClick={() => go(`pruefen/${i.id}`)}>
              <span className="tile-pic">{i.status === 'processing' ? <span className="working"><Placeholder type={i.attrs.type} /></span> : <Picture item={i} />}</span>
              <span className="tile-name">{i.status === 'processing' ? 'Wird freigestellt' : i.attrs.name}</span>
            </button>))}
          </div>
          {ready > 0 && <Button kind="primary" className="btn-big" onClick={() => go('pruefen')}>{ready} {ready === 1 ? 'Teil' : 'Teile'} prüfen</Button>}
        </section>
      )}
    </Page>
  );
}

export function Review({ id }: { id?: string }) {
  const { items } = useData();
  const queue = items.filter((i) => i.status === 'review');
  const [skipped, setSkipped] = useState<string[]>([]);
  const [total] = useState(queue.length);
  const [first, setFirst] = useState(id);
  const item = queue.find((i) => i.id === first) ?? queue.find((i) => !skipped.includes(i.id)) ?? queue[0];
  const next = () => setFirst(undefined);
  if (!item) {
    const working = items.filter((i) => i.status === 'processing').length;
    return (
      <Page title="Prüfen">
        <Empty title={working ? 'Kurz warten' : 'Alles geprüft'} action={<a className="btn btn-primary" href={working ? '#/aufnehmen' : '#/heute'}>{working ? 'Zum Eingang' : 'Zu den Outfits'}</a>}>
          {working ? `${working} ${working === 1 ? 'Foto wird' : 'Fotos werden'} noch freigestellt.` : 'Die neuen Teile hängen im Schrank und tauchen ab sofort in Vorschlägen auf.'}
        </Empty>
      </Page>
    );
  }
  return <ReviewOne key={item.id} item={item} at={Math.max(1, total - queue.length + 1)} of={Math.max(total, queue.length)} onDone={next} onSkip={() => { setSkipped((s) => [...s.filter((x) => x !== item.id), item.id]); next(); }} />;
}

function ReviewOne({ item, at, of, onDone, onSkip }: { item: Item; at: number; of: number; onDone: () => void; onSkip: () => void }) {
  const { change, flush } = useAttrs(item);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    setBusy(true);
    await flush();
    const r = await attempt(() => api.patchItem(item.id, { status: 'active' }));
    setBusy(false);
    if (r) { onDone(); putItem(r); }
  };
  const last = getData().items.filter((i) => i.status === 'review').length === 1;
  return (
    <Page wide title="Stimmt das so?" actions={<span className="count">{at} von {of}</span>}>
      <div className="stage">
        <div className="stage-mat">
          <div className="mat mat-single"><Picture item={item} kind="full" alt={item.attrs.name} /></div>
          {item.problem && <p className="problem">{item.problem}</p>}
          <PictureTools item={item} />
        </div>
        <div className="stage-side">
          <Editor item={item} change={change} />
          <div className="actions actions-stick">
            <Button kind="primary" icon={<Check />} disabled={busy} onClick={accept}>{last ? 'Stimmt, fertig' : 'Stimmt, weiter'}</Button>
            {!last && <Button kind="quiet" onClick={onSkip}>Später</Button>}
            <Button kind="quiet" icon={<Trash2 />} aria-label="Foto verwerfen" onClick={() => setAsk(true)} />
          </div>
        </div>
      </div>
      {ask && <Dialog title="Foto verwerfen?" onClose={() => setAsk(false)}><p>Das Teil kommt nicht in den Schrank, das Foto wird gelöscht.</p><div className="row row-end"><Button onClick={() => setAsk(false)}>Behalten</Button><Button kind="danger" onClick={async () => { onDone(); await removeItem(item); }}>Verwerfen</Button></div></Dialog>}
    </Page>
  );
}
