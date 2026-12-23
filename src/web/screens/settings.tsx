import { useState } from 'react';
import { ChevronRight, Copy, LogOut, SlidersHorizontal, Sparkles, Trash2, Users } from 'lucide-react';
import { blurred } from '../../shared.ts';
import { DeleteAccount } from './people.tsx';
import { PlaceField } from '../place.tsx';
import { api, attempt, DEMO, load, saveSettings, toast, update, useData } from '../state.ts';
import { Button, Field, Page, Toggle } from '../ui.tsx';

export function Settings() {
  const { settings, items, ai, tokens, user, revision } = useData();
  const soft = items.filter((i) => i.status === 'active' && blurred(i.images)).length;
  const [key, setKey] = useState('');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string>();
  const [leave, setLeave] = useState(false);
  const origin = location.origin;
  const refresh = async () => { const s = await attempt(() => api.state()); if (s) update(() => s); };
  return (
    <Page title="Einstellungen">
      <section className="settings">
        <a className="goto" href="#/vorlieben"><SlidersHorizontal /><span><b>Vorlieben</b><small>Wärme, Bügeln, was du gern trägst, dein Stil</small></span><ChevronRight /></a>
        <a className="goto" href="#/bilder"><Sparkles /><span><b>Bilder auffrischen</b><small>{soft ? `${soft} ${soft === 1 ? 'Bild wirkt' : 'Bilder wirken'} unscharf` : 'Unscharfe Bilder von der KI neu erzeugen lassen'}</small></span><ChevronRight /></a>
        {user.admin && !DEMO && <a className="goto" href="#/personen"><Users /><span><b>Personen</b><small>Familie und Freunde einladen, Konten verwalten</small></span><ChevronRight /></a>}
        <PlaceField key={settings.place?.name} label="Dein Ort" value={settings.place?.name.split(',')[0] ?? ''} hint="Für die Wettervorhersage auf der Startseite." onPick={(place) => saveSettings({ place })} />
      </section>
      <section className="settings">
        <h2>KI-Zugang</h2>
        <p>{ai.ready ? 'Eingerichtet. Neue Fotos werden genauer beschrieben, und du kannst Frontalansichten erzeugen.' : 'Freistellen und Erkennen laufen auf deinem Server, ganz ohne Schlüssel. Mit einem Schlüssel von OpenCode kommen genauere Beschreibungen und saubere Frontalansichten dazu.'}</p>
        <form className="linkform" onSubmit={async (e) => { e.preventDefault(); if ((await attempt(() => api.aiKey(key))) !== undefined) { setKey(''); toast('Schlüssel gespeichert'); void refresh(); } }}>
          <input type="password" autoComplete="off" aria-label="OpenCode-Schlüssel" placeholder={ai.own ? 'Schlüssel ersetzen' : 'OpenCode-Schlüssel'} value={key} onChange={(e) => setKey(e.target.value)} />
          <Button type="submit" disabled={key.trim().length < 10}>Speichern</Button>
          {ai.own && <Button kind="quiet" icon={<Trash2 />} aria-label="Schlüssel entfernen" onClick={async () => { if ((await attempt(() => api.aiKey(null))) !== undefined) void refresh(); }} />}
        </form>
        <Toggle label="Neue Fotos automatisch beschreiben lassen" hint="Kostet weniger als einen Cent pro Foto. Das Foto geht dafür an den KI-Anbieter." checked={settings.autoDescribe} onChange={(autoDescribe) => saveSettings({ autoDescribe })} />
        <p className="hint">Eine Frontalansicht kostet etwa 3,4 US-Cent und entsteht nur auf Knopfdruck. Den Schlüssel bekommst du auf opencode.ai unter Console.</p>
      </section>
      <section className="settings">
        <h2>Zugang für andere Programme</h2>
        <p>Damit können Claude Code, Codex oder ein iPhone-Kurzbefehl Teile in deinen Schrank legen.</p>
        <form className="linkform" onSubmit={async (e) => { e.preventDefault(); const t = await attempt(() => api.addToken(label)); if (t) { setFresh(t.token); setLabel(''); void refresh(); } }}>
          <input aria-label="Name des Zugangs" placeholder="Wofür? Zum Beispiel Codex" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
          <Button type="submit" disabled={!label.trim()}>Zugang anlegen</Button>
        </form>
        {fresh && <div className="token"><p>Kopier den Zugang jetzt, er wird nur einmal angezeigt.</p><code>{fresh}</code><Button icon={<Copy />} onClick={() => navigator.clipboard.writeText(fresh).then(() => toast('Kopiert'), () => toast('Kopieren geht hier nicht, markier den Text von Hand.'))}>Kopieren</Button><p className="hint">MCP-Adresse: {origin}/mcp</p></div>}
        <ul className="tokens">{tokens.map((t) => <li key={t.id}><span>{t.label}<small>{t.lastUsedAt ? `zuletzt am ${new Date(t.lastUsedAt).toLocaleDateString('de-DE')}` : 'noch nicht benutzt'}</small></span><Button kind="quiet" icon={<Trash2 />} aria-label={`${t.label} sperren`} onClick={async () => { if ((await attempt(() => api.removeToken(t.id))) !== undefined) void refresh(); }} /></li>)}</ul>
      </section>
      {!DEMO && <section className="settings"><h2>Konto</h2><p>Angemeldet als {user.name}.</p><PasswordForm /><Button kind="quiet" icon={<LogOut />} onClick={async () => { await attempt(() => api.logout()); void load(); }}>Abmelden</Button>
        {!user.admin && <Button kind="quiet" icon={<Trash2 />} onClick={() => setLeave(true)}>Konto löschen</Button>}{leave && <DeleteAccount onClose={() => setLeave(false)} />}</section>}
      <p className="hint">Zwirn {revision.slice(0, 7)}</p>
    </Page>
  );
}

export function PasswordForm({ first }: { first?: boolean }) {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if ((await attempt(() => api.password(old, next))) !== undefined) { setOld(''); setNext(''); toast('Neues Passwort gespeichert'); void load(); } }}>
      <Field label={first ? 'Einmalpasswort' : 'Bisheriges Passwort'}>{(id) => <input id={id} type="password" autoComplete="current-password" required value={old} onChange={(e) => setOld(e.target.value)} />}</Field>
      <Field label="Neues Passwort" hint="Mindestens 10 Zeichen">{(id) => <input id={id} type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />}</Field>
      <Button type="submit" kind={first ? 'primary' : 'plain'}>Passwort ändern</Button>
    </form>
  );
}
