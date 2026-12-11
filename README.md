# MG Possible Lab · Diffusion und Osmose an einer Biomembran

Interaktive Lernsimulation: Diffusion permeabler und Osmose nicht-permeabler Teilchen an einer semipermeablen Biomembran - mit Teilchenkollisionen, einstellbaren Konzentrationen, Messwerten und Zeitverlauf.

## So veröffentlichst du die Simulation (ohne Vorkenntnisse)

Du brauchst nur einen kostenlosen GitHub-Account und einen Browser. Es werden keine Programme installiert und keine Befehle eingegeben.

1. **Repository anlegen:** Auf github.com „New repository“ klicken, einen beliebigen Namen wählen, **Public** auswählen, „Create repository“ klicken.
2. **Dateien hochladen:** Im neuen Repository „Add file → Upload files“ wählen. Alle Dateien und Ordner aus dem entpackten ZIP in das Fenster ziehen (die Ordner `src` und `public` gehören dazu). Dann „Commit changes“ klicken.
3. **Workflow-Datei anlegen (wichtig):** „Add file → Create new file“ wählen. Als Dateinamen genau `.github/workflows/deploy.yml` eintippen (die Schrägstriche erzeugen die Ordner). Den Inhalt der Datei `deploy-workflow-zum-kopieren.txt` einfügen und „Commit changes“ klicken. Ordner, die mit einem Punkt beginnen, werden beim Hochladen oft nicht mitgenommen – deshalb dieser Schritt. Ist die Datei schon vorhanden, ist alles in Ordnung.
4. **GitHub Pages einschalten:** „Settings → Pages → Build and deployment → Source“ auf **GitHub Actions** stellen.
5. **Warten:** Den Reiter **Actions** öffnen. Sobald der Lauf einen grünen Haken zeigt (ca. 1 bis 3 Minuten), ist die Seite online. Falls der Lauf nicht startet: „Actions → Deploy → Run workflow“ klicken.

Die Adresse lautet `https://BENUTZERNAME.github.io/REPOSITORYNAME/` und steht auch unter „Settings → Pages“.

## Fehlerhilfe

| Meldung / Beobachtung | Ursache | Lösung |
|---|---|---|
| Seite zeigt 404 | Pages-Quelle nicht auf „GitHub Actions“ gestellt | „Settings → Pages → Source“ auf **GitHub Actions** stellen, danach „Actions → Deploy → Run workflow“ |
| Workflow startet nicht | `deploy.yml` liegt nicht exakt unter `.github/workflows/`, oder der Branch heißt anders als `main`/`master` | Datei neu anlegen (Schritt 3), Schreibweise prüfen |
| Roter Haken beim Schritt „Build“ | Fehler im Programmcode | Lauf öffnen, Fehlermeldung kopieren und an die KI zurückgeben |
| Gelbe Warnung bei „Typprüfung“ oder „Tests“ | Kleiner Fehler, der die Veröffentlichung nicht verhindert | Seite wird trotzdem veröffentlicht; Hinweis an die KI weitergeben |
| „Resource not accessible by integration“ oder 403 | Pages-Quelle nicht umgestellt, oder das Repository ist privat | „Public“ wählen (oder passenden GitHub-Plan prüfen) und Schritt 4 ausführen |
| Leere weiße Seite | Alte Version im Browser-Zwischenspeicher | Strg + F5 drücken oder eine Minute warten |

## Bedienung

**Starten:** Oben im Steuerbereich „Start“ (Pause wechselt die Beschriftung). „Zurücksetzen“ stellt den Ausgangszustand der aktuellen Einstellungen her und pausiert; „Standardwerte“ setzt alle Konzentrationen auf null und die Temperatur auf 22 °C. Die Geschwindigkeit (0,25×–4×) ändert nur die Simulationszeit pro Echtzeitsekunde, nie den Rechenschritt.

**Konzentrationen:** Je Stoff und Kompartiment gibt es einen Regler und ein Zahlenfeld – beide gehören zusammen und sind immer synchron. Eingaben verstehen Komma und Punkt; ungültige Eingaben werden mit einer Meldung verworfen, Werte außerhalb des Bereichs begrenzt. Die Temperatur sitzt als großes Wert-Display über dem eigenen Regler.

**Änderungen wirken sofort (live):** Konzentration und Temperatur brauchen keinen Neustart. Sonderregel: Fahre **Glycerin** auf einer Seite auf **0**, leerst du beide Kompartimente (keine Teilchenquelle mehr).

**Membran:** Der Button „Membran: eingesetzt/entfernt“ schaltet die semipermeable Barriere. Ohne Membran mischen alle Stoffe frei und es gibt kein osmotisches Gefälle mehr.

**Lesen:** „Messwerte“ nennt Zeit, osmotischen Druck, osmotisch wirksame Konzentration, Volumina und den H₂O-Nettofluss als Text mit Einheit. Im Diagramm wählst du die Kurve (Glycerin, Glucose, Salz, Volumen) per Button; links ist durchgezogen, rechts gestrichelt gezeichnet. Der goldene Marker liest Werte: Maus/Touch auf die Kurve setzen oder Pfeiltasten ← → (Shift = größere Schritte, Home/Ende springen an den Rand).

**Barrierefreiheit:** Alle Bedienelemente sind per Tab erreichbar, der Fokus ist sichtbar; Zustände stehen zusätzlich als Text (Status-Pille, Meldung für Screenreader); bei „Bewegung reduzieren“ startet die Simulation pausiert.

## Technik

TypeScript, React, Vite, Canvas 2D (bzw. SVG, Three.js). Läuft vollständig im Browser, ohne Server, CDN, Tracking oder Cookies. Berechnung (`src/simulation/`) und Darstellung (`src/ui/`) sind getrennt.

## Projektstruktur

```
index.html            Einstiegsseite
src/main.tsx, App.tsx Start und Oberfläche
src/simulation/       Rechenkern (reines TypeScript) mit Tests
src/ui/               Bedienelemente, Zeichenfunktionen, Logo
src/styles.css        Design (MG Possible Lab)
.github/workflows/    Automatische Veröffentlichung (deploy.yml)
```

## Wissenschaftliche Grundlagen

**Gleichungen** (in der App als Badge gekennzeichnet):

- van ’t Hoff: π = Σ σᵢ·c·R·T — osmotischer Druck; σ = 0 für permeable, σ = 1 für undurchlässige Teilchen; NaCl zählt mit i = 2 (Na⁺ + Cl⁻). Gültig für ideale verdünnte Lösungen *(Modellannahme)*.
- Osmose: Jv = Lp·A·(Δπ + Δp_Luft + ρ·g·Δh*) — Wasservolumenstrom aus dem Differenzdruck abzüglich zweier Gegendrücke: der hydrostatischen Spiegeldifferenz und dem Luftpolster über der Wasseroberfläche. Der Polster startet bei 101,325 kPa (Atmosphärendruck) und komprimiert (Boyle), sobald die Säule steigt – dadurch erreicht jede Konzentration ein endliches Gleichgewicht *(didaktische Vereinfachung: abgeschlossener Tank, Spiegeldifferenz skaliert)*.
- Stokes-Einstein: D ∝ T/η(T) — Diffusion wird mit steigender Temperatur schneller, weil Wasser dünnflüssiger wird; η(T) als Tabellenwert *(Näherung)*.
- Membranpermeation: Glycerin passiert die Lipidschicht mit Rate G·(cL − cR); ohne Membran mischen alle Stoffe frei *(didaktische Raten)*.
- Teilchen: harte Kugeln mit elastischen Stößen (Impuls- und Energieerhaltung, getestet) plus Brownsches Rauschen; Integration mit festem Zeitschritt 1/60 s *(Näherung/didaktisch)*.

**Zuordnung Mikro-Makro:** 1 gezeichnetes Teilchen steht für 4 mmol gelöste Stoffe, 5 Punkt-Flächen für 1 mL Wasser; Messwerte werden direkt aus der Rechengröße berechnet, nicht aus der gezählten Teilchenzahl.

**Grenzen:** ideale verdünnte Lösung ohne Ionen-Wechselwirkung; keine Kanäle, Pumpen oder Membranelektrik; Permeationsraten und Zeitraffung sind didaktisch gewählt; harte Kugeln ohne Anziehung; keine Temperaturabhängigkeit der Membranstruktur.

**Quellen:** CODATA (Gaskonstante R); CRC Handbook of Chemistry and Physics (Wassereigenschaften η(T)); Atkins, *Physical Chemistry* (Osmose, van ’t Hoff); Alberts et al., *Molekularbiologie der Zelle* (Permeabilität). Raten und Zuordnungen: didaktische Wahl, im Modell gekennzeichnet.

## Für Interessierte: lokale Entwicklung

Voraussetzung: Node.js 20 oder neuer.

```
npm install
npm run dev        # Entwicklungsserver
npm test           # Tests der Berechnungslogik
npm run build      # Produktionsbuild in dist/
```
