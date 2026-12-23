import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Bookmark, Luggage, Plus, Settings as Cog, ShoppingBag, Shirt, Shuffle, Sun, X } from 'lucide-react';
import { Capture, Review } from './screens/capture.tsx';
import { Closet } from './screens/closet.tsx';
import { Combine } from './screens/combine.tsx';
import { Gaps } from './screens/gaps.tsx';
import { ItemPage } from './screens/item.tsx';
import { Outfits } from './screens/outfits.tsx';
import { Join, People } from './screens/people.tsx';
import { Pictures } from './screens/pictures.tsx';
import { Preferences } from './screens/preferences.tsx';
import { PasswordForm, Settings } from './screens/settings.tsx';
import { Today } from './screens/today.tsx';
import { TripPage, Trips } from './screens/trips.tsx';
import { api, closeToast, DEMO, load, useRoute, useUi } from './state.ts';
import { Button, Field } from './ui.tsx';

const NAV = [
  { to: 'heute', label: 'Heute', icon: Sun, bar: true },
  { to: 'schrank', label: 'Schrank', icon: Shirt, bar: true, also: ['teil'] },
  { to: 'kombinieren', label: 'Kombinieren', icon: Shuffle, bar: true },
  { to: 'outfits', label: 'Outfits', icon: Bookmark },
  { to: 'luecken', label: 'Was fehlt', icon: ShoppingBag },
  { to: 'reisen', label: 'Reisen', icon: Luggage, bar: true, also: ['reise'] },
  { to: 'einstellungen', label: 'Einstellungen', icon: Cog, also: ['vorlieben', 'bilder', 'personen'] },
];

function Shell() {
  const route = useRoute().split('?')[0];
  const [page, arg] = [route.split('/')[0], decodeURIComponent(route.split('/').slice(1).join('/'))];
  const { data } = useUi();
  const inbox = data!.items.filter((i) => i.status === 'review').length;
  const current = (n: (typeof NAV)[number]) => (n.to === page || n.also?.includes(page) ? 'page' : undefined);
  const screen = {
    heute: () => <Today />, schrank: () => <Closet />, teil: () => <ItemPage id={arg} />, aufnehmen: () => <Capture />, pruefen: () => <Review id={arg || undefined} />,
    kombinieren: () => <Combine key={arg} start={arg ? arg.split('+') : []} />, outfits: () => <Outfits />, luecken: () => <Gaps />, reisen: () => <Trips />, reise: () => <TripPage key={arg} id={arg} />, einstellungen: () => <Settings />, vorlieben: () => <Preferences />, bilder: () => <Pictures />, personen: () => <People />,
  }[page] ?? (() => <Today />);
  const sub = page === 'schrank' || page === 'luecken' ? [['schrank', 'Alle Teile'], ['luecken', 'Was fehlt']] : page === 'kombinieren' || page === 'outfits' ? [['kombinieren', 'Kombinieren'], ['outfits', 'Gespeichert']] : undefined;
  return (
    <div className="shell">
      <a className="skip" href="#inhalt" onClick={(e) => { e.preventDefault(); const m = document.getElementById('inhalt'); m?.setAttribute('tabindex', '-1'); m?.focus(); }}>Zum Inhalt</a>
      <aside>
        <a className="brand" href="#/heute"><img src="./icon.svg" alt="" width="28" height="28" />Zwirn</a>
        <a className="btn btn-primary" href="#/aufnehmen"><Plus />Teile aufnehmen</a>
        <nav aria-label="Hauptmenü">{NAV.map((n) => <a key={n.to} href={`#/${n.to}`} aria-current={current(n)}><n.icon />{n.label}</a>)}</nav>
        {inbox > 0 && <a className="notice" href="#/pruefen">{inbox} {inbox === 1 ? 'Teil wartet' : 'Teile warten'} auf Prüfung</a>}
      </aside>
      <div className="content">
        {DEMO && <p className="demo">Demo mit Beispielkleidung. Änderungen bleiben nur bis zum Neuladen.</p>}
        {sub && <nav className="subnav" aria-label="Ansicht">{sub.map(([to, l]) => <a key={to} href={`#/${to}`} aria-current={page === to ? 'page' : undefined}>{l}</a>)}</nav>}
        {screen()}
      </div>
      <nav className="tabbar" aria-label="Hauptmenü">
        {NAV.filter((n) => n.bar).slice(0, 2).map((n) => <a key={n.to} href={`#/${n.to}`} aria-current={current(n) ?? (n.to === 'schrank' && page === 'luecken' ? 'page' : undefined)}><n.icon />{n.label}</a>)}
        <a className="tab-add" href="#/aufnehmen" aria-label="Teile aufnehmen" aria-current={page === 'aufnehmen' || page === 'pruefen' ? 'page' : undefined}><Plus />{inbox > 0 && <span className="dot">{inbox}</span>}</a>
        {NAV.filter((n) => n.bar).slice(2).map((n) => <a key={n.to} href={`#/${n.to}`} aria-current={current(n) ?? (n.to === 'kombinieren' && page === 'outfits' ? 'page' : undefined)}><n.icon />{n.label}</a>)}
      </nav>
    </div>
  );
}

function Login() {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="gate">
      <img src="./icon.svg" alt="" width="56" height="56" />
      <h1>Zwirn</h1>
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await api.login(name, password); await load(); } catch (x) { setError((x as Error).message); } setBusy(false); }}>
        <Field label="Benutzer">{(id) => <input id={id} autoComplete="username" autoCapitalize="none" required value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Passwort">{(id) => <input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {error && <p className="problem" role="alert">{error}</p>}
        <Button type="submit" kind="primary" className="btn-big" disabled={busy}>Anmelden</Button>
      </form>
    </main>
  );
}

function App() {
  const { phase, data, toast } = useUi();
  const invite = useRoute().match(/^einladung\/([\w-]+)$/)?.[1];
  if (invite) return <Join key={invite} token={invite} />;
  return <>
    {phase === 'loading' && <main className="gate" aria-busy="true"><img src="./icon.svg" alt="" width="56" height="56" /></main>}
    {phase === 'offline' && <main className="gate"><h1>Keine Verbindung</h1><p>Der Server ist gerade nicht erreichbar.</p><Button kind="primary" onClick={() => void load()}>Noch einmal versuchen</Button></main>}
    {phase === 'login' && <Login />}
    {phase === 'ready' && (data!.user.mustChange ? <main className="gate"><h1>Eigenes Passwort</h1><p>Vergib zuerst dein eigenes Passwort.</p><PasswordForm first /></main> : <Shell />)}
    <div className="toasts" role="status">{toast && <div className="toast"><span>{toast.text}</span>{toast.undo && <button type="button" onClick={() => { toast.undo!(); closeToast(); }}>Rückgängig</button>}<button type="button" aria-label="Schließen" onClick={closeToast}><X /></button></div>}</div>
  </>;
}

void load();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
