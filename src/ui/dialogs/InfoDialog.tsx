import { Fragment, useEffect, useState, type ReactNode } from 'react';
import logoUrl from '../../assets/logo.svg';
import { benchSteps, meanSe, runBenchmark, type BenchResult, type BenchStep } from '../diagnostics/benchmark';
import { MIN_BROWSERS, readSystemInfo, storagePersisted } from '../diagnostics/systemInfo';
import { checkStatsServer, fetchStatsBenchmark, fetchStatsVersion, pingStatsServer, type RBenchmark, type StatsVersion } from '../diagnostics/statsServer';
import { ASSUMED_LIMIT_BYTES, formatBytes, heapUsage, keyName, measureLocalStorage, type StorageUsage } from '../diagnostics/storageUsage';
import { AUTOSAVE_META_KEY, clockTime, parseMeta } from '../../state/recovery/recovery';
import { deleteOldCopies, listBrowserCopies, type BrowserCopy } from '../../state/recovery/copies';
import { downloadBlob } from '../../util/download';
import { usePreferences, useRecovery } from '../../state/AppContext';
import { DialogWindow } from './DialogShell';
import { useRoving } from '../inspector/common/roving';

const link = (href: string) => (
  <a href={href} target="_blank" rel="noreferrer">{href}</a>
);

const TABS = [
  { id: 'about', label: 'About' },
  { id: 'news', label: 'News' },
  { id: 'browser', label: 'Browser' },
  { id: 'r', label: 'R' },
  { id: 'memory', label: 'Memory' },
  { id: 'benchmark', label: 'Benchmark' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** The Support row of About (the donation link), hidden for now: set to true to show it again. The License row stays. */
const SHOW_SUPPORT: boolean = false;

function AboutTab() {
  return (
    <>
      <div className="info-head">
        <img className="info-logo" src={logoUrl} alt="OctavaPlot logo" width={96} height={96} />
        <h2>OctavaPlot <span className="muted small">v{__APP_VERSION__}{__APP_BUILD__ ? ` (build #${__APP_BUILD__})` : ''}</span></h2>
      </div>

      <dl className="info-rows">
        <dt>Source code</dt>
        <dd>Code, issue tracker and releases: {link('https://github.com/itrus/OctavaPlot')}</dd>
        <dt>Built with</dt>
        <dd>React, D3 (scales), TypeScript and Vite; statistical tests are calculated in R with plumber2.</dd>
        <dt>License</dt>
        <dd>
          Free software:{' '}
          <a href="https://github.com/itrus/OctavaPlot/blob/main/LICENSE" target="_blank" rel="noreferrer">GNU General Public License v3.0</a>
        </dd>
        <dt>Join in</dt>
        <dd>
          In beta, and open to contributors, beta-testers, translators, bug-hunters, and anyone with an idea. Found a bug or have a request?{' '}
          <a href="https://github.com/itrus/OctavaPlot/issues" target="_blank" rel="noreferrer">Open an issue on GitHub</a>. Want to change the code or a translation? Send a pull request. Or write to ivan.trus [at] gmail [dot] com.
        </dd>
        {SHOW_SUPPORT && (
          <>
            <dt>Support</dt>
            <dd>
              If it is useful to you,{' '}
              <a className="coffee-btn" href="https://www.buymeacoffee.com/itrus" target="_blank" rel="noreferrer">🎓 Buy me a coffee</a>
            </dd>
          </>
        )}
      </dl>
    </>
  );
}

/**
 * What is planned, and what happened, newest first. A version is dated by its first build (v0.1: the first commit). Lines of code are
 * counted as in the README's version table and `scripts/loc-history.mjs` (.ts, .tsx, .css, .html and .rs files, tests included).
 */
const PLANS: readonly string[] = [
  'Beta-testing: the statistics, on all platforms.',
  'Bootstrap.',
  'NIST Statistical Reference Datasets: the rest.',
  'Localisation: the app in other languages.',
];
const NEWS: ReadonlyArray<{ date: string; title: string; text: ReactNode }> = [
  { date: '18 Dec 2026', title: 'v0.5: more analyses', text: 'More analyses calculated by R: survival (Kaplan-Meier, log-rank, Cox, RMST), repeated measures, two-way ANOVA, assumption checks, outliers, pairs of counts, nonlinear, logistic and multiple regression, and the area under the curve. Estimation plots and import from Prism.' },
  { date: '29 Nov 2026', title: 'v0.4: statistics in beta', text: 'Every statistical analysis is now calculated by R (with the rstatix package) and none in the browser: descriptive statistics, tests of one, two and three or more groups, correlation, contingency tables and linear regression. It works on Android too.' },
  { date: '26 Nov 2026', title: 'v0.3: R attached', text: 'OctavaPlot talks to R through plumber2. The first step is a health check: the R tab of this window shows whether the R server answers. From build #94; 71.9 k lines of code at the first build.' },
  { date: '24 Nov 2026', title: 'octava.be and webR', text: 'octava.be registered: the app has its own address; No webR: R will not run in the browser (webR), because nloptr and Rmpfr are not ported to it. Statistical tests will be calculated by R on a server.' },
  { date: '14 Nov 2026', title: 'v0.2: colours', text: '59 colour palettes and 27 heat-map gradients with colour-blind checks, in new pickers. Also a symbol picker of 28 shapes, export panels, new graph and layout dialogs, highlights, label angles, and copy and paste of texts and shapes. Builds #64 to #93; lines of code from 66.8 k to 71.8 k.' },
  { date: '22 Oct 2026', title: 'v0.1: first release', text: 'Five table types, 57 gallery graphs of 34 chart types, curve fits, .oplot project files, page layouts, SVG, PNG and PDF export, forest plots, heat maps, shapes and rich text. Builds #1 to #63; lines of code from 14.7 k to 66.8 k.' },
  { date: '22 Oct 2026', title: 'On GitHub', text: <>The project starts at {link('https://github.com/itrus/OctavaPlot')}.</> },
];

function NewsTab() {
  return (
    <>
      <h3 className="news-heading">Plans</h3>
      <ul className="news-plans">
        {PLANS.map((p) => <li key={p}>{p}</li>)}
      </ul>
      <h3>News</h3>
      <dl className="info-rows news-list">
        {NEWS.map((n) => (
          <Fragment key={`${n.date} ${n.title}`}>
            <dt>{n.date}</dt>
            <dd><strong>{n.title}.</strong> {n.text}</dd>
          </Fragment>
        ))}
      </dl>
    </>
  );
}

const SERVER_TEXT = {
  checking: { mark: '…', label: 'checking…', title: 'Asking the R server whether it answers' },
  ok: { mark: '✓', label: 'answers', title: 'The R server answered its health check. Click to ask again.' },
  bad: { mark: '✗', label: 'no answer', title: 'The R server did not answer, or answered with an error. Click to ask again.' },
} as const;

/** The statistics engine: whether the R server answers and what it runs. What R will do for the app, and its citations, are in the README. */
function RTab() {
  // A button drawn like the browser badge of the Browser tab. It asks GET /api/stats/health, and GET /api/stats/version for
  // the table below it, when the tab opens (the tab is mounted only while shown) and again on a click; an answer that
  // comes after the tab closed is dropped. The table stays when the server does not answer: its values are then NA
  // ("…" while asking). `version` is undefined while asking and null without an answer.
  const [server, setServer] = useState<keyof typeof SERVER_TEXT>('checking');
  const [version, setVersion] = useState<StatsVersion | null | undefined>(undefined);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void checkStatsServer(controller.signal).then((ok) => { if (!controller.signal.aborted) setServer(ok ? 'ok' : 'bad'); });
    void fetchStatsVersion(controller.signal).then((v) => { if (!controller.signal.aborted) setVersion(v); });
    return () => controller.abort();
  }, [round]);
  const text = SERVER_TEXT[server];
  const missing = version === undefined ? '…' : 'NA';
  const value = (v: string | null | undefined) => (v ? v : <span className="muted">{missing}</span>);
  const m = version?.machine;
  const count = (n: number | null, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : null);
  const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  const rows: Array<[string, ReactNode]> = [
    ['R', value(version && `${version.r}${version.date ? ` (${version.date})` : ''}`)],
    ['Platform', value(version?.platform && `${version.platform}${version.bits ? `, ${version.bits}-bit` : ''}`)],
    ['LAPACK', value(version?.lapack && `${version.lapack}${version.blas ? `, BLAS ${version.blas}` : ''}`)],
    // Without an answer the package of the API is still named, with NA.
    ...(version ? version.packages.map((p): [string, ReactNode] => [p.name, p.version]) : [['plumber2', value(null)] as [string, ReactNode]]),
    ['OS', value(m?.os)],
    ['CPU', value(m?.cpu)],
    ['Cores', value(m && [count(m.cores, 'core'), count(m.threads, 'thread')].filter(Boolean).join(', '))],
    ['Memory', value(m?.memory ? `${gb(m.memory)}${m.memoryAvailable ? `, ${gb(m.memoryAvailable)} available` : ''}` : null)],
  ];
  return (
    <>
      <button
        type="button"
        className={`browser-badge ${server === 'checking' ? 'unknown' : server}`}
        title={text.title}
        disabled={server === 'checking'}
        onClick={() => { setServer('checking'); setVersion(undefined); setRound((r) => r + 1); }}
      >
        <span className="browser-badge-mark" aria-hidden="true">{text.mark}</span>
        <strong>R server</strong>
        <span>{text.label}</span>
      </button>
      <table className="storage-table r-version" aria-label="What the R server runs">
        <tbody>
          {rows.map(([name, v]) => <tr key={name}><td>{name}</td><td>{v}</td></tr>)}
        </tbody>
      </table>
    </>
  );
}

const readOldCopies = (): BrowserCopy[] => listBrowserCopies().filter((c) => c.id !== 'current');

/** Frees storage: the start-up copy and set-aside text go, after asking and offering each as a download. */
function OldCopies({ onDeleted }: { onDeleted: () => void }) {
  const [copies, setCopies] = useState(readOldCopies);
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <p>
        <button disabled={copies.length === 0} title={copies.length === 0 ? 'There are no old copies.' : undefined} onClick={() => { setCopies(readOldCopies()); setAsking(true); }}>
          Delete old copies…
        </button>
      </p>
    );
  }
  return (
    <div role="group" aria-label="Delete old copies">
      <p>These may be the only copy of older work. The current recovery copy is kept.</p>
      <ul>
        {copies.map((c) => (
          <li key={c.id}>
            {c.label} ({formatBytes(c.text.length * 2)}){' '}
            <button onClick={() => downloadBlob(new Blob([c.text], { type: 'application/json' }), c.filename)} aria-label={`Download ${c.label}`}>Download</button>
          </li>
        ))}
      </ul>
      <p>
        <button onClick={() => { deleteOldCopies(); setCopies(readOldCopies()); setAsking(false); onDeleted(); }}>Delete</button>{' '}
        <button onClick={() => setAsking(false)}>Cancel</button>
      </p>
    </div>
  );
}

function MemoryTab() {
  const [usage, setUsage] = useState(readUsage);
  const { settings } = usePreferences();
  const { autosaveOk } = useRecovery();
  const [savedAt] = useState(readSavedAt);
  const [heap] = useState(heapUsage);
  const pct = usage ? Math.min(100, (usage.appBytes / ASSUMED_LIMIT_BYTES) * 100) : 0;
  return (
    <>
      <p>
        <strong>Autosave</strong>{' '}
        {!settings.autosave ? 'is off.' : !autosaveOk ? 'is failing: the browser refused to store the project.' : savedAt !== null ? `is on; last saved at ${clockTime(savedAt)}.` : 'is on; nothing saved yet.'}
      </p>
      {!usage ? (
        <p>Browser storage cannot be read.</p>
      ) : (
        <>
          <p>
            <strong>{formatBytes(usage.appBytes)}</strong> of about {formatBytes(ASSUMED_LIMIT_BYTES)} localStorage used (limit approximate).
          </p>
          <div className="storage-bar" role="img" aria-label={`${pct.toFixed(1)} percent of the assumed limit used`}><div style={{ width: `${pct}%` }} /></div>
          <details className="storage-items">
            <summary>Items ({usage.rows.length})</summary>
            <table className="storage-table">
              <thead><tr><th>Item</th><th>Size</th></tr></thead>
              <tbody>
                {usage.rows.map((r) => <tr key={r.key}><td title={r.key}>{keyName(r.key)}</td><td>{formatBytes(r.bytes)}</td></tr>)}
                {usage.rows.length === 0 && <tr><td colSpan={2} className="muted">Nothing stored.</td></tr>}
              </tbody>
            </table>
          </details>
          <OldCopies onDeleted={() => setUsage(readUsage())} />
        </>
      )}
      {heap && <p><strong>Page memory:</strong> {formatBytes(heap.used)} of {formatBytes(heap.limit)} (JavaScript heap).</p>}
    </>
  );
}

/** How many health checks the ping times, after one to warm up the connection. */
const PING_REPEATS = 10;

interface Timed { mean: number; se: number; n: number }

/** Independent steps: the totals add and the standard errors add in quadrature. */
const totalOf = (rows: readonly Timed[]): Timed => ({
  mean: rows.reduce((sum, r) => sum + r.mean, 0),
  se: Math.sqrt(rows.reduce((sum, r) => sum + r.se ** 2, 0)),
  n: 0,
});

/**
 * Starts when the tab opens (the tab is mounted only while shown), and stops if it closes first. The browser steps come first (they keep
 * the page busy), then the ping and the benchmark of the R server, which R runs and times while the page waits. A part of the R server
 * is NA when the server does not answer ("…" until it is asked); no benchmark is asked for when the ping is not answered.
 */
function BenchmarkTab() {
  const [results, setResults] = useState<Partial<Record<BenchStep['id'], BenchResult>>>({});
  const [failed, setFailed] = useState(false);
  const [ping, setPing] = useState<Timed | null | undefined>(undefined);
  const [rBench, setRBench] = useState<RBenchmark | null | undefined>(undefined);
  const steps = benchSteps();
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        await runBenchmark((r) => { if (!cancelled) setResults((t) => ({ ...t, [r.id]: r })); }, () => cancelled);
      } catch {
        if (!cancelled) setFailed(true);
      }
      if (cancelled) return;
      const times = await pingStatsServer(PING_REPEATS, controller.signal);
      if (cancelled) return;
      setPing(times ? { ...meanSe(times), n: times.length } : null);
      const bench = times ? await fetchStatsBenchmark(controller.signal) : null;
      if (!cancelled) setRBench(bench);
    })();
    return () => { cancelled = true; controller.abort(); };
  }, []);
  const browserRows = steps.flatMap((s) => results[s.id] ?? []);
  const rSteps = rBench?.steps ?? [];
  const runs = new Set([...steps.map((s) => s.n), ...(ping ? [ping.n] : []), ...rSteps.map((s) => s.n)]);
  const slowest = Math.max(1, ...browserRows.map((r) => r.mean), ping?.mean ?? 0, ...rSteps.map((s) => s.mean));
  const ms = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString());
  const timeText = (t: Timed) => `${ms(t.mean)} ± ${ms(t.se)} ms`;
  const bar = (t: Timed | undefined) => <td className="bench-bar" aria-hidden="true">{t && <div style={{ width: `${(100 * t.mean) / slowest}%` }} />}</td>;
  const pending = (v: null | undefined) => <span className="muted">{v === undefined ? '…' : 'NA'}</span>;
  return (
    <>
      {failed && <p>The benchmark could not run in this browser.</p>}
      <table className="storage-table bench-table">
        <thead><tr><th /><th /><th className="muted small">M ± SE{runs.size === 1 ? `, n = ${[...runs][0]}` : ''}</th></tr></thead>
        <tbody>
          <tr className="bench-group"><th colSpan={3}>This browser</th></tr>
          {steps.map((s) => {
            const r = results[s.id];
            return (
              <tr key={s.id}>
                <td>{s.label}</td>
                {bar(r)}
                <td title={r ? `mean ± standard error of ${r.n} runs` : undefined}>{r ? timeText(r) : failed ? '' : 'running…'}</td>
              </tr>
            );
          })}
          {browserRows.length === steps.length && <tr className="bench-total"><td>Total</td><td /><td>{timeText(totalOf(browserRows))}</td></tr>}
          <tr className="bench-group"><th colSpan={3}>R server</th></tr>
          <tr>
            <td>Ping: health check, to R and back</td>
            {bar(ping ?? undefined)}
            <td title={ping ? `mean ± standard error of ${ping.n} round trips from this browser` : undefined}>{ping ? timeText(ping) : pending(ping)}</td>
          </tr>
          {rBench ? (
            rSteps.map((s) => (
              <tr key={s.id}>
                <td>{s.label}{s.gflops !== null && <span className="muted"> · {s.gflops.toFixed(2)} GFLOP/s</span>}</td>
                {bar(s)}
                <td title={`mean ± standard error of ${s.n} runs, timed by R`}>{timeText(s)}</td>
              </tr>
            ))
          ) : (
            <tr><td>Benchmark in R</td><td /><td>{pending(rBench)}</td></tr>
          )}
          {/* The total of the R server part: the ping (timed here) and the workloads (timed by R). The benchmark is asked for only when the ping was answered. */}
          {rBench && ping && <tr className="bench-total"><td>Total, with ping</td><td /><td>{timeText(totalOf([ping, ...rSteps]))}</td></tr>}
        </tbody>
      </table>
    </>
  );
}

/** The browser (and whether it is recent enough), the computer and the screen. */
function BrowserTab() {
  const [system] = useState(readSystemInfo);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void storagePersisted().then((p) => { if (alive) setPersisted(p); });
    return () => { alive = false; };
  }, []);
  const { browser } = system;
  return (
    <>
      <p className={`browser-badge ${browser.supported === true ? 'ok' : browser.supported === false ? 'bad' : 'unknown'}`} title={browser.supported === null ? 'Not recognised: cannot be checked against the minimum' : browser.supported ? 'Meets the minimum' : 'Older than the minimum: parts of the app may not work'}>
        <span className="browser-badge-mark" aria-hidden="true">{browser.supported === true ? '✓' : browser.supported === false ? '✗' : '?'}</span>
        <strong>{browser.text}</strong>
        <span>{browser.supported === true ? 'meets the minimum' : browser.supported === false ? 'too old' : 'not recognised'}</span>
      </p>
      <h3>Minimum browser</h3>
      <p>
        {MIN_BROWSERS.flatMap((r) => [{ label: r.label, min: r.min }, ...(r.also ? [{ label: r.also.label, min: r.min }] : [])])
          .map((r) => `${r.label} ${r.min[0]}${r.min[1] ? `.${r.min[1]}` : ''}`)
          .join(', ')}{' '}
        or newer.
      </p>
      <h3>This computer</h3>
      <table className="storage-table">
        <tbody>
          <tr><td>Required features</td><td>{system.missing.length === 0 ? 'all present' : `missing: ${system.missing.join(', ')}`}</td></tr>
          {system.limited.length > 0 && <tr><td>Optional features</td><td>{system.limited.join('; ')}</td></tr>}
          {system.threads !== null && <tr><td>CPU threads</td><td>{system.threads}</td></tr>}
          {system.deviceMemoryGb !== null && <tr><td>Device memory</td><td>{system.deviceMemoryGb >= 8 ? '8 GB or more' : `about ${system.deviceMemoryGb} GB`}</td></tr>}
          <tr><td>Screen</td><td>{system.screen}</td></tr>
          {persisted !== null && <tr><td>Storage kept</td><td>{persisted ? 'protected from clean-up' : 'may be cleared by the browser when space is low'}</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function readUsage(): StorageUsage | null {
  try { return measureLocalStorage(); } catch { return null; }
}

function readSavedAt(): number | null {
  try { return parseMeta(localStorage.getItem(AUTOSAVE_META_KEY))?.savedAt ?? null; } catch { return null; }
}

/**
 * A window with the program's version and credits, in tabs: About, News (plans and dated news), browser, R (the statistics engine),
 * memory and a benchmark.
 * It opens when the app starts unless "Don't show at start" is ticked (here or in Settings).
 */
export function InfoDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<TabId>('about');
  const { settings, updateSettings } = usePreferences();
  const roving = useRoving(TABS.map(() => true), TABS.findIndex((t) => t.id === tab), (i) => setTab(TABS[i].id));
  return (
    <DialogWindow title="Info" onClose={onClose}>
        <div className="format-tabs info-tabs" role="tablist" aria-label="Info" {...roving.groupProps}>
          {TABS.map((t, i) => (
            <button key={t.id} id={`info-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="info-panel" {...roving.itemProps(i)} className={`format-tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="modal-body modal-pad info-view" id="info-panel" role="tabpanel" aria-labelledby={`info-tab-${tab}`}>
          {tab === 'about' && <AboutTab />}
          {tab === 'news' && <NewsTab />}
          {tab === 'r' && <RTab />}
          {tab === 'memory' && <MemoryTab />}
          {tab === 'browser' && <BrowserTab />}
          {tab === 'benchmark' && <BenchmarkTab />}
        </div>
        <div className="modal-foot">
          <label className="choice-label info-start-check">
            <input type="checkbox" checked={!settings.aboutAtStart} onChange={(e) => updateSettings({ aboutAtStart: !e.target.checked })} /> Don't show at start
          </label>
          <button className="primary" onClick={onClose}>Close</button>
        </div>
    </DialogWindow>
  );
}
