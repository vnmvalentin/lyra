# Lyra

Lyra ist ein Desktop-Player für YouTube Music mit eigenem Aussehen, gebaut auf
[Pear Desktop](https://github.com/pear-devs/pear-desktop). Die Musik kommt weiter von YouTube Music und deinem
Konto dort – Lyra ist das Fenster darum: aufgeräumte Oberfläche, Steuerung von außen und gemeinsames Hören.

![Lyra, Startseite](web/screenshot.png)

[English summary below](#english)

## Download

**Windows 10/11 (64 Bit):** unter [Releases](https://github.com/vnmvalentin/lyra/releases/latest) die Datei
`Lyra-Web-Setup-….exe` laden und starten. Das ist ein kleiner Web-Installer, der den Rest beim Installieren
nachlädt.

Für macOS und Linux gibt es noch keine fertigen Pakete; dort lässt sich Lyra [selbst bauen](#selbst-bauen),
getestet ist aber nur Windows.

Wer vorher Pear Desktop benutzt hat: Lyra übernimmt beim ersten Start dessen Einstellungen und die Anmeldung.
Beide Programme nutzen denselben Port für die Fernsteuerung (26538), also nicht gleichzeitig laufen lassen.

## Was Lyra anders macht

- **Eigenes Aussehen:** Suche oben in der Mitte, Zurück und Vor neben „Start“, Mediathek mit deinen Playlists
  links, Wiedergabeleiste unten in der Farbe des Covers. Playlists und Alben haben einen eigenen Kopf mit Cover,
  Angaben und allen Knöpfen in einer Reihe. Sieben Akzentfarben und optional Tabs für geöffnete Seiten unter
  *Einstellungen → Aussehen*.
- **Zusammen hören:** Eine Sitzung starten, die ID weitergeben, und alle hören dasselbe Lied an derselben Stelle.
  Der Host legt fest, ob Gäste nur zuhören, Lieder hinzufügen oder mitsteuern dürfen. Die Verbindung läuft über
  einen eigenen Vermittlungsserver; die Teilnehmer sehen einander die IP-Adresse nicht.
- **Stream Deck:** Die Erweiterung „Stream Deck“ richtet zehn Tasten in der Elgato-Software ein: Wiedergabe/Pause,
  nächstes und vorheriges Lied, lauter, leiser, stumm, Gefällt mir, Zufall, Wiederholen und das Cover des
  laufenden Lieds. Die Tasten zeigen den Zustand aus Lyra.
- **Fernsteuerung (API-Server):** dieselbe Schnittstelle wie Pear Desktop (`/api/v1`, Port 26538). Alles, was mit
  Pear Desktop spricht, läuft auch mit Lyra – zum Beispiel mein
  [Song-Request-Bot für Twitch](https://vnmvalentin.de/tutorial/ytm-bot).
- **Befehlspalette:** Strg+K öffnet ein Eingabefeld, das Wiedergabe, Seiten, Playlists und alle Menüpunkte findet.
- **Hörstatistik:** zeichnet nur auf deinem Rechner auf, was du wie lange hörst, und zeigt Hörzeit,
  Lieblingslieder und Lieblingskünstler.
- **In der Playlist:** „Teilen“ und „Aus Playlist entfernen“ direkt in der Zeile, „Zu Playlist hinzufügen“ in der
  Warteschlange, eigenes Bild für Playlists.

## Erweiterungen

Ein- und ausschalten im Menü *Erweiterungen*:

| Erweiterung | Wozu |
|---|---|
| API-Server | Fernsteuerung für andere Programme (Bot, Stream Deck) |
| Stream Deck | Tasten für das Elgato Stream Deck |
| Music Together | Zusammen hören |
| Befehlspalette | Strg+K |
| Hörstatistik | Hörzeit, Lieblingslieder, Lieblingskünstler |
| Synchronisierte Texte | Liedtexte, die mitlaufen |
| Equalizer, Audio-Komprimierer | Klang anpassen |
| Übergang | Lieder ineinander überblenden |
| Genaue Lautstärke, Exponentielle Lautstärke | feinere Lautstärke, auch per Mausrad und Tastenkürzel |
| Benutzerdefiniertes Ausgabegerät | Ton auf ein bestimmtes Gerät legen |
| Abkürzungen | globale Tastenkürzel für die Wiedergabe |
| Mediensteuerung in der Taskleiste | Knöpfe in der Windows-Taskleiste |
| Discords Aktivitätsstatus | zeigt in Discord, was du hörst |
| Downloader | Lied als Datei speichern |
| Deaktiviere automatisches Abspielen | startet pausiert |
| Überspringe Lieder, die dir nicht gefallen | überspringt Lieder mit „Mag ich nicht“ |
| Leistungs-Verbesserung | weniger Last im Leerlauf |

## Selbst bauen

Voraussetzungen: [Node.js](https://nodejs.org) ab Version 22 und [pnpm](https://pnpm.io).

```bash
git clone https://github.com/vnmvalentin/lyra
cd lyra
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Installer für Windows: `pnpm dist:win:x64` (Ergebnis im Ordner `pack`).

## Herkunft und Lizenz

Lyra ist eine Abspaltung von [Pear Desktop](https://github.com/pear-devs/pear-desktop) (früher „YouTube Music
Desktop App“ von th-ch und vielen Mitwirkenden) und steht wie das Original unter der [MIT-Lizenz](license). Die
vollständige Geschichte des Originals ist in diesem Repository erhalten.

## Hinweis

Lyra ist ein privates Projekt und steht in keiner Verbindung zu Google LLC oder YouTube und wird von ihnen weder
unterstützt noch geprüft. „Google“, „YouTube“ und „YouTube Music“ sind Marken ihrer Inhaber und werden hier nur
genannt, um zu sagen, womit das Programm arbeitet. Die Nutzung geschieht auf eigene Verantwortung; es gelten die
Nutzungsbedingungen von YouTube.

---

## English

Lyra is a desktop player for YouTube Music with a look of its own, built on
[Pear Desktop](https://github.com/pear-devs/pear-desktop). The music still comes from YouTube Music and your
account there.

- **Download (Windows 10/11, 64-bit):** get `Lyra-Web-Setup-….exe` from
  [Releases](https://github.com/vnmvalentin/lyra/releases/latest). It is a small web installer that downloads the
  rest during setup. There are no packages for macOS or Linux yet; only Windows is tested.
- **Own look:** search at the top, back and forward next to “Home”, your playlists on the left, a player bar in
  the colour of the cover, a card as the head of playlists and albums, seven accent colours.
- **Listen together:** start a session, share the ID, and everyone hears the same song at the same position. It
  runs through its own relay server, so participants do not see each other's IP address.
- **Stream Deck:** ten keys for the Elgato Stream Deck that show the state of the player.
- **Remote control:** the same API as Pear Desktop (`/api/v1`, port 26538), so tools made for Pear Desktop work
  with Lyra, such as my [song request bot for Twitch](https://vnmvalentin.de/tutorial/ytm-bot).
- **Also:** command palette (Ctrl+K), listening statistics kept on your computer, synced lyrics, equalizer,
  crossfade, global shortcuts.

The app is available in German and English, plus the languages of Pear Desktop for everything inherited from it.
Coming from Pear Desktop, Lyra takes over its settings and sign-in on first start. Do not run both at once: they
use the same port.

Lyra is a fork of Pear Desktop and, like the original, licensed under [MIT](license). It is not affiliated with,
endorsed by or connected to Google LLC or YouTube.
