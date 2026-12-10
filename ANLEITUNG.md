# Tagesbriefing – Einrichtung

Dieser Ordner enthält alles, damit das Briefing als App auf dem Startbildschirm läuft und sich die Einstellungen zwischen Handy und PC abgleichen.

| Datei | Wofür |
|---|---|
| `index.html` | das Briefing selbst |
| `manifest.webmanifest`, `sw.js`, `icon-*.png` | machen daraus eine installierbare App |
| `worker.js` | neuer Code für deinen Cloudflare Worker (Proxy + Abgleich) |

## 1. Auf GitHub Pages veröffentlichen (einmalig, ca. 5 Minuten)

1. Auf github.com ein neues Repository anlegen, z. B. `tagesbriefing`. Sichtbarkeit: **Public** (GitHub Pages ist bei kostenlosen Konten nur für öffentliche Repositories verfügbar). Keine Schlüssel stehen in den Dateien – die liegen nur in deinem Browser bzw. Worker.
2. „Add file“ → „Upload files“: `index.html`, `manifest.webmanifest`, `sw.js` und die drei `icon-*.png` hochladen (nicht `worker.js` und nicht diese Anleitung nötig). „Commit changes“.
3. Im Repository: **Settings → Pages** → bei „Branch“ `main` und `/ (root)` wählen → **Save**.
4. Nach 1–2 Minuten ist das Briefing erreichbar unter
   `https://DEIN-GITHUB-NAME.github.io/tagesbriefing/`

Spätere Updates: neue `index.html` einfach wieder hochladen und die alte ersetzen.

## 2. Auf dem Handy als App installieren

1. Die Adresse von oben in **Chrome** öffnen.
2. Menü (⋮) → **„App installieren“** bzw. **„Zum Startbildschirm hinzufügen“**.
3. Das Briefing startet jetzt mit eigenem Symbol im Vollbild – ohne Browserleiste.

Am PC geht das genauso in Chrome oder Edge (Symbol „App installieren“ in der Adressleiste).

## 3. Abgleich zwischen den Geräten einrichten (Cloudflare)

1. **KV-Speicher anlegen:** Cloudflare → Workers & Pages → **KV** (bzw. „Workers KV“) → „Einen KV-Namespace erstellen“ → Name `briefing` → Erstellen.
2. **Mit dem Worker verbinden:** Deinen Worker öffnen → **Einstellungen → Bindungen** → „Bindung hinzufügen“ → **KV-Namespace** → Variablenname **`BRIEFING`**, Namespace `briefing` → Speichern.
3. **Schlüssel festlegen:** Worker → **Einstellungen → Variablen und Geheimnisse** → „Hinzufügen“ → Typ **Geheimnis**, Name **`SYNC_KEY`**, Wert: ein langes Passwort deiner Wahl (z. B. 20 Zeichen) → Speichern.
4. **Code ersetzen:** Worker → Code bearbeiten → alles löschen → Inhalt von `worker.js` einfügen → Bereitstellen. (Letzte Zeile muss `};` sein.)
5. **Im Briefing:** Einstellungen → „Abgleich & Übertragen“ → dasselbe Passwort als **Abgleich-Schlüssel** eintragen → **Jetzt abgleichen** → Speichern. Das auf jedem Gerät einmal machen.

Danach gilt: Was du auf einem Gerät änderst (inkl. Abfuhrkalender), ist beim nächsten Öffnen auf dem anderen Gerät da.

## Freigegebene Seiten im Worker

`www.tagesschau.de`, `www.bing.com`, `efa.vgn.de`, `dbf.finalrewind.org`, Google- und Outlook-Kalender. Für weitere Kalender oder Veranstaltungs-Feeds den Host in die Liste `ERLAUBT` aufnehmen.

## 4. Benachrichtigungen einrichten (optional)

Der Worker prüft alle 5 Minuten und meldet sich nur, wenn es zählt: Erinnerung vor dem Losfahren, Stau ab 10 Minuten, amtliche Wetterwarnungen. An freien Tagen und im Homeoffice bleibt er still.

1. **Worker aktualisieren:** In Cloudflare den Worker öffnen → *Edit code* → Inhalt durch die neue `worker.js` ersetzen → *Deploy*.
   Die bisherigen Variablen (`SYNC_KEY`, KV-Bindung `BRIEFING`) bleiben, wie sie sind. Falls du zusätzliche Seiten freigegeben hattest (z. B. Gemeinde, Feuerwehr), unter *Settings → Variables* die Variable `ERLAUBT_EXTRA` mit diesen Adressen anlegen.
2. **Zeitplan anlegen:** Worker → *Settings → Triggers → Cron Triggers → Add* → `*/5 * * * *` → speichern.
3. **Optional:** Variable `VAPID_SUB` = `mailto:deine@adresse.de` (Kontaktadresse für die Push-Dienste).
4. **Im Briefing:** Einstellungen → Übertragen → *Benachrichtigungen* → „Auf diesem Gerät einschalten“ → im Browser erlauben → „Test senden“.

Hinweise:
- Für Stau und Losfahr-Erinnerung braucht der Worker den TomTom-Key (kommt über den Abgleich mit).
- **Brave:** unter Einstellungen → Datenschutz „Google-Dienste für Push-Nachrichten verwenden“ einschalten.
- **iPhone:** nur, wenn das Briefing über „Zum Home-Bildschirm“ installiert ist.
- Kostenlos: Cloudflare erlaubt im Gratis-Tarif 100 000 Aufrufe pro Tag, der Zeitplan braucht rund 300.
