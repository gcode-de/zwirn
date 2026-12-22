# AGENTS.md

- Code und Kommentare auf Englisch, alles Sichtbare und die Doku auf Deutsch.
- Kleinste vollständige Lösung. Keine Abhängigkeit für ein paar Zeilen, keine Schicht ohne zweiten Nutzer.
- `src/style` bleibt frei von DOM, Node und Netz: Browser, Worker und Server benutzen denselben Code.
- Importe mit `.ts`-Endung, nur löschbare Typsyntax (Node führt TypeScript direkt aus).
- Eine neue Stilregel gehört in `RULES` in `src/style/score.ts`. Dazu ein Beispiel in `tests/style.test.ts`, das ohne sie scheitert.
- Migrationen nur anhängen, nie ändern. Jede fachliche Tabelle hat `user_id`, jede Abfrage filtert danach.
- Alles von außen läuft durch die Prüfungen in `src/shared.ts`. Links nur über `src/server/fetch-safe.ts` laden.
- Fotos, Schlüssel, Datenbanken nie ins Repo. Demo-Bilder nur mit freier Lizenz.
- Vor UI-Änderungen `DESIGN.md` lesen. Danach auf 390 px und 1440 px ansehen.
- Vor jedem Commit: `pnpm check`.
