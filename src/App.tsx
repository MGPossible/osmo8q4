import { useCallback, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { LAB_NAME, SIM_TITLE } from './meta';
import { FixedStepClock } from './simulation/clock';
import { MembranEngine } from './simulation/engine';
import {
  PARAM_SPECS,
  SUBS,
  airPressureKPa,
  atEquilibrium,
  defaultParams,
  effOsm,
  maxGradient,
  osmoticPa,
  type Params,
} from './simulation/model';
import { CanvasStage, type FrameInfo } from './ui/CanvasStage';
import { formatNumber } from './ui/format';
import { Badge, InfoSection } from './ui/Info';
import { Logo } from './ui/Logo';
import { MetricRow } from './ui/MetricRow';
import { NumberField } from './ui/NumberField';
import { createDirtyGuard, drawChart, drawMembraneScene, type ChartKey } from './ui/scenes';
import { RangeInput, SliderField } from './ui/SliderField';

const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

const CHART_KEYS: { key: ChartKey; label: string }[] = [
  { key: 'gly', label: 'Glycerin' },
  { key: 'glu', label: 'Glucose' },
  { key: 'salt', label: 'Salt (NaCl)' },
  { key: 'vol', label: 'Volume' },
];

interface Measurements {
  t: number;
  cGly: [number, number];
  cGlu: [number, number];
  cSalt: [number, number];
  piL: number;
  piR: number;
  pAirL: number;
  pAirR: number;
  osmL: number;
  osmR: number;
  vL: number;
  vR: number;
  jv: number;
  grad: number;
  count: number;
  eq: boolean;
}

function measure(engine: MembranEngine): Measurements {
  const st = engine.state;
  const tempC = engine.params.tempC;
  const c = (id: 'gly' | 'glu' | 'na', side: 0 | 1) => (st.n[id][side] * 1000) / st.V[side];
  return {
    t: st.t,
    cGly: [c('gly', 0), c('gly', 1)],
    cGlu: [c('glu', 0), c('glu', 1)],
    cSalt: [c('na', 0), c('na', 1)],
    piL: osmoticPa(st, 0, tempC) / 1000,
    piR: osmoticPa(st, 1, tempC) / 1000,
    pAirL: airPressureKPa(st, 0),
    pAirR: airPressureKPa(st, 1),
    osmL: effOsm(st, 0),
    osmR: effOsm(st, 1),
    vL: st.V[0],
    vR: st.V[1],
    jv: st.Jv,
    grad: maxGradient(st),
    count: engine.particles.count,
    eq: atEquilibrium(st),
  };
}

function sameMeasurements(a: Measurements, b: Measurements): boolean {
  return (
    a.t === b.t &&
    a.cGly[0] === b.cGly[0] &&
    a.cGly[1] === b.cGly[1] &&
    a.cGlu[0] === b.cGlu[0] &&
    a.cGlu[1] === b.cGlu[1] &&
    a.cSalt[0] === b.cSalt[0] &&
    a.cSalt[1] === b.cSalt[1] &&
    a.piL === b.piL &&
    a.piR === b.piR &&
    a.pAirL === b.pAirL &&
    a.pAirR === b.pAirR &&
    a.osmL === b.osmL &&
    a.osmR === b.osmR &&
    a.vL === b.vL &&
    a.vR === b.vR &&
    a.jv === b.jv &&
    a.grad === b.grad &&
    a.count === b.count &&
    a.eq === b.eq
  );
}

export default function App() {
  // Engine und Takt leben außerhalb des React-Renderzyklus (keine Re-Renders pro Frame).
  const [engine] = useState(() => new MembranEngine(defaultParams()));
  const [clock] = useState(() => new FixedStepClock(1 / 60));
  const [sceneGuard] = useState(createDirtyGuard);
  const [chartGuard] = useState(createDirtyGuard);

  const [params, setParams] = useState<Params>(() => engine.params);
  const [membran, setMembran] = useState(true);
  const [running, setRunning] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [speed, setSpeed] = useState<number>(1);
  const [chartKey, setChartKey] = useState<ChartKey>('gly');
  const [status, setStatus] = useState('');
  const [measurements, setMeasurements] = useState<Measurements>(() => measure(engine));

  const runningRef = useRef(running);
  const speedRef = useRef(speed);
  const chartKeyRef = useRef<ChartKey>(chartKey);
  const markerRef = useRef<number | null>(null);
  const markerVer = useRef(0);
  const lastReadoutAt = useRef(0);

  const handleScene = useCallback(
    (frame: FrameInfo) => {
      if (runningRef.current) engine.step(clock.advance(frame.dt, speedRef.current));
      if (sceneGuard(frame, engine.revision)) drawMembraneScene(frame, engine);
      const now = performance.now();
      if (now - lastReadoutAt.current >= 100) {
        lastReadoutAt.current = now;
        const next = measure(engine);
        setMeasurements((prev) => (sameMeasurements(prev, next) ? prev : next)); // 10 Hz, nur bei Änderung
      }
    },
    [engine, clock, sceneGuard],
  );

  const handleChart = useCallback(
    (frame: FrameInfo) => {
      const rev = engine.revision * 1000 + markerVer.current;
      if (chartGuard(frame, rev)) drawChart(frame, engine, chartKeyRef.current, markerRef.current);
    },
    [engine, chartGuard],
  );

  function setRunningState(next: boolean, message: string) {
    runningRef.current = next;
    setRunning(next);
    setStatus(message);
  }

  function toggle() {
    setRunningState(!running, running ? 'Simulation pausiert.' : 'Simulation gestartet.');
  }

  function reset() {
    engine.reset();
    clock.reset();
    markerRef.current = null;
    markerVer.current++;
    setMeasurements(measure(engine));
    setRunningState(false, 'Simulation zurückgesetzt.');
  }

  function restoreDefaults() {
    const d = defaultParams();
    setParams(d);
    engine.reset(d);
    clock.reset();
    markerRef.current = null;
    markerVer.current++;
    setMeasurements(measure(engine));
    setRunningState(false, 'Standardwerte wiederhergestellt.');
  }

  /** Konzentration live setzen; Sonderregel: Glycerin auf 0 leert beide Kompartimente. */
  function changeConc(sub: 'gly' | 'glu' | 'salt', side: 0 | 1, value: number) {
    if (sub === 'gly' && value === 0) {
      setParams((p) => ({ ...p, gly: [0, 0] }));
      engine.setConc('gly', 0, 0);
      engine.setConc('gly', 1, 0);
      setStatus('Glycerin auf null gesetzt: beide Kompartimente sind jetzt leer.');
      return;
    }
    setParams((p) => {
      const pair: [number, number] = side === 0 ? [value, p.gly[1]] : [p.gly[0], value];
      return sub === 'gly' ? { ...p, gly: pair } : sub === 'glu' ? { ...p, glu: pair } : { ...p, salt: pair };
    });
    engine.setConc(sub, side, value);
  }

  function changeTemp(value: number) {
    setParams((p) => ({ ...p, tempC: value }));
    engine.setTemp(value);
  }

  function toggleMembran() {
    const next = !membran;
    engine.setMembran(next);
    setMembran(next);
    setStatus(next ? 'Membran eingesetzt.' : 'Membran entfernt: freier Diffusionsraum.');
  }

  function changeSpeed(value: number) {
    speedRef.current = value;
    setSpeed(value);
  }

  function changeChartKey(key: ChartKey) {
    chartKeyRef.current = key;
    setChartKey(key);
    markerVer.current++;
  }

  // ------------------------------------------------- Diagramm-Marker (Maus/Touch/Tastatur)
  function chartTimeFromEvent(e: ReactPointerEvent<HTMLDivElement>): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 56;
    const padR = 14;
    const pw = Math.max(1, rect.width - padL - padR);
    const tEnd = Math.max(engine.state.t, engine.windowSeconds * 0.25);
    const tStart = Math.max(0, tEnd - engine.windowSeconds);
    const frac = (e.clientX - rect.left - padL) / pw;
    return Math.min(Math.max(frac, 0), 1) * (tEnd - tStart) + tStart;
  }

  function chartPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    markerRef.current = chartTimeFromEvent(e);
    markerVer.current++;
  }

  function chartPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.buttons & 1) === 0) return;
    markerRef.current = chartTimeFromEvent(e);
    markerVer.current++;
  }

  function chartKeydown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const stepT = e.shiftKey ? 5 : 0.5;
    const tEnd = Math.max(engine.state.t, engine.windowSeconds * 0.25);
    const tStart = Math.max(0, tEnd - engine.windowSeconds);
    let m = markerRef.current ?? tEnd;
    if (e.key === 'ArrowLeft') m -= stepT;
    else if (e.key === 'ArrowRight') m += stepT;
    else if (e.key === 'Home') m = tStart;
    else if (e.key === 'End') m = tEnd;
    else return;
    e.preventDefault();
    markerRef.current = Math.min(Math.max(m, tStart), tEnd);
    markerVer.current++;
  }

  // ------------------------------------------------- abgeleitete Anzeige
  const m = measurements;
  const flowActive = Math.abs(m.jv) > 1e-7;
  const stateInfo = !running
    ? { pill: 'PAUSIERT', tone: 'mid' as const, title: 'Pausiert', text: 'Die Simulation hält an. Start setzt die Bewegung fort.' }
    : m.eq
      ? { pill: 'GLEICHGEWICHT', tone: 'cool' as const, title: 'Dynamisches Gleichgewicht', text: 'Keine Gradienten und kein Nettofluss mehr – die Teilchen bewegen sich weiter zufällig (Brownsche Molekularbewegung).' }
      : flowActive && m.grad < 0.5
        ? { pill: 'OSMOSE', tone: 'warm' as const, title: 'Osmose läuft', text: 'Nicht-permeable Teilchen halten ein Gefälle aufrecht: Wasser fließt, bis der hydrostatische Druck Δπ ausgleicht.' }
        : {
            pill: 'DIFFUSION',
            tone: 'mid' as const,
            title: 'Diffusion läuft',
            text: 'Permeable Teilchen streuen vom Gebiet hoher in das Gebiet niedriger Konzentration und stoßen dabei aneinander.',
          };

  const temp = PARAM_SPECS.tempC;
  const gradFraction = 1 - Math.min(1, m.grad / 100);

  function concSlider(key: 'glyL' | 'glyR' | 'gluL' | 'gluR' | 'saltL' | 'saltR') {
    const spec = PARAM_SPECS[key];
    const sub = key.startsWith('gly') ? 'gly' : key.startsWith('glu') ? 'glu' : 'salt';
    const side: 0 | 1 = key.endsWith('L') ? 0 : 1;
    const value = sub === 'gly' ? params.gly[side] : sub === 'glu' ? params.glu[side] : params.salt[side];
    return (
      <SliderField
        key={key}
        id={`param-${key}`}
        label={spec.label}
        symbol={spec.symbol}
        unit={spec.unit}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        decimals={spec.decimals}
        hint={spec.hint}
        value={value}
        onChange={(v) => changeConc(sub, side, v)}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark">
            <Logo size={45} />
          </div>
          <div>
            <div className="brand-name">{LAB_NAME}</div>
            <div className="brand-subtitle">{SIM_TITLE}</div>
          </div>
        </div>
        <div className="topbar-chip">
          <span className="live-dot" aria-hidden="true" />
          Interaktives Experiment
        </div>
      </header>

      <main className="page-content">
        <section className="intro-row" aria-labelledby="hero-title">
          <div>
            <h1 id="hero-title">
              Diffusion und Osmose
              <br />
              <em>an einer Biomembran.</em>
            </h1>
            <p className="intro-copy">
              Zwei Kompartimente, eine semipermeable Membran: Manche Teilchen passen durch die Lipidschicht und streuen (Diffusion), andere nicht – und Wasser
              folgt dem osmotischen Gefälle. Stelle die Konzentrationen ein und beobachte, wohin die Teilchen und das Wasser fließen.
            </p>
          </div>
          <div className="conditions-card">
            <div className="panel-kicker">Versuchsbedingungen</div>
            <dl className="conditions-grid">
              <div>
                <dt>Modell</dt>
                <dd>2 Kompartimente, semipermeable Membran</dd>
              </div>
              <div>
                <dt>Verfahren</dt>
                <dd>fester Schritt 1/60 s, harte Kugeln mit Stößen</dd>
              </div>
              <div>
                <dt>Einheiten</dt>
                <dd>mM · mL · °C</dd>
              </div>
            </dl>
          </div>
        </section>

        <div className="experiment-grid">
          <section className="panel viewer-card area-viewer" aria-labelledby="viewer-title">
            <div className="panel-heading">
              <div className="panel-kicker">Simulationsansicht</div>
              <h2 id="viewer-title">Membran-Tank</h2>
            </div>
            <div className="stage-shell">
              <CanvasStage
                className="stage"
                label="Animation: Zwei Kompartimente mit Wasser und gelösten Teilchenpunkten, getrennt durch eine Lipid-Doppelschicht. Permeable Teilchen passieren die Membran und stoßen aneinander, Wasser fließt bei Osmose. Die Zahlenwerte stehen im Bereich Messwerte."
                onFrame={handleScene}
              />
              <div className="stage-badge">
                t = {formatNumber(m.t, 1)} s · {m.count} Teilchenpunkte
              </div>
            </div>
            <div className="legend-row">
              {SUBS.map((s) => (
                <span key={s.id}>
                  <i className="legend-dot" style={{ '--c': `var(--mg-${s.id === 'gly' ? 'lime' : s.id === 'glu' ? 'gold' : s.id === 'na' ? 'coral' : 'violet'})` } as CSSProperties} aria-hidden="true" />
                  {s.label} · {s.permeabel ? 'permeabel' : 'impermeabel'}
                </span>
              ))}
              <span>
                <i className="legend-dot" style={{ '--c': 'var(--mg-blue)' } as CSSProperties} aria-hidden="true" />
                Wasser (H₂O)
              </span>
            </div>
            <p className="metrics-note">Zuordnung: 1 Punkt ≙ 4 mmol gelöste Teilchen, je 5 Punkte ≙ 1 mL Wasser. Teilchen stoßen elastisch aneinander und an Wänden.</p>
          </section>

          <section className="panel state-card area-state" aria-labelledby="state-title">
            <div className="panel-kicker">Aktueller Zustand</div>
            <div className="state-title-row">
              <h2 id="state-title">{stateInfo.title}</h2>
              <span className={`status-pill status-${stateInfo.tone}`}>{stateInfo.pill}</span>
            </div>
            <p className="state-explanation">{stateInfo.text}</p>
            <div className="state-stat">
              <span>Größtes Gradient der mobilen Teilchen</span>
              <strong>{formatNumber(m.grad, 1)} mM</strong>
            </div>
            <div className="state-track" aria-hidden="true">
              <span style={{ width: `${gradFraction * 100}%` }} />
            </div>
            <div className="state-track-labels">
              <span>großes Gefälle</span>
              <span>Angleichung</span>
            </div>
          </section>

          <section className="panel metrics-card area-metrics" aria-labelledby="metrics-title">
            <div className="panel-kicker">Messwerte</div>
            <h2 id="metrics-title" className="sr-only">
              Messwerte
            </h2>
            <ul className="metric-list">
              <MetricRow label="Zeit t" value={formatNumber(m.t, 1)} unit="s" />
              <MetricRow label="Glycerin links" value={formatNumber(m.cGly[0], 0)} unit="mM" fraction={m.cGly[0] / 300} color="var(--mg-lime)" />
              <MetricRow label="Glycerin rechts" value={formatNumber(m.cGly[1], 0)} unit="mM" fraction={m.cGly[1] / 300} color="var(--mg-lime)" />
              <MetricRow label="Glucose links" value={formatNumber(m.cGlu[0], 0)} unit="mM" fraction={m.cGlu[0] / 300} color="var(--mg-gold)" />
              <MetricRow label="Glucose rechts" value={formatNumber(m.cGlu[1], 0)} unit="mM" fraction={m.cGlu[1] / 300} color="var(--mg-gold)" />
              <MetricRow label="Salz links" value={formatNumber(m.cSalt[0], 0)} unit="mM" fraction={m.cSalt[0] / 300} color="var(--mg-coral)" />
              <MetricRow label="Salz rechts" value={formatNumber(m.cSalt[1], 0)} unit="mM" fraction={m.cSalt[1] / 300} color="var(--mg-coral)" />
              <MetricRow label="Osmotischer Druck π links" value={formatNumber(m.piL, 1)} unit="kPa" fraction={m.piL / 800} color="var(--mg-teal)" />
              <MetricRow label="Osmotischer Druck π rechts" value={formatNumber(m.piR, 1)} unit="kPa" fraction={m.piR / 800} color="var(--mg-teal)" />
              <MetricRow label="Luftpolster links" value={formatNumber(m.pAirL, 1)} unit="kPa" fraction={m.pAirL / 2000} color="var(--mg-blue)" />
              <MetricRow label="Luftpolster rechts" value={formatNumber(m.pAirR, 1)} unit="kPa" fraction={m.pAirR / 2000} color="var(--mg-blue)" />
              <MetricRow label="Osmotisch wirksam links" value={formatNumber(m.osmL, 0)} unit="mM" fraction={m.osmL / 600} color="var(--mg-gold)" />
              <MetricRow label="Osmotisch wirksam rechts" value={formatNumber(m.osmR, 0)} unit="mM" fraction={m.osmR / 600} color="var(--mg-gold)" />
              <MetricRow label="Volumen links" value={formatNumber(m.vL, 0)} unit="mL" fraction={m.vL / 180} color="var(--mg-blue)" />
              <MetricRow label="Volumen rechts" value={formatNumber(m.vR, 0)} unit="mL" fraction={m.vR / 180} color="var(--mg-blue)" />
              <MetricRow
                label="H₂O-Nettofluss"
                value={`${m.jv > 1e-7 ? '→ rechts' : m.jv < -1e-7 ? '← links' : 'keiner'}`}
                unit={Math.abs(m.jv) > 1e-7 ? `mL/s (${formatNumber(Math.abs(m.jv), 3)})` : ''}
              />
            </ul>
            <p className="metrics-note">Die Balken zeigen den Anteil an einem didaktischen Maximalwert; die genauen Zahlen stehen daneben.</p>
          </section>

          <section className="panel chart-card area-chart" aria-labelledby="chart-title">
            <div className="panel-kicker">Zeitverlauf</div>
            <h2 id="chart-title" className="sr-only">
              Zeitverlauf der Konzentrationen
            </h2>
            <div className="legend-row" role="group" aria-label="Kurve wählen">
              {CHART_KEYS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={chartKey === c.key ? 'secondary-action chart-toggle chart-toggle--on' : 'secondary-action chart-toggle'}
                  aria-pressed={chartKey === c.key}
                  onClick={() => changeChartKey(c.key)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div
              className="chart-wrap"
              tabIndex={0}
              role="group"
              aria-label="Zeitverlauf: Werte mit den Pfeiltasten links und rechts lesen (Shift für größere Schritte), Home und Ende springen an den Rand."
              onKeyDown={chartKeydown}
              onPointerDown={chartPointerDown}
              onPointerMove={chartPointerMove}
            >
              <CanvasStage
                className="chart"
                label="Diagramm: Konzentration links durchgezogen und rechts gestrichelt über der Zeit, mit lesbarem Marker."
                onFrame={handleChart}
              />
            </div>
            <div className="legend-row">
              <span>
                <i className="legend-line" aria-hidden="true" />
                links
              </span>
              <span>
                <i className="legend-line dashed" aria-hidden="true" />
                rechts
              </span>
              <span>
                <i className="legend-line marker" aria-hidden="true" />
                Marker
              </span>
            </div>
          </section>

          <section className="panel control-panel area-control" aria-labelledby="main-param-title">
            <div className="control-topline">
              <div>
                <div className="panel-kicker">Experiment steuern</div>
                <h2 id="main-param-title">
                  Temperatur ({temp.symbol})
                </h2>
              </div>
              <NumberField
                display
                label={temp.label}
                value={params.tempC}
                min={temp.min}
                max={temp.max}
                decimals={temp.decimals}
                unit={temp.unit}
                onCommit={changeTemp}
              />
            </div>
            <div className="slider-wrap">
              <RangeInput
                id="param-tempC"
                labelledBy="main-param-title"
                min={temp.min}
                max={temp.max}
                step={temp.step}
                decimals={temp.decimals}
                unit={temp.unit}
                value={params.tempC}
                onChange={changeTemp}
              />
              <div className="range-labels" aria-hidden="true">
                <span>4 °C · langsam</span>
                <span>22 °C</span>
                <span>40 °C · schnell</span>
              </div>
            </div>

            <div className="param-grid">
              <div className="panel-kicker">Konzentrationen je Kompartiment</div>
              {(['glyL', 'glyR', 'gluL', 'gluR', 'saltL', 'saltR'] as const).map(concSlider)}
            </div>

            <div className="control-bottom">
              <div className="playback-buttons">
                <button type="button" className="primary-action" onClick={toggle}>
                  <span aria-hidden="true">{running ? '❚❚' : '▶'}</span> {running ? 'Pause' : 'Start'}
                </button>
                <button type="button" className="secondary-action" onClick={reset}>
                  Zurücksetzen
                </button>
                <button type="button" className="secondary-action" onClick={restoreDefaults}>
                  Standardwerte
                </button>
                <button type="button" className="secondary-action" aria-pressed={membran} onClick={toggleMembran}>
                  Membran: {membran ? 'eingesetzt' : 'entfernt'}
                </button>
              </div>
              <label className="speed-control">
                Animationsgeschwindigkeit
                <select value={speed} onChange={(e) => changeSpeed(Number(e.target.value))}>
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {formatNumber(s, s < 1 ? 2 : 0)}×
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="direction-hint">
              <span className="arrow" aria-hidden="true">
                ↗
              </span>
              Änderungen an Konzentration und Temperatur wirken sofort (live). „Zurücksetzen“ stellt den Ausgangszustand der aktuellen Einstellungen her.
              Sonderregel: Fahre Glycerin auf einer Seite auf 0, sind beide Seiten leer.
            </p>
          </section>
        </div>

        <div className="science-grid">
          <section aria-labelledby="science-title">
            <div className="section-heading">
              <div className="eyebrow">
                <span>02</span> Hintergrundwissen
              </div>
              <h2 id="science-title">Warum fließen Teilchen und Wasser?</h2>
            </div>
            <div className="info-grid">
              <InfoSection title="Worum geht es?" defaultOpen>
                <p>
                  Leitfrage: Welche Teilchen passen durch eine Biomembran, und wohin fließt Wasser? Glycerin ist klein und polar und quert die Lipidschicht;
                  Glucose und Salzionen brauchen Kanäle, die das Modell nicht hat. Wasser folgt dem osmotischen Gefälle, bis der hydrostatische Druck dagegenhält.
                </p>
              </InfoSection>
              <InfoSection title="Variablen">
                <ul className="plain-list">
                  {Object.entries(PARAM_SPECS).map(([key, spec]) => (
                    <li key={key}>
                      <strong>
                        {spec.symbol} – {spec.label}
                      </strong>{' '}
                      in {spec.unit}: {spec.hint}
                    </li>
                  ))}
                </ul>
              </InfoSection>
              <InfoSection title="Gleichungen und Verfahren">
                <p>
                  <code className="eq">π = Σ σᵢ·c·R·T</code> (van ’t Hoff) <Badge kind="annahme" /> <span>ideal verdünnte Lösung; σ = 0 permeabel, σ = 1 impermeabel</span>
                </p>
                <p>
                  <code className="eq">Jv = Lp·A·(Δπ + Δp_Luft + ρ·g·Δh*)</code> (Osmose + Gegendruck) <Badge kind="didaktik" />{' '}
                  <span>Luftpolster startet bei 101,325 kPa und komprimiert (Boyle); Spiegeldifferenz drückt ebenfalls dagegen</span>
                </p>
                <p>
                  <code className="eq">D ∝ T/η(T)</code> (Stokes-Einstein) <Badge kind="naeherung" />
                </p>
                <p>
                  Teilchen: harte Kugeln mit elastischen Stößen und Brownianischem Rauschen <Badge kind="didaktik" />; integration mit festem Zeitschritt (Euler){' '}
                  <Badge kind="naeherung" />.
                </p>
              </InfoSection>
              <InfoSection title="Was zeigen die Messwerte?">
                <p>
                  π und „osmotisch wirksam“ zeigen, welche Seite Wasser anzieht; die Volumina zeigen die Folge. Das Gradient-Feld im Zustandsbereich sagt, wie
                  weit die Diffusion noch vom Gleichgewicht entfernt ist.
                </p>
              </InfoSection>
              <InfoSection title="Warum steigt die Wassersäule nicht unendlich?">
                <p>
                  Der Tank ist abgeschlossen: Über jeder Wasseroberfläche sitzt ein Luftpolster, der mit 101,325 kPa (Atmosphärendruck) startet. Fließt
                  Wasser in ein Kompartiment, schrumpft der Polster und sein Druck steigt (Boyle) – er drückt dem Zustrom entgegen. Dazu kommt die
                  hydrostatische Spiegeldifferenz: Die höhere Säule drückt ebenfalls zurück. Osmotischer Druck zieht, Luftdruck und hydrostatischer Druck
                  drücken – deshalb erreicht jede Konzentration ein endliches Gleichgewicht, und die Wassersäule läuft nie unbegrenzt aus dem Tank.{' '}
                  <Badge kind="didaktik" />
                </p>
              </InfoSection>
              <InfoSection title="Modellgrenzen">
                <p>
                  Idealisierungen: ideale verdünnte Lösung, keine Ionen-Wechselwirkung, keine Kanäle oder Pumpen <Badge kind="annahme" />. Permeationsraten,
                  Zeitraffung und die Zuordnung „1 Punkt ≙ 4 mmol“ sind didaktische Wahlen <Badge kind="didaktik" />; harte Kugeln ohne Anziehung sind eine
                  Näherung <Badge kind="naeherung" />. Reale Membranen sind fluid und deutlich selektiver (Kanäle, Transporter).
                </p>
              </InfoSection>
              <InfoSection title="Experimente">
                <ol className="plain-list">
                  <li>
                    <strong>Beobachten:</strong> Setze Glycerin links auf 150 mM, rechts auf 0. Beobachte die Teilchen: Passieren sie die Membran? Wann sind die
                    Konzentrationen gleich (Kurve + Messwerte)?
                  </li>
                  <li>
                    <strong>Vermuten:</strong> Setze Glucose links auf 200 mM und Glycerin auf 0. Wohin fließt das Wasser (Pfeil, Volumina)? Notiere deine
                    Vermutung, dann prüfe sie.
                  </li>
                  <li>
                    <strong>Grenzfall:</strong> Entferne die Membran bei Glucose links. Was passiert mit dem Wasserfluss und mit den Glucose-Teilchen? Warum
                    gibt es dann kein Gleichgewicht mit Druckunterschied?
                  </li>
                </ol>
              </InfoSection>
            </div>
          </section>

          <aside className="panel source-card" aria-labelledby="sources-title">
            <div className="panel-kicker">Wissenschaftliche Basis</div>
            <h3 id="sources-title">Quellen &amp; Referenzen</h3>
            <ol>
              <li>
                <strong>CODATA</strong>
                <span>Gaskonstante R = 8,314462618 J/(mol·K)</span>
              </li>
              <li>
                <strong>CRC Handbook of Chemistry and Physics</strong>
                <span>Dichte und Viskosität von Wasser (Tabellenwerte η(T))</span>
              </li>
              <li>
                <strong>Atkins, Physical Chemistry</strong>
                <span>Osmose, van ’t Hoff’sches Gesetz, osmotischer Druck</span>
              </li>
              <li>
                <strong>Alberts et al., Molekularbiologie der Zelle</strong>
                <span>Permeabilität von Lipid-Doppelschichten für Wasser, Glycerin, Zucker, Ionen</span>
              </li>
            </ol>
            <p className="source-caution">
              Standard-Lehrbuchwissen; Permeationsraten, Zeitraffung und Teilchen-Zuordnung sind didaktisch gewählt und im Modell gekennzeichnet.
            </p>
          </aside>
        </div>

        <footer className="footer">
          <span>{LAB_NAME.toUpperCase()}</span>
          <span>LERNSIMULATION · OHNE KONTEN, TRACKING UND COOKIES</span>
        </footer>
      </main>

      <div className="sr-only" role="status" aria-live="polite">
        {status}
      </div>
    </div>
  );
}