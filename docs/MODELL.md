# docs/MODELL.md – Modell, Gleichungen, Parameterherkunft, Validierung

## 1. Lernziel und System

**Lernziel:** Lernende erkennen an einem einstellbaren Membran-Experiment, wie Diffusion
(permeable Teilchen gleichen sich aus) und Osmose (Wasser fließt zu osmotisch wirksamen,
nicht permeablen Teilchen) funktionieren und wann ein dynamisches Gleichgewicht entsteht.

**Systemgrenze:** Zwei Kompartimente (links/rechts) mit jeweils festem Volumenbereich,
getrennt durch eine semipermeable Membran (Phospholipid-Doppelschicht, schematisch).
Das Lösungsmittel Wasser und die gelösten Stoffe Glycerin (permeabel), Glucose (impermeabel)
und NaCl (impermeabel, dissoziiert i = 2) sind die einzigen Komponenten.

## 2. Zustandsgrößen und Einheiten

| Größe | Symbol | Einheit | Bemerkung |
|---|---|---|---|
| Stoffmenge je Substanz und Seite | n | mmol | Zustandsgröße |
| Volumen je Seite | V | mL | Zustandsgröße, Grenzen 6–180 mL (Modellregeln) |
| Konzentration | c = n·1000/V | mM (= mol/m³) | abgeleitet |
| Zeit | t | s | unabhängige Variable |
| Temperatur | T | °C (intern K) | Stellgröße 4–40 °C |
| Osmotischer Druck | π | Pa | abgeleitet (van ’t Hoff) |
| Wasservolumenstrom | J_v | mL/s | abgeleitet; Vorzeichen >0 = Fluss links→rechts |

## 3. Gleichungen

1. **van ’t Hoff (osmotischer Druck):** π = i · c_osm · R · T
   mit c_osm in mol/m³ (zählerisch gleich mM), R = 8,314462618 J/(mol·K), T in K → π in Pa.
   i (= Reflektionskoeffizient σ hier): Glycerin 0, Glucose 1, NaCl 2.
2. **Wasservolumenstrom (mit Membran):** J_v = L_p·A · (Δπ − ρ·g·Δh*)
   Δπ = π_rechts − π_links; Δh* = skalierte hydrostatische Gegenkraft (s. Parameter).
3. **Nivellement (ohne Membran):** J_v = −k_eq · (V_rechts − V_links), k_eq = 0,25 s⁻¹.
4. **Diffusion permeabler Stoffe:** dn = G · f(T) · (c_links − c_rechts) · dt / 1000
   mit f(T) = (T/T_ref) · (η(25 °C)/η(T)) nach **Stokes-Einstein** (D ∝ T/η(T)).
   Ohne Membran gilt derselbe Term für alle Stoffe.
5. **Gleichgewichtskriterium:** |J_v| ≤ 0,02 mL/s und kein Gefälle bei wanderfähigen Stoffen.

## 4. Parameter, Herkunft und Belegstatus

| Größe | Wert | Einheit | Herkunft | Status |
|---|---|---|---|---|
| R (Gaskonstante) | 8,314462618 | J/(mol·K) | CODATA (institutionelle Referenz) | Theorie/Konstante |
| T_ref | 298,15 | K | Definition 25 °C | Theorie/Konstante |
| η(T) Wasser | 1,791…0,547 | mPa·s | Tabellenwerte (z. B. CRC Handbook / IAPWS), Interpolation | Theorie/Konstante |
| ρ Wasser (25 °C) | 997 | kg/m³ | Tabellenwert | Theorie/Konstante |
| σ Glycerin | 0 | – | permeabel über Lipid-Doppelschicht (Lehrbuchwissen) | Theorie (Membraneigenschaft, angenähert) |
| σ Glucose | 1 | – | impermeabel ohne Transporter | Theorie |
| i NaCl | 2 | – | vollständige Dissoziation | Theorie |
| L_p·A | 4,0·10⁻⁶ | mL/(s·Pa) | Kalibrierung auf didaktische Zeitskala (τ ≈ 30 s) | Modellparameter |
| G Glycerin | 3,5 (vor /1000) | – | Kalibrierung τ ≈ 15 s bei 25 °C | Modellparameter |
| k_eq | 0,25 | 1/s | Kalibrierung Nivellement ≈ 10 s | Modellparameter |
| Δh* Skalierung | 3,7 | kPa/mL | Sichtbarkeit: reale π entsprächen Zehner-Meter Wassersäule | Modellparameter |
| V0/VMAX/VMIN | 90/180/6 | mL | Behältergrenzen (Modellregeln) | Modellregel |
| Teilchenanzahl, Geschwindigkeit, P_CROSS=0,35 | – | – | Darstellung | illustrativ |
| Senken-Regel (Glycerin-Seite auf 0 bleibt leer) | – | – | UX-Anforderung, dokumentierte Modellregel | Modellregel |

**Keine experimentellen eigenen Messdaten.** Alle Zeiten und Skalierungen sind didaktisch
gewählte Modellparameter; reale Stoffkeiten wären Größenordnungen langsamer.

## 5. Numerisches Verfahren

Fester Euler-Schritt h = 1/60 s mit Zeit-Akkumulator; `requestAnimationFrame` ist nur
Render-Takt. Bei Tab-Wechsel wird aufgelaufene Zeit verworfen (max. 12 Schritte/Frame).
Das Modell ist linear und langsam (längste Zeitkonstante ≈ 30 s), der Euler-Fehler ist
dadurch vernachlässigbar; geprüft durch Schrittweiten-Unabhängigkeitstest (h vs. h/4).

## 6. Referenzzustände und Grenzfälle

- Nullsystem (alle c = 0): bleibt unverändert, J_v = 0.
- Isotonische Seiten: kein Wasser-Nettofluss.
- Isolierte Glycerin-Diffusion: Wasserstand unverändert (σ = 0), Stoffmenge erhalten.
- Nur impermeable Teilchen: Wasserstand pendelt sich über skalierte Hydrostatik ein
  (real: schnell vollständige Entleerung des Donor-Kompartiments – im Tank skaliert sichtbar).
- Randfälle: n ≥ 0 erzwungen; V in [6, 180] geklemmt (dokumentierte Modellregeln);
  Eingaben auf 0–300 mM begrenzt; NaN/Infinity durch Begrenzung und Tests ausgeschlossen.

## 7. Validierung

- **Unit-Tests** (`tests/model.test.mjs`, `node --test tests/`): 12 Tests – Nullsystem,
  Diffusions-Ausgleich + Stoffenerhaltung, Senken-Regel, Osmose-Richtung + Volumenerhaltung,
  Isotonie, van ’t Hoff (i = 2, π ∝ T), Stokes-Einstein-Richtung, Schrittweiten-Unabhängigkeit,
  Extremwerte (endlich/geboundet), Nivellement ohne Membran, deterministischer Reset.
  Stand der letzten Ausführung: alle 12 bestanden.
- **Browser-Prüfung:** Viewports 1280×800, 820×1080, 390×844; Konsole frei von Fehlern;
  Interaktionen (Regler/Zahlenfeld-Sync, Presets, Membran-Schalter, Layer, Diagramm-Marker) manuell geprüft.
- **Nicht ausgeführt:** echter Gerätetest iPad Safari, Cross-Browser-Test Firefox/Edge
  (keine Geräte bzw. Browser in dieser Umgebung verfügbar); GitHub-Pages-Deployment
  (erfordert Push in ein GitHub-Repository – Anleitung in README).

## 8. Bekannte Grenzen

- Keine Kanäle/Pumpen/Aquaporine; Membran nur als Barriere mit Permeabilität nach Stoffart.
- Hydrostatik skaliert (3,7 kPa/mL) statt real (ρ·g·h mit Metern Säulenhöhe) – das
  Gleichgewichts-Verhalten ist didaktisch, nicht naturgetreu.
- Zeitraffung um Größenordnungen (reale Glycerin-Permeabilität ≪ Modellwert).
- Teilchenpunkte = Maßstabsmodell der Konzentration, keine Moleküldynamik auf Mole-skala.
- Temperatur wirkt über Stokes-Einstein auf Diffusion und über T auf π; Konvektion,
  Ionenstärke-Aktivitätseffekte, Membranpotential etc. sind nicht enthalten.