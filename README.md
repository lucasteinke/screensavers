# Bildschirmschoner: Rohre, Labyrinth, Aquarium, Vogelgarten

Vier 3D-Szenen als macOS-Bildschirmschoner und als Live-Hintergrund für KDE Plasma 6. Echtes 3D mit [three.js](https://threejs.org), HD-Texturen mit Relief, HDRIs und fotogescannte Modelle von [Poly Haven](https://polyhaven.com), Tiere als freigestellte Fotos von Wikimedia Commons. Läuft offline.

**Live-Vorschau:** `https://<konto>.github.io/<repo>/#scene=maze` (auch `pipes`, `aquarium`, `aviary`). Die Adresse gilt, sobald GitHub Pages eingeschaltet ist, siehe [Live-Vorschau](#live-vorschau).

| Szene | Was passiert | Optionen |
|---|---|---|
| Rohre (`pipes`) | Glänzende, lackierte Metallrohre wachsen durch den Raum | – |
| Labyrinth (`maze`) | Gang bis zur goldenen Kugel, dann neues Level in der nächsten Umgebung: Kerker mit Fackeln, Waldruine, staubige Wüstenstadt, Kristallhöhle. Räume mit Säulen, Tore, Treppen, Bach mit Brücken, Teich, gescannte Felsen, Pflanzen und Requisiten, Schmutz. `&theme=0..3` legt die erste Umgebung fest | – |
| Aquarium (`aquarium`) | Riff mit Tangwald, leuchtenden Pflanzen, Lichtstrahlen und Schwebeteilchen. Goldfisch, Clownfisch, Neonsalmler, Skalar, Kugelfisch, Aal | Fische, Anzahl |
| Vogelgarten (`aviary`) | Vögel frei in einem Garten: Spatz, Grünspecht, Blaumeise, Rotkehlchen, Amsel, Wellensittich, Flamingo, Ara, Tukan, Pfau, Kakadu. Sie hüpfen, picken und fliegen | Vögel, Anzahl |

## Ohne Installation ansehen

Braucht [Go](https://go.dev) und [go-task](https://taskfile.dev).

```sh
task run -- maze      # lädt beim ersten Mal ~350 MB Assets, öffnet dann den Browser
```

Tasten im Browser:

| Taste | Wirkung |
|---|---|
| `i` | Bildrate, Dreiecke und Zeichenaufrufe ein-/ausblenden |
| `f` | Vollbild ein/aus |
| `1` `2` `3` `6` `7` `9` | auf 15 / 24 / 30 / 60 / 75 / 90 Bilder pro Sekunde begrenzen |
| `0` | Begrenzung aufheben |

Dasselbe über die Adresse: `&fps=1`, `&cap=30`. Optionen der Tierszenen: `&species=spatz,gruenspecht&count=8`, mit `&config=1` als Dialog.

## macOS

Braucht die Xcode Command Line Tools (`swiftc`), Go und go-task (`brew install go go-task`).

```sh
task install          # baut und kopiert nach ~/Library/Screen Savers
```

Dann Systemeinstellungen → Bildschirmschoner → unten bei „Andere“ auswählen. Aquarium und Vogelgarten haben „Optionen…“. Sofort starten: `open -a ScreenSaverEngine`. Entfernen: `task uninstall`.

Im installierten Schoner gehen die Tasten nicht, weil jeder Tastendruck ihn beendet.

## Linux (Fedora, KDE Plasma 6)

Plasma 6 kennt keine Bildschirmschoner mehr. Die Szenen kommen deshalb als Hintergrundbild-Plugin, das sich für den Desktop und für den Sperrbildschirm wählen lässt.

```sh
sudo dnf install golang go-task qt6-qtwebengine kf6-kpackage
go-task install       # auf Fedora heißt der Befehl go-task statt task
```

- **Live-Hintergrund:** Rechtsklick auf den Desktop → „Arbeitsfläche und Hintergrundbild einrichten“ → Hintergrundbild-Typ: Rohre, Labyrinth, Aquarium oder Vogelgarten.
- **Als Bildschirmschoner:** Systemeinstellungen → Bildschirmsperre → Erscheinungsbild einrichten → Hintergrundbild-Typ. Die Szene läuft dann auf dem Sperrbildschirm.

Taucht der Typ nicht auf: einmal ab- und anmelden oder `plasmashell --replace &`. Entfernen: `go-task uninstall`.

Der Hintergrund ist auf 60 Bilder pro Sekunde begrenzt. Die Auswahl der Fische und Vögel gibt es dort noch nicht (alle Arten). **Unter Linux ist das Plugin bisher ungetestet.**

## Live-Vorschau

`.github/workflows/pages.yml` baut bei jedem Push auf `main` die statische Seite (`task site`) und veröffentlicht sie über GitHub Pages. Einmalig einschalten: Settings → Pages → Source „GitHub Actions“. Lokal entspricht dem `task site`, das Ergebnis liegt in `_site/` und läuft auf jedem Webserver.

## Aufbau

| Datei | Zweck |
|---|---|
| `web/index.html` | Rahmen: Renderer, Texturen und Modelle laden, Lichtschein, Optionen-Dialog, Tasten |
| `web/pipes.js`, `maze.js`, `aquarium.js`, `aviary.js` | je eine Szene |
| `main.go`, `Taskfile.yml` | Build in Go über go-task: Assets laden, Bundles bauen, Seite und Quellenliste schreiben |
| `models.go` | wandelt die glTF-Modelle in Skripte um (über `file://` lädt nur `<script>` sicher) |
| `Saver.swift` | macOS-Hülle (WKWebView); Swift, weil macOS dafür eine ScreenSaver-Klasse verlangt |
| `cutout.swift` | stellt ein Tier auf einem Foto frei (macOS Vision); nur nötig für neue Fotos |
| `photos.tsv`, `photos/` | Tierfotos: Quelle, Urheber, Lizenz und die freigestellten Bilder |

Welche Texturen, HDRIs und Modelle eine Szene braucht, liest der Build aus ihrem Quelltext (`pbr('…')`, `'env/….jpg'`, `model: '…'`). Ein neues Foto: Zeile in `photos.tsv`, unter macOS `task assets`, das Ergebnis in `photos/` einchecken.

## Lizenz und Quellen

Code: [AGPL-3.0-or-later](LICENSE), © Luca Steinke <github@luca.steinke.pro>.

Assets: Quelle und Lizenz jeder Textur, jedes Modells und jedes Fotos stehen in [CREDITS.md](CREDITS.md) (`task credits` erzeugt die Datei neu). Texturen, HDRIs und Modelle sind CC0, die Tierfotos meist CC BY oder CC BY-SA mit Namensnennung.
