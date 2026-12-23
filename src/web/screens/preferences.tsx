import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { FASHION, PREFS, type Fashion } from '../../shared.ts';
import { slotsFor, TYPE_IDS, TYPES, type StyleTag, type TypeId } from '../../style/catalog.ts';
import type { Pref } from '../../style/score.ts';
import { activeItems, goBack, saveSettings, useData } from '../state.ts';
import { Button, Chips, Page, Segment, Toggle } from '../ui.tsx';

const STYLES: { id: StyleTag; label: string }[] = [{ id: 'casual', label: 'Casual' }, { id: 'smart', label: 'Smart Casual' }, { id: 'business', label: 'Business' }, { id: 'sport', label: 'Sportlich' }];
const FEELS = [{ id: '-4', label: 'Ja, schnell' }, { id: '0', label: 'Normal' }, { id: '4', label: 'Selten' }, { id: '7', label: 'Fast nie' }];
const LEVELS: { id: Pref | 'normal'; label: string }[] = [{ id: 'nie', label: PREFS.nie }, { id: 'selten', label: PREFS.selten }, { id: 'normal', label: 'Normal' }, { id: 'gern', label: PREFS.gern }];

export function setPref(type: TypeId, v: Pref | 'normal', prefs: Partial<Record<TypeId, Pref>>) {
  const { [type]: _old, ...rest } = prefs;
  return saveSettings({ prefs: v === 'normal' ? rest : { ...rest, [type]: v } });
}

export function Preferences() {
  const { settings: s, items } = useData();
  useEffect(() => { if (!s.tuned) void saveSettings({ tuned: true }); }, []);
  const owned = new Map<TypeId, number>();
  for (const i of activeItems(items)) owned.set(i.attrs.type, (owned.get(i.attrs.type) ?? 0) + 1);
  const groups = slotsFor(s.fashion).filter((g) => g.id !== 'glasses' && g.id !== 'extra')
    .map((g) => ({ ...g, types: TYPE_IDS.filter((t) => TYPES[t].slot === g.id && (owned.has(t) || s.prefs[t])) })).filter((g) => g.types.length);
  // The nearest step, should another program have set a value in between
  const feel = FEELS.reduce((a, f) => (Math.abs(Number(f.id) - s.feel) < Math.abs(Number(a.id) - s.feel) ? f : a)).id;
  return (
    <Page title="Vorlieben" actions={<Button kind="quiet" icon={<ArrowLeft />} aria-label="Zurück" className="back" onClick={() => goBack('einstellungen')} />}>
      <p className="lead">Danach richten sich Vorschläge, Packlisten und Kaufideen.</p>
      <section className="settings">
        <h2>Wird dir schnell kalt?</h2>
        <Chips multi label="Wird dir schnell kalt?" value={feel} onChange={(v) => saveSettings({ feel: Number(v) })} options={FEELS} />
        <h2>Wo bist du meistens?</h2>
        <Chips multi label="Wo bist du meistens?" value={s.inside ? 'drin' : 'raus'} onChange={(v) => saveSettings({ inside: v === 'drin' })} options={[{ id: 'drin', label: 'Drinnen' }, { id: 'raus', label: 'Viel draußen' }]} />
        <p className="hint">{s.inside ? 'Die Outfits passen fürs Zimmer. Für den Weg nach draußen kommt eine Jacke dazu.' : 'Die Outfits sind so warm, dass du es den ganzen Tag draußen aushältst.'}</p>
      </section>
      <section className="settings">
        <h2>Bügeln</h2>
        <Toggle label="Möglichst nichts zum Bügeln" hint="Hemden kommen dann nur noch selten. Was bei dir ohne Bügeln geht, kennzeichnest du beim Teil selbst." checked={s.noIron} onChange={(noIron) => saveSettings({ noIron })} />
      </section>
      <section className="settings">
        <h2>Was trägst du gern?</h2>
        {groups.map((g) => (
          <div key={g.id} className="prefs">
            <h3>{g.label}</h3>
            {g.types.map((t) => <Segment key={t} label={TYPES[t].plural} note={String(owned.get(t) ?? 0)} value={s.prefs[t] ?? 'normal'} options={LEVELS} onChange={(v) => setPref(t, v, s.prefs)} />)}
          </div>
        ))}
        <p className="hint">Lieblingsteile mit Herz kommen von allein etwas öfter dran.</p>
      </section>
      <section className="settings">
        <h2>Dein Schrank</h2>
        <Chips multi label="Dein Schrank" value={s.fashion} onChange={(fashion) => saveSettings({ fashion })} options={Object.entries(FASHION).map(([id, label]) => ({ id: id as Fashion, label }))} />
        <p className="hint">Davon hängt ab, welche Arten erkannt und welche Käufe vorgeschlagen werden.</p>
        <h2>Dein Stil</h2>
        <Chips multi label="Dein Stil" value={s.styles} onChange={(x) => saveSettings({ styles: s.styles.includes(x) ? s.styles.filter((y) => y !== x) : [...s.styles, x] })} options={STYLES} />
      </section>
    </Page>
  );
}
