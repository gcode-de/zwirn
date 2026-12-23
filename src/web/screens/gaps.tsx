import { toPiece } from '../../shared.ts';
import { GOOD } from '../../style/outfits.ts';
import { ENOUGH } from '../../style/gaps.ts';
import { useGaps } from '../compute.ts';
import { Picture, Placeholder } from '../mat.tsx';
import { activeItems, itemMap, pieces, taste, useData } from '../state.ts';
import { Empty, Page } from '../ui.tsx';
import { Tile } from './closet.tsx';

const count = (n: number) => (n > 200 ? 'über 200' : String(n));

export function Gaps() {
  const { items, settings, ratings } = useData();
  const wardrobe = pieces(items), map = itemMap(items);
  const base = { styles: settings.styles, taste: taste(ratings) };
  const { result, busy } = useGaps(wardrobe, base, JSON.stringify([activeItems(items).map((i) => [i.id, toPiece(i).type, i.attrs.colors[0]?.hex, i.attrs.formality, i.attrs.warmth, i.attrs.pattern]), settings.styles, ratings.length]));
  if (wardrobe.length < 3) return <Page title="Was fehlt"><Empty title="Erst den Schrank füllen" action={<a className="btn btn-primary" href="#/aufnehmen">Teile aufnehmen</a>}>Sobald ein paar Teile drin sind, siehst du hier, welche Anschaffung am meisten bringt.</Empty></Page>;
  if (!result) return <Page title="Was fehlt"><p className="hint" role="status">Dein Schrank wird durchgerechnet.</p></Page>;
  const thin = result.coverage.filter((c) => c.count < ENOUGH);
  const lonely = wardrobe.filter((p) => !['badehose', 'sportshorts', 'laufschuhe', 'wanderschuhe', 'sonnenbrille', 'cap', 'hut', 'muetze', 'schal', 'guertel', 'handschuhe', 'tasche', 'tanktop'].includes(p.type) && (result.use.get(p.id) ?? 0) < 5);
  return (
    <Page wide title="Was fehlt">
      <p className="lead">{thin.length
        ? `Für ${thin.length === 1 ? 'eine Situation' : `${thin.length} Situationen`} hast du kaum Auswahl: ${thin.map((t) => t.situation.label).join(', ')}.`
        : 'Dein Schrank deckt alle Situationen ab. Diese Teile würden trotzdem viele neue Outfits bringen.'}</p>
      <div className="gaps" aria-busy={busy}>
        <section>
          <h2>Das bringt am meisten</h2>
          {!result.gaps && <p className="hint" role="status">Kaufideen werden durchgerechnet.</p>}
          <ol className="ideas">
            {result.gaps?.map((g) => (
              <li key={g.id}>
                <span className="idea-pic"><Placeholder type={g.piece.type} color={g.piece.colors[0].hex} /></span>
                <div>
                  <h3>{g.name}</h3>
                  <p><b>{g.newOutfits} neue Outfits</b>{g.helps[0] && `, vor allem: ${g.helps.slice(0, 2).map((h) => h.situation.label).join(' und ')}`}</p>
                  <div className="with" role="group" aria-label="Passt zu">{g.partners.map((id) => map.get(id)).filter((i) => !!i).map((i) => <a key={i.id} href={`#/teil/${i.id}`} title={i.attrs.name} aria-label={i.attrs.name}><Picture item={i} /></a>)}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h2>So gut bist du ausgestattet</h2>
          <table className="coverage">
            <thead><tr><th>Situation</th><th>Gute Outfits</th></tr></thead>
            <tbody>{result.coverage.map((c) => <tr key={c.situation.id} data-thin={c.count < ENOUGH}><td>{c.situation.label}</td><td>{count(c.count)}</td></tr>)}</tbody>
          </table>
          <p className="hint">Gezählt wird, was mindestens {GOOD} Punkte erreicht.</p>
        </section>
      </div>
      {lonely.length > 0 && <section className="rail"><h2>Hängt meist nur herum</h2><p className="hint">Diese Teile finden kaum Partner in deinem Schrank.</p><div className="tiles tiles-row">{lonely.map((p) => <Tile key={p.id} item={map.get(p.id)!} />)}</div></section>}
    </Page>
  );
}
