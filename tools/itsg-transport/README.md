# §302-Testdateipaare auf Hetzner

Der Dienst signiert bestehende Testexporte, verschlüsselt sie für eine fest
konfigurierte Annahmestelle und liefert je Nutzdatei eine passende .AUF im ZIP.
Der Browser sendet lediglich Export-ID und das vorhandene Supabase-Zugriffstoken.
Die Funktion manage-dta302 prüft Anmeldung und Geschäftsbereich und liest den
gespeicherten Testexport. Der Dienst hat keinen Supabase-Service-Role-Key und
versendet keine Dateien.

## Dateien außerhalb des Repositories bereitstellen

In einem separaten, nur für den Betriebsbenutzer zugänglichen Verzeichnis
(zum Beispiel /var/lib/tariq-itsg, Verzeichnismodus 0700, Dateien 0600):

- sender.p7c — ITSG-Zertifikatsantwort, binäres PKCS#7.
- PRIVATE-KEY.encrypted.pem — der dazugehörige verschlüsselte private Schlüssel.
- key-passphrase — eine Zeile mit dem Entsperrpasswort. Erst bei der
  Inbetriebnahme über das Terminal anlegen. Die Datei ermöglicht den
  unbeaufsichtigten Betrieb und muss entsprechend geschützt bleiben.
- recipient.pem — das anhand der Kostenträgerdatei zugeordnete und geprüfte
  öffentliche Empfängerzertifikat aus der ITSG-Annahmeliste.
- transport.json — Felder senderIk, recipientIk (Entschlüsselungsstelle),
  recipientPhysicalIk (physische Annahmestelle), recipientFingerprint
  (bestätigter SHA-256-Zertifikatsfingerabdruck, 64 Hex-Zeichen ohne
  Doppelpunkte), supabaseUrl und supabasePublishableKey.

Vor Inbetriebnahme Empfänger-IK und physische Annahmestelle aus der gültigen
Kostenträgerdatei prüfen. Das Empfängerzertifikat aus der offiziellen ITSG-Liste
anhand der Entschlüsselungs-IK auswählen und Gültigkeit, Zertifizierungspfad
und Sperrstatus prüfen. Der Dienst prüft den konfigurierten Fingerabdruck und das
Gültigkeitsfenster, lädt und aktualisiert aber keine Annahme- oder Sperrliste.

## Inbetriebnahme

Das Image aus dem Repository mit
`docker build -f tools/itsg-transport/Dockerfile -t tariq-itsg-transport .` bauen.
Auf dem gemeinsamen Caddy-Netz starten, ohne Host-Port zu veröffentlichen.
Den Dienst als Nicht-root-Benutzer mit Zugriff auf das Schlüsselverzeichnis
betreiben und das Verzeichnis read-only nach /run/itsg mounten. In Caddy
/api/itsg/test/* innerhalb des VPN-geschützten Fahrdienst-Blocks vor dem
Frontend an tariq-itsg-transport:8080 weiterleiten.

Das Frontend mit VITE_ITSG_TRANSPORT=1 bauen. Im Exportverlauf ist dann der
zusätzliche Download verfügbar. Vor der Freigabe die Sperrseite von außen,
Zugriff im VPN, eine abgewiesene Anfrage ohne Token und den Download eines
autorisierten Testexports prüfen. Anschließend das Dateipaar nach Absprache
mit der Annahmestelle separat einreichen.

`node scripts/check-kks-transport.mjs` prüft die Dateierstellung mit
synthetischen Zertifikaten und bytegenauer Wiederherstellung der Nutzdaten.

## Zusätzliche Annahmestelle für DAK-Fahrkosten

Die bestehende AOK-Konfiguration bleibt bestehen. Für beide DAK-Vertragsarten
wird Emmendingen mit logischem und physischem IK 107436557 verwendet.
Das öffentlich bereitgestellte, geprüfte Empfängerzertifikat wird als
`recipient-107436557.pem` im selben Verzeichnis hinterlegt. In
`transport.json` unter `recipients` ergänzen:

```json
[
  {
    "recipientIk": "107436557",
    "recipientPhysicalIk": "107436557",
    "recipientFingerprint": "<bestätigter SHA-256-Fingerabdruck ohne Doppelpunkte>"
  }
]
```

Der Dienst wählt den Empfänger anhand des UNB-Segments aus dem gespeicherten
Testexport. Danach das Transport-Image neu bauen und den Transportdienst mit
derselben verschlüsselten Absenderidentität und demselben VPN-Zugriff starten.

### Interner IONOS-Mailtest

Hinterlege das Passwort von `abrechnung@taxi5599.de` als Datei auf dem Host.
Binde die Datei schreibgeschützt in den ITSG-Container ein. Sie muss für den
Containerbenutzer lesbar sein. Setze `ITSG_MAIL_PASSWORD_FILE` im Container
auf den Pfad dieser Datei. Baue das ITSG-Image und das Frontend neu.

Unter **Versand & Rückmeldungen** eine Krankenkasse mit einem gespeicherten
Testexport auswählen. **Interne Testmail senden** sendet ausschließlich an
das eigene Postfach. Der Betreff lautet `600637496`. Die zwei Musteranhänge
sind unabhängig vom Inhalt des gespeicherten Exports. **Posteingang prüfen**
sucht schreibgeschützt nach der internen Nachricht zu dieser Exportreferenz.

Die vorhandene VPN-Route für `/api/itsg/test/*` muss auch die beiden
Unterpfade `mail-test` und `mail-status` weiterleiten.

### Geschützte Ablage der Testdateipaare

Auf dem Host ein eigenes, privates Datenverzeichnis anlegen, zum Beispiel
`sudo install -d -m 0700 -o 1000 -g 1000 /var/lib/tariq-itsg-deliveries`.
Das Verzeichnis beschreibbar nach `/var/lib/itsg-deliveries` in den
ITSG-Container mounten und `ITSG_STORAGE_DIRECTORY=/var/lib/itsg-deliveries`
setzen. Das Verzeichnis liegt außerhalb des Webroots. Das Zertifikatsverzeichnis
bleibt ein separater, schreibgeschützter Mount.

**Geschützt ablegen** erzeugt die Nutzdatei und die .AUF-Datei im Ordner
`<Empfänger-IK>/<Export-ID>/`. Die Ablage enthält ausschließlich signierte,
verschlüsselte Nutzdaten, den standardmäßig unverschlüsselten Auftragssatz
und Prüfsummen. Ein erneuter Abruf nutzt dieselben Bytes. Der Abruf setzt
die bestehende Exportberechtigung voraus. Die Ablage löst keinen Versand aus.

Der ausdrücklich bestätigte Testversand wird mit `ITSG_TEST_SEND=1`
für AOK Hessen und DAK freigeschaltet. Er verlangt genau ein Dateipaar,
archiviert es vor SMTP und nutzt den Betreff `600637496`. Die Zustände
nach SMTP werden im Exportordner gespeichert. Bei einem unklaren
Versandstatus ist eine Prüfung erforderlich. Der Dienst wiederholt diese
Lieferung nicht automatisch.

### Echtlieferungen für offene Originalrechnungen

Die Migration für Echtlieferungen vor der neuen Edge Function einspielen.
Die Freigabe `ITSG_REAL_EXPORT=1` an der Edge Function und
`ITSG_REAL_SEND=1` für den ITSG-Container setzen. Die Einstellungen
standardmäßig deaktiviert lassen. Den ITSG-Container erst aktivieren,
wenn die Annahmestellen-Zertifikate geprüft und eingerichtet sind. Vor einer
neuen Echtlieferung prüft die App die hinterlegte Kassenroute, das
physische Empfänger-IK und das Empfängerzertifikat.

| Kasse | Kostenträger-IK | Empfänger-IK |
|---|---|---|
| AOK Hessen | 105313145 | 105810615 |
| BARMER | 104940005 | 104940005 |
| DAK | 105830016 | 107436557 |
| hkk | 103170002 | 107436557 |
| TK | 101575519 | 661430035 |
| HEK | 101570104 | 661430035 |
| KKH | 102171012 | 104593971 |

Die Administration legt genau eine bestehende offene Originalrechnung
als Echtlieferung an. Der Mailversand erfolgt erst nach einer zweiten,
ausdrücklichen Bestätigung an die Datenannahmestelle.
