# News & Translations

Eine schlanke, grauweisse iPhone-PWA für **Nachrichten, Übersetzungen, Wetter, Immobilien und AutoScout24**. Die Oberfläche ist standardmässig **albanisch** und lässt sich in den Einstellungen auf **Deutsch** umstellen.

**Live-App:** [https://dktest18.github.io/dk-fitness-iphone/news-translations/](https://dktest18.github.io/dk-fitness-iphone/news-translations/)

**Quellcode:** Branch `feature/news-translations-app` in diesem Repository.

## Funktionen

- **News:** Bota Sot, Gazeta Express, 20 Minuten, BILD, Telegrafi, Blick sowie Livescore, Immobilien und AutoScout. Alle Meldungen erscheinen in einem Feed, sortiert nach Zeit. Quellen lassen sich ein-/ausblenden und eigene RSS-Feeds hinzufügen.
- **Artikel:** Volltext, Bilder und Videos direkt in der App. Kein Weiterleiten auf die Zeitungsseite und keine Bezahlschranke durch die App. Nicht-albanische Inhalte werden automatisch auf Albanisch übersetzt.
- **Übersetzer:** über 45 Sprachen, Standard **Deutsch → Albanisch**, automatische Spracherkennung, Verlauf, Kopieren und Vorlesen.
- **Foto-OCR:** Foto auswählen oder aufnehmen. Die Texterkennung läuft mit Tesseract direkt auf dem Gerät und übergibt den erkannten Text an den Übersetzer.
- **Wetter:** aktuelles Wetter und Vorhersage für Adligenswil, stündliche Werte und 7-Tage-Übersicht; andere Orte per Suche.
- **Immobilien:** Miete/Kauf, Region, Umkreis, Zimmer und Preis. Bilder, Details und Anbieterangaben direkt in der App.
- **AutoScout24:** Marke, Modell/Suche, Jahr, Preis, Kilometer und Treibstoff. Bilder, Fahrzeugdaten und Kontakt direkt in der App.
- **Offline:** App-Oberfläche, zuletzt geladene Nachrichten, Artikel, Wetter und Übersetzungen bleiben auf dem Telefon.
- **Privatsphäre:** keine Werbung, kein Tracking, keine Pop-ups, keine externen Links zum Verlassen der App.
- **Aktualisierung:** GitHub Actions erzeugt täglich gegen **06:00 Uhr Schweizer Zeit** neue Daten. Zusätzlich kann in der App manuell aktualisiert werden.

## Installation auf dem iPhone

1. App-Link in **Safari** öffnen.
2. Unten auf **Teilen** tippen.
3. **Zum Home-Bildschirm** wählen und mit **Hinzufügen** bestätigen.

Die App läuft danach im Vollbild und funktioniert mit den zuletzt gespeicherten Daten auch offline.

## Technik

- Reines HTML, CSS und JavaScript, ohne Framework und ohne Build-Schritt zur Laufzeit.
- PWA mit `manifest.webmanifest` und Service Worker.
- IndexedDB für Artikel, Übersetzungen, Wetter und Fahrzeugdaten; LocalStorage für Einstellungen und Verlauf.
- Sichere Darstellung: externe Artikel werden nicht als HTML ausgeführt, sondern in Text-, Bild- und Video-Blöcke zerlegt. Sämtliche dynamischen Texte werden escaped.
- Aktualisierungsskript: `scripts/update-data.mjs` (Node.js + Cheerio).

## Datenquellen und ehrliche Grenzen

- **Übersetzung:** Die App enthält keine KI-Assistenz. Für automatische Übersetzungen wird ein Online-Übersetzungsdienst verwendet. Ohne Internet funktionieren gespeicherte Übersetzungen, aber keine neuen.
- **OCR:** Tesseract.js läuft lokal im Browser. Beim ersten Laden der OCR-Komponenten und Sprachdaten ist Internet nötig.
- **Gazeta Express:** Die Seite blockiert direkte automatisierte Abrufe. Die App verwendet den Google-News-Feed und dekodiert die Originaladressen, zeigt Quelle und verfügbare Inhalte ohne Weiterleitung an.
- **Newhome.ch:** Der direkte Zugriff ist durch Cloudflare geschützt. Die Immobiliensuche verwendet deshalb die offene Flatfox-Schnittstelle. Ein täglicher Katalog deckt Adligenswil und 13 weitere Regionen ab; Region, Umkreis, Zimmer und Preis werden direkt in der App gefiltert.
- **AutoScout24:** Die Browser-Schnittstelle erlaubt keine direkte CORS-Verbindung. Ein täglicher Katalog mit aktuellen und beliebten Fahrzeugen wird serverseitig erstellt und in der App vollständig durchsuchbar gemacht.
- **Artikel:** Wo ein Verlag den Volltext technisch nicht freigibt, zeigt die App die verfügbare Zusammenfassung direkt an, ohne auf eine externe Seite weiterzuleiten.

## Entwicklung

```bash
npm install
npm run update-data   # erzeugt data/news.json und data/cars.json
```

Die Dateien können mit jedem statischen Webserver ausgeliefert werden. HTTPS ist für Service Worker und die iPhone-Installation erforderlich.

## Tägliches Update (06:00 Uhr)

Der Workflow `.github/workflows/daily-update.yml` läuft um 04:00 und 05:00 UTC und prüft die Schweizer Ortszeit. Nur der Lauf um 06:00 Uhr aktualisiert die Daten auf dem `gh-pages`-Branch. Dadurch funktionieren sowohl Sommer- als auch Winterzeit.

## Verwendete Quellen

- RSS: Gazeta Express (via Google News), Bota Sot, 20 Minuten, BILD, Telegrafi, Blick
- Livescore: ESPN Scoreboard API
- Wetter: [Open-Meteo](https://open-meteo.com/) (kein API-Schlüssel)
- Immobilien: [Flatfox](https://flatfox.ch/) Public API
- Fahrzeuge: [AutoScout24](https://www.autoscout24.ch/) API
- Übersetzung: Google Translate Endpoint mit MyMemory als Fallback
- OCR: [Tesseract.js](https://tesseract.projectnaptha.com/)