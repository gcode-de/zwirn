// Accounts: the page behind an invitation link, and the list for the person in charge.
import { useEffect, useState } from 'react';
import { ArrowLeft, Copy, KeyRound, Share2, Trash2 } from 'lucide-react';
import type { Account, Fashion, Invite, InviteInfo } from '../../shared.ts';
import { FASHION } from '../../shared.ts';
import { api, attempt, go, goBack, load, toast, useData, useUi } from '../state.ts';
import { Button, Chips, Dialog, Field, Page } from '../ui.tsx';

export function Join({ token }: { token: string }) {
  const { data } = useUi();
  const [info, setInfo] = useState<InviteInfo>();
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [fashion, setFashion] = useState<Fashion>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.invite(token).then(setInfo, (e) => setError((e as Error).message)); }, [token]);
  const reset = !!info?.name;
  const logo = <img src="./icon.svg" alt="" width="56" height="56" />;
  if (!info) return <main className="gate" aria-busy={!error}>{logo}{error && <><h1>Link abgelaufen</h1><p role="alert">{error}</p><a className="btn btn-plain" href="#/heute">Zur Anmeldung</a></>}</main>;
  return (
    <main className="gate">
      {logo}
      <h1>{reset ? `Hallo ${info.name}` : 'Willkommen bei Zwirn'}</h1>
      <p>{reset ? 'Vergib hier dein neues Passwort.' : `${info.host} lädt dich ein. Fotografier deine Kleidung, und Zwirn stellt dir daraus Outfits zusammen.`}</p>
      {data && data.user.name !== info.name && <p className="hint">Du bist gerade als {data.user.name} angemeldet und wechselst dann in das andere Konto.</p>}
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError('');
        try { await api.join(token, { password, ...(!reset && { name, fashion }) }); go('heute'); await load(); } catch (x) { setError((x as Error).message); }
        setBusy(false);
      }}>
        {!reset && <Field label="Dein Name" hint="Damit meldest du dich an.">{(id) => <input id={id} autoComplete="username" autoCapitalize="none" required minLength={2} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />}</Field>}
        {reset && <input className="sr" type="text" autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" value={info.name} />}
        <Field label={reset ? 'Neues Passwort' : 'Passwort'} hint="Mindestens 10 Zeichen">{(id) => <input id={id} type="password" autoComplete="new-password" required minLength={10} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {!reset && <div className="field"><span className="label">Was hängt in deinem Schrank?</span><Chips multi label="Was hängt in deinem Schrank?" value={fashion} onChange={setFashion} options={Object.entries(FASHION).map(([id, label]) => ({ id: id as Fashion, label }))} /></div>}
        {error && <p className="problem" role="alert">{error}</p>}
        <Button type="submit" kind="primary" className="btn-big" disabled={busy || (!reset && !fashion)}>{reset ? 'Passwort speichern' : 'Konto anlegen'}</Button>
        {!reset && <p className="hint">In der App siehst nur du deinen Schrank. Deine Fotos liegen auf dem Server von {info.host}. Wer ihn betreibt, kann technisch darauf zugreifen. {info.sharedAi ? 'Neue Fotos gehen zur Beschreibung an einen KI-Anbieter, das kannst du in den Einstellungen abschalten.' : 'An einen KI-Anbieter gehen sie nur, wenn du selbst einen KI-Zugang einträgst.'}</p>}
      </form>
    </main>
  );
}

const day = (s: string) => new Date(s).toLocaleDateString('de-DE');

export function People() {
  const { user } = useData();
  const [list, setList] = useState<{ users: Account[]; invites: Invite[] }>();
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<{ link: string; text: string }>();
  const [ask, setAsk] = useState<Account>();
  const refresh = async () => { const r = await attempt(() => api.accounts()); if (r) setList(r); };
  useEffect(() => { if (user.admin) void refresh(); }, []);
  const show = (token: string, text: string) => { setFresh({ link: `${location.origin}${location.pathname}#/einladung/${token}`, text }); void refresh(); };
  const copy = () => fresh && navigator.clipboard.writeText(fresh.link).then(() => toast('Link kopiert'), () => toast('Kopieren geht hier nicht, markier den Link von Hand.'));
  if (!user.admin) return <Page title="Personen"><p>Diese Seite gibt es nur für die Person, die Zwirn verwaltet.</p></Page>;
  return (
    <Page title="Personen" actions={<Button kind="quiet" icon={<ArrowLeft />} aria-label="Zurück" className="back" onClick={() => goBack('einstellungen')} />}>
      <p className="lead">Jeder hat seinen eigenen Schrank. In der App sieht niemand die Teile der anderen, auch du nicht.</p>
      <section className="settings">
        <h2>Jemanden einladen</h2>
        <form className="linkform" onSubmit={async (e) => { e.preventDefault(); const r = await attempt(() => api.addInvite(label)); if (r) { setLabel(''); show(r.token, `Einladung für ${label.trim()}. Gilt 14 Tage und für ein Konto.`); } }}>
          <input aria-label="Für wen?" placeholder="Für wen? Zum Beispiel Anna" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
          <Button type="submit" disabled={!label.trim()}>Link erstellen</Button>
        </form>
        {fresh && <div className="token" role="status">
          <p>{fresh.text} Der Link wird nur jetzt angezeigt.</p><code>{fresh.link}</code>
          <div className="row">
            {'share' in navigator && <Button kind="primary" icon={<Share2 />} onClick={() => navigator.share({ title: 'Zwirn', url: fresh.link }).catch(() => { /* closed again */ })}>Teilen</Button>}
            <Button icon={<Copy />} onClick={copy}>Kopieren</Button>
          </div>
        </div>}
        {!!list?.invites.length && <ul className="tokens" aria-label="Offene Links">{list.invites.map((i) => <li key={i.id}><span>{i.reset ? `Neues Passwort für ${i.label}` : i.label}<small>offen bis {day(i.expiresAt)}</small></span><Button kind="quiet" icon={<Trash2 />} aria-label={`Link für ${i.label} löschen`} onClick={async () => { if ((await attempt(() => api.removeInvite(i.id))) !== undefined) { setFresh(undefined); void refresh(); } }} /></li>)}</ul>}
      </section>
      <section className="settings">
        <h2>Konten</h2>
        <ul className="tokens">{list?.users.map((u) => <li key={u.id}>
          <span>{u.name}<small>{u.items} {u.items === 1 ? 'Teil' : 'Teile'}, seit {day(u.createdAt)}{u.admin && ', verwaltet Zwirn'}</small></span>
          {!u.admin && <span className="tokens-do">
            <Button kind="quiet" icon={<KeyRound />} aria-label={`Neues Passwort für ${u.name}`} onClick={async () => { const r = await attempt(() => api.resetLink(u.id)); if (r) { show(r.token, `Damit vergibt ${u.name} ein neues Passwort. Gilt 2 Tage.`); scrollTo({ top: 0 }); } }} />
            <Button kind="quiet" icon={<Trash2 />} aria-label={`Konto von ${u.name} löschen`} onClick={() => setAsk(u)} />
          </span>}
        </li>)}</ul>
        <p className="hint">Mit dem Schlüssel schickst du jemandem einen Link für ein neues Passwort. Das alte gilt, bis der Link benutzt wird.</p>
      </section>
      {ask && <Dialog title={`Konto von ${ask.name} löschen?`} onClose={() => setAsk(undefined)}>
        <p>Der ganze Schrank mit Bildern, Outfits und Reisen verschwindet. Das lässt sich nicht rückgängig machen.</p>
        <div className="row row-end"><Button onClick={() => setAsk(undefined)}>Behalten</Button><Button kind="danger" onClick={async () => { const u = ask; if ((await attempt(() => api.removeUser(u.id))) !== undefined) { setAsk(undefined); toast(`Konto von ${u.name} gelöscht`); void refresh(); } }}>Löschen</Button></div>
      </Dialog>}
    </Page>
  );
}

export function DeleteAccount({ onClose }: { onClose: () => void }) {
  const { user } = useData();
  const [password, setPassword] = useState('');
  return (
    <Dialog title="Dein Konto löschen?" onClose={onClose}>
      <p>Dein ganzer Schrank mit Bildern, Outfits und Reisen verschwindet sofort. Das lässt sich nicht rückgängig machen.</p>
      <form onSubmit={async (e) => { e.preventDefault(); if ((await attempt(() => api.deleteAccount(password))) !== undefined) { toast('Dein Konto ist gelöscht'); void load(); } }}>
        <input className="sr" type="text" autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" value={user.name} />
        <Field label="Passwort zur Bestätigung">{(id) => <input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <div className="row row-end"><Button onClick={onClose}>Behalten</Button><Button type="submit" kind="danger" disabled={!password}>Konto löschen</Button></div>
      </form>
    </Dialog>
  );
}
