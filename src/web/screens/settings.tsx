import { useState } from 'react';
import { Copy, LogOut, Trash2 } from 'lucide-react';
import type { StyleTag } from '../../style/catalog.ts';
import { PlaceField } from '../place.tsx';
import { api, attempt, DEMO, load, toast, update, useData } from '../state.ts';
import { Button, Chips, Field, Page, Toggle } from '../ui.tsx';

const STYLES: { id: StyleTag; label: string }[] = [{ id: 'casual', label: 'Casual' }, { id: 'smart', label: 'Smart Casual' }, { id: 'business', label: 'Business' }, { id: 'sport', label: 'Sportlich' }];

export function Settings() {
  const { settings, ai, tokens, user, revision } = useData();
  const save = async (p: Parameters<typeof api.settings>[0]) => { const s = await attempt(() => api.settings(p)); if (s) update(() => ({ settings: s })); };
  const [key, setKey] = useState('');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string>();
  const origin = location.origin;
  const refresh = async () => { const s = await attempt(() => api.state()); if (s) update(() => s); };
  return (
    <Page title="Einstellungen">
      <section className="settings">
        <h2>Dein Stil</h2>
        <Chips multi label="Dein Stil" value={settings.styles} onChange={(s) => save({ styles: settings.styles.includes(s) ? settings.styles.filter((x) => x !== s) : [...settings.styles, s] })} options={STYLES} />
        <p className="hint">Bestimmt, welche Vorschläge und Kaufideen zuerst kommen.</p>
        <PlaceField key={settings.place?.name} label="Dein Ort" value={settings.place?.name.split(',')[0] ?? ''} hint="Für die Wettervorhersage auf der Startseite." onPick={(place) => save({ place })} />
      </section>
      <section className="settings">
        <h2>KI-Zugang</h2>
        <p>{ai.ready ? 'Eingerichtet. Neue Fotos werden genauer beschrieben, und du kannst Frontalansichten erzeugen.' : 'Freistellen und Erkennen laufen auf deinem Server, ganz ohne Schlüssel. Mit einem Schlüssel von OpenCode kommen genauere Beschreibungen und saubere Frontalansichten dazu.'}</p>
        <form className="linkform" onSubmit={async (e) => { e.preventDefault(); if ((await attempt(() => api.aiKey(key))) !== undefined) { setKey(''); toast('Schlüssel gespeichert'); void refresh(); } }}>
          <input type="password" autoComplete="off" aria-label="OpenCode-Schlüssel" placeholder={ai.own ? 'Schlüssel ersetzen' : 'OpenCode-Schlüssel'} value={key} onChange={(e) => setKey(e.target.value)} />
          <Button type="submit" disabled={key.trim().length < 10}>Speichern</Button>
          {ai.own && <Button kind="quiet" icon={<Trash2 />} aria-label="Schlüssel entfernen" onClick={async () => { if ((await attempt(() => api.aiKey(null))) !== undefined) void refresh(); }} />}
        </form>
        <Toggle label="Neue Fotos automatisch beschreiben lassen" hint="Kostet weniger als einen Cent pro Foto. Das Foto geht dafür an den KI-Anbieter." checked={settings.autoDescribe} onChange={(autoDescribe) => save({ autoDescribe })} />
        <p className="hint">Eine Frontalansicht kostet etwa vier Cent und entsteht nur auf Knopfdruck. Den Schlüssel bekommst du auf opencode.ai unter Console.</p>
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
      {!DEMO && <section className="settings"><h2>Konto</h2><p>Angemeldet als {user.name}.</p><PasswordForm /><Button kind="quiet" icon={<LogOut />} onClick={async () => { await attempt(() => api.logout()); void load(); }}>Abmelden</Button></section>}
      <p className="hint">Stilkompass {revision.slice(0, 7)}</p>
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
