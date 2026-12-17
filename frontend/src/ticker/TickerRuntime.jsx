import { memo, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './TickerRuntime.css'
import './TickerCards.css'
import haIcon from '../assets/home-assistant-icon.png'  // official Home Assistant icon (brands.home-assistant.io) for the lower-third mark while the HOME cards are on
import WireframeCard, { BoardCard } from './WireframeCards.jsx'
import BaseballCard from './BaseballCard.jsx'
import GameCard from './GameCard.jsx'
import NewsCard from './NewsCard.jsx'
import { newsLogoCandidates } from './newsLogo.js'
import { sanitizeHexColor, rgbaFromHex, hexToRgb, resolveLeagueLogoUrl as resolveLeagueLogo } from './cardHelpers.js'
import { useHASensors, renderEntityValue, haIconFor, haColorFor, WEATHER_ICON_MAP, HATickerCards } from './haHelpers.js'

// ── TickerRuntime-only helpers ───────────────────────────────────────────────

function cssToken(value, fallback = 'unknown') {
  const token = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return token || fallback
}

const WIREFRAME_STYLES = new Set(['slab', 'spine', 'digits', 'marquee'])
const DARK_BASE = '#0e1014'

function tintFor(hex, mode) {
  if (mode === 'neutral') {
    return { wash: 'linear-gradient(160deg,#1b1e25,#101218)', bar: '#39404c', dot: hex || '#5b6473', text: '#e9ebef' }
  }
  if (mode === 'accent') {
    return { wash: 'linear-gradient(160deg,#171a21,#0f1115)', bar: hex || '#5b6473', dot: hex || '#5b6473', text: '#f3f4f7' }
  }
  // full — team color drives wash
  const A = hexToRgb(hex), D = hexToRgb(DARK_BASE)
  const mix = (av, dv, k) => Math.round(av * k + dv * (1 - k))
  const m84 = A && D ? `rgb(${mix(A.r, D.r, 0.84)},${mix(A.g, D.g, 0.84)},${mix(A.b, D.b, 0.84)})` : DARK_BASE
  const m46 = A && D ? `rgb(${mix(A.r, D.r, 0.46)},${mix(A.g, D.g, 0.46)},${mix(A.b, D.b, 0.46)})` : DARK_BASE
  return { wash: `linear-gradient(160deg,${m84},${m46})`, bar: hex, dot: hex, text: '#ffffff' }
}

function cardColorVars(game) {
  const mode = game?.colorMode || 'full'
  const aHex = sanitizeHexColor(game?.teams?.away?.palette?.primary) || ''
  const hHex = sanitizeHexColor(game?.teams?.home?.palette?.primary) || ''
  const ta = tintFor(aHex, mode)
  const th = tintFor(hHex, mode)
  return {
    '--wash-a': ta.wash, '--wash-h': th.wash,
    '--bar-a': ta.bar,  '--bar-h': th.bar,
    '--dot-a': ta.dot,  '--dot-h': th.dot,
    '--txt-a': ta.text, '--txt-h': th.text,
    '--ca': aHex || '#5b6473', '--ch': hHex || '#5b6473',
  }
}

function runtimeCardStyle(game, useTeamCardColors = false) {
  const isWireframe = WIREFRAME_STYLES.has(game?.cardStyle) || game?.isRacing

  // Standard/large-logo team accent vars (used by TickerRuntime.css rules)
  let teamVars = null
  if (useTeamCardColors && !game?.isRacing) {
    const homePrimary = sanitizeHexColor(game?.teams?.home?.palette?.primary || game?.teams?.home?.color)
    if (homePrimary) {
      const rgb = hexToRgb(homePrimary)
      // Pre-compute color-mix so the GPU rasterizer never has to evaluate it per tile.
      const gradStart = rgb
        ? `rgb(${Math.round(0x0f * 0.72 + rgb.r * 0.28)},${Math.round(0x13 * 0.72 + rgb.g * 0.28)},${Math.round(0x20 * 0.72 + rgb.b * 0.28)})`
        : null
      teamVars = {
        '--card-accent': homePrimary,
        '--card-accent-soft': rgbaFromHex(homePrimary, 0.24),
        '--card-accent-glow': rgbaFromHex(homePrimary, 0.34),
        ...(gradStart ? { '--card-gradient-start': gradStart } : {}),
      }
    }
  }

  if (!isWireframe) return teamVars || undefined
  return { ...teamVars, ...cardColorVars(game) }
}

// Only used for standard / large-logo cardStyles — wireframe styles dispatch in MemoizedCard.
function pickCardComponent(game) {
  const sport = String(game?.sport || '').toLowerCase()
  if (sport === 'news') return NewsCard
  if (sport === 'baseball') return BaseballCard
  return GameCard
}

function LeagueMark({ league, leagueId, logo }) {
  // a hand-placed logos/leagues/{leagueId}.png wins, then the resolved logo; a candidate that fails to load is skipped
  const [failed, setFailed] = useState([])
  const src = newsLogoCandidates(leagueId, logo).find((u) => !failed.includes(u)) || ''
  const label = src ? '' : String(league || '')
  const key = src || (label ? `t:${label}` : '')
  // The white box NEVER changes size. When the league changes the old mark fades out, then the new one spins in; while there is nothing to
  // show (between leagues) the last mark simply stays, so the box can never collapse.
  const [layers, setLayers] = useState(() => [{ key, src, label, first: true }])
  useEffect(() => {
    if (!key) return undefined
    setLayers((cur) => (cur[cur.length - 1]?.key === key ? cur : [...cur.slice(-1), { key, src, label, first: false }]))
    const t = setTimeout(() => setLayers((cur) => cur.slice(-1)), 400)
    return () => clearTimeout(t)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="l3-box">
      {layers.map((l, i) => {
        const last = i === layers.length - 1
        return (
          <span key={l.key || 'empty'} className={`l3-layer ${last ? (l.first ? 'in first' : 'in') : 'out'}`}>
            {l.src
              ? <img className="l3-img" src={l.src} alt={league} onError={() => setFailed((f) => [...f, l.src])} />
              : l.label ? <span className="l3-badge">{l.label}</span> : null}
          </span>
        )
      })}
    </span>
  )
}

// ── Alert overlay ─────────────────────────────────────────────────────────────
const ALERT_LEVEL_COLOR = { info: '#7CF29B', warning: '#f0b429', critical: '#e03344' }

function AlertOverlay() {
  const [alerts, setAlerts] = useState([])

  useEffect(() => {
    let cancelled = false
    const poll = async () => {
      try {
        const res = await fetch('/api/v1/alerts')
        if (res.ok && !cancelled) setAlerts(await res.json())
      } catch {}
    }
    poll()
    const id = setInterval(poll, 5000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  if (alerts.length === 0) return null
  return (
    <div className="ha-alert-overlay" role="alert">
      {alerts.slice(0, 3).map(alert => (
        <div
          key={alert.id}
          className="ha-alert"
          style={{ '--alert-color': ALERT_LEVEL_COLOR[alert.level] ?? ALERT_LEVEL_COLOR.info }}
        >
          <span className="ha-alert-msg">{alert.message}</span>
        </div>
      ))}
    </div>
  )
}

// ── Corner sensor widgets ─────────────────────────────────────────────────────
const CORNER_POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']

function SensorCornerWidgets({ haSensors, sensorValues }) {
  return CORNER_POSITIONS.map(pos => {
    const sensors = haSensors.filter(s => s.position === pos)
    if (sensors.length === 0) return null
    return (
      <div key={pos} className={`ha-corner-widget ha-corner-widget-${pos}`}>
        {sensors.map(sensor => {
          const live = sensorValues[sensor.entityId]
          const label = sensor.label || sensor.entityId.split('.').pop().replace(/_/g, ' ')
          return (
            <div key={sensor.entityId} className="ha-corner-item">
              <span className="ha-corner-label">{label}</span>
              <span className="ha-corner-value">
                {renderEntityValue(live, sensor, 'ha-corner-unit')}
              </span>
            </div>
          )
        })}
      </div>
    )
  })
}

function LowerThird({ clockFormat, haSlotActive, leagueName, leagueId, leagueLogo }) {
  const timeRef = useRef(null)

  useEffect(() => {
    const fmt = { hour: 'numeric', minute: '2-digit', hour12: clockFormat !== '24h' }
    const update = () => {
      if (timeRef.current) timeRef.current.textContent = new Date().toLocaleTimeString([], fmt)
    }
    update()
    // Display is HH:MM — update once per minute, aligned to the clock minute boundary.
    // This reduces DOM writes from 60/minute to 1/minute, eliminating per-second jank.
    const now = new Date()
    const msToNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds()
    let intervalId
    const timeoutId = setTimeout(() => {
      update()
      intervalId = setInterval(update, 60_000)
    }, msToNextMinute)
    return () => { clearTimeout(timeoutId); clearInterval(intervalId) }
  }, [clockFormat])

  return (
    <div className="ticker-runtime-lower l3-insert" aria-label="Lower third">
      <LeagueMark
        league={haSlotActive ? 'HOME' : leagueName}
        leagueId={haSlotActive ? '' : leagueId}
        logo={haSlotActive ? haIcon : leagueLogo}
      />
      <span className="l3-time" ref={timeRef} />
    </div>
  )
}

// ── MemoizedCard — stable article wrapper ────────────────────────────────────
// Defined at module scope (not inside TickerRuntime) so React sees the same
// component type across renders. memo() prevents re-render when game data,
// isSoloSlate, and renderLeague haven't changed — keeping <img> DOM nodes alive
// so the browser never has to re-decode textures that are already in GPU memory.
const MemoizedCard = memo(function MemoizedCard({
  game, isSoloSlate, isDuoSlate, isFirstCardForMeasure,
  CardComponent, firstCardRef, renderLeague, leagueLogoUrl,
}) {
  const sportToken = cssToken(game?.sport, 'generic')
  const stateToken = cssToken(game?.state, 'unknown')
  const cardStyle = game?.cardStyle || 'standard'
  const isWireframe = WIREFRAME_STYLES.has(cardStyle) || game?.state === 'champion' || game?.state === 'bracket' // the champion and CFP bracket cards are the same in every style
  const colorMode = game?.colorMode || 'full'
  return (
    <article
      ref={isFirstCardForMeasure ? firstCardRef : null}
      className={[
        'ticker-runtime-card',
        `ticker-runtime-card-sport-${sportToken}`,
        `ticker-runtime-card-state-${stateToken}`,
        `ticker-runtime-card-style-${cardStyle}`,
        isSoloSlate ? 'ticker-runtime-card-solo' : '',
        isDuoSlate ? 'ticker-runtime-card-duo' : '',
        game?.isRacing ? 'ticker-runtime-card-racing' : '',
        game?.isRacing && isSoloSlate ? 'ticker-runtime-card-racing-solo' : '',
        game?.isLiveFeatured && !isWireframe ? `ticker-runtime-card-live ticker-runtime-card-live-${game.liveTheme || 'generic'}` : '',
        game?.useTeamCardColors && !isWireframe ? 'ticker-runtime-card-use-team-colors' : '',
        (isWireframe || game?.isRacing) ? `cm-${colorMode}` : '',
      ].filter(Boolean).join(' ')}
      style={runtimeCardStyle(game, game?.useTeamCardColors)}
      role="listitem"
      data-card-style={cardStyle}
      data-league={game?.leagueName || ''}
      data-logo={leagueLogoUrl || ''}
    >
      {game?.isLiveFeatured && !isWireframe ? (
        <p className="ticker-runtime-live-flag">LIVE</p>
      ) : null}
      {game?.isRacing ? (
        <BoardCard game={game} isSoloSlate={isSoloSlate} renderLeague={renderLeague} />
      ) : isWireframe ? (
        <WireframeCard game={game} />
      ) : (
        <CardComponent game={game} leagueLogoUrl={leagueLogoUrl} />
      )}
      {!isWireframe && !game?.isRacing ? (
        <p className="ticker-runtime-meta">{game.cardInfo}</p>
      ) : null}
    </article>
  )
})

// ── CSS-transition scroll helper ──────────────────────────────────────────────
// WAA (.animate()) is theoretically compositor-threaded but real-world Android
// WebView (Fully Kiosk) often falls back to main-thread, causing jank.
// CSS transitions for `transform` are more reliably compositor-threaded across
// Android WebView versions. offsetHeight read forces the start position to be
// applied before the transition begins (standard "stage then animate" pattern).
// How long before a league finishes scrolling the next league starts loading in the background. Long enough for the
// slowest lookup (the college slate takes ~1.5s), short enough that the data on screen is only seconds old.
const PREFETCH_LEAD_MS = 8000

function startScrollTransition(track, startX, endX, dur, onFinish) {
  track.style.transition = 'none'
  track.style.transform = `translateX(${startX}px)`
  // eslint-disable-next-line no-unused-expressions
  track.offsetHeight  // flush: apply start position before transition starts
  track.style.transition = `transform ${dur}ms linear`
  track.style.transform = `translateX(${endX}px)`
  let done = false
  const handler = (e) => {
    if (e.propertyName !== 'transform' || done) return
    done = true
    track.removeEventListener('transitionend', handler)
    onFinish()
  }
  track.addEventListener('transitionend', handler)
  return {
    cancel() {
      if (done) return
      done = true
      track.removeEventListener('transitionend', handler)
      track.style.transition = 'none'
      track.style.transform = ''
    }
  }
}

// Between two leagues in continuous mode the gap is twice the normal card gap, so a new league reads as new
const LEAGUE_GAP_FACTOR = 2
// A strip's slide is sized to the strip plus one more strip width of slack, so cards that grow mid-pass (news, fonts) are still covered
// without restarting it (a restart snaps it: the position read back lags the one on screen). Only a strip that more than doubles is restarted.
// (A never-ending 400000px slide jittered on the tablet.) Timed checks against the strip's real width decide the hand-over.
function slideEndX(width) { return -2 * width }

// Where a strip is right now (mid-slide), from its computed transform
function currentX(track) {
  const Matrix = window.DOMMatrixReadOnly || window.WebKitCSSMatrix
  if (!track || !Matrix) return NaN
  return new Matrix(getComputedStyle(track).transform).m41
}

// ── TickerRuntime ────────────────────────────────────────────────────────────

function TickerRuntime({
  leagues,
  displayLeague,
  renderLeague,
  brandLeague,
  payloadByLeagueId,
  games,
  themeTokens,
  shellStyle,
  boardWidth,
  config,
  watermarkUrl,
  homeAssistantBoard,
  initialPreFetchesComplete,
  sportsBoard,
  sessionKey,
  handoffGraceRef,
  scrolledThisSlotRef,
  leagueSlotStartTimeRef,
  currentSlotLeagueIdRef,
  onAdvance,
  onPrefetchNext,
  onHandoffCheck,
  haSlotActive,
  haRotateMs,
  nextLeague,
  nextGames,
  nextIsHa,
}) {
  const [watermarkSize, setWatermarkSize] = useState('82%')
  const sensorValues = useHASensors()
  // Two strips ("lanes") take turns: in continuous mode the outgoing league keeps its own strip and running slide, untouched, while the
  // other strip starts the next slot. trackRef always points at the active lane.
  const [activeLane, setActiveLane] = useState(0)
  const activeLaneRef = useRef(0)
  const laneEls = useRef([null, null])
  const [laneRefSetters] = useState(() => [(el) => { laneEls.current[0] = el }, (el) => { laneEls.current[1] = el }])
  const trackRef = useMemo(() => ({ get current() { return laneEls.current[activeLaneRef.current] }, set current(_v) {} }), [])
  const [outgoing, setOutgoing] = useState(null)   // { lane, ha, games, renderLeague, brandLogoUrl } while the previous slot slides off
  const outgoingRef = useRef(null)
  const outgoingAnimRef = useRef(null)
  const gamesRef = useRef(games)
  const laneSnapshotRef = useRef({})
  // The HA cards can get wider after the first measure (sensor data arriving, fonts, a slower Pi): when the track's real width changes the scroll is restarted so its distance always covers the full width
  const [haTrackWidth, setHaTrackWidth] = useState(0)
  const haMeasuredRef = useRef(0)
  useEffect(() => {
    const track = trackRef.current
    if (!haSlotActive || !track || typeof ResizeObserver === 'undefined') return undefined
    const obs = new ResizeObserver(() => {
      const w = Math.round(track.scrollWidth)
      if (Math.abs(w - haMeasuredRef.current) > 60) setHaTrackWidth(w)  // small changes (a temperature, a time) must not restart the scroll
    })
    obs.observe(track)
    return () => obs.disconnect()
  }, [haSlotActive, activeLane]) // eslint-disable-line react-hooks/exhaustive-deps
  // kept current for the animation effects below (this layout effect is declared first, so it runs before them)
  const snapshotLogoUrl = resolveLeagueLogo(brandLeague, payloadByLeagueId[brandLeague?.id])
  useLayoutEffect(() => {
    activeLaneRef.current = activeLane
    gamesRef.current = games
    laneSnapshotRef.current = { renderLeague, brandLogoUrl: snapshotLogoUrl }   // what the outgoing lane keeps showing after the hand-over
  })
  const haSensors = homeAssistantBoard?.haSensors ?? []
  const shellRef = useRef(null)
  const windowRef = useRef(null)
  const firstCardRef = useRef(null)
  const animRef = useRef(null)
  const backupTimerRef = useRef(null)
  // Measured container dimensions — state drives watermark layout (needs re-render); width ref drives animation (must not re-render).
  // Init from window.innerWidth/innerHeight so the very first render uses the actual browser size, not the config value.
  const [containerWidth, setContainerWidth] = useState(() => window.innerWidth || boardWidth || 1920)
  const [containerHeight, setContainerHeight] = useState(() => window.innerHeight || Number(config?.monitor?.height) || 380)
  const containerWidthRef = useRef(containerWidth)
  const [watermarkImageRatio, setWatermarkImageRatio] = useState(1)

  const onAdvanceRef = useRef(onAdvance)
  useEffect(() => { onAdvanceRef.current = onAdvance }, [onAdvance])
  const onPrefetchNextRef = useRef(onPrefetchNext)
  useEffect(() => { onPrefetchNextRef.current = onPrefetchNext }, [onPrefetchNext])
  const prefetchTimerRef = useRef(null)
  const continuous = sportsBoard?.continuousScroll !== false
  const [handoffCycle, setHandoffCycle] = useState(0)
  // Continuous mode: when the next slot is fetched (a few seconds before the hand-over) its cards are built in the idle strip, parked just off
  // the right edge, so the hand-over only has to start that strip moving. Building them at the hand-over made the old strip hitch on the tablet.
  const [prebuild, setPrebuild] = useState(false)
  const handoffAtRef = useRef(0)
  // The pass that is on screen now. When its cards change mid-pass (news or fresh games arriving, the HA cards growing) the scroll is
  // extended from where it is instead of restarting from the right edge, which was a visible jump.
  const runRef = useRef(null)
  const extendRun = (run) => {
    const track = trackRef.current
    const x = currentX(track)
    const width = track ? track.scrollWidth : 0
    if (!Number.isFinite(x) || width < 10) return false
    // the strip outgrew its slack (rare): only then is the slide restarted, from where it is
    if (run.endX > -width - 50 && animRef.current) {
      animRef.current.cancel()
      run.endX = slideEndX(width)
      animRef.current = startScrollTransition(track, x, run.endX, Math.round((x - run.endX) / run.speed * 1000), run.doAdvance)
    }
    const limit = run.continuous ? containerWidthRef.current - run.gap * LEAGUE_GAP_FACTOR : 0
    const handMs = Math.max(0, Math.round((x + width - limit) / run.speed * 1000))
    if (backupTimerRef.current) clearTimeout(backupTimerRef.current)
    backupTimerRef.current = setTimeout(run.doAdvance, handMs)
    if (!run.prefetched) {
      if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current)
      prefetchTimerRef.current = setTimeout(run.prefetch, Math.max(0, handMs - PREFETCH_LEAD_MS))
    }
    return true
  }
  // At hand-over, check the strip's real width: cards can get wider after the pass was timed (fonts finishing, images). If the last card is not
  // where it should be yet, keep this pass running a little longer instead of letting the next league slide in under it.
  const notClearYet = (run) => {
    const track = trackRef.current
    const x = currentX(track)
    if (!track || !Number.isFinite(x)) return false
    const limit = run.continuous ? containerWidthRef.current - run.gap * LEAGUE_GAP_FACTOR : 0
    return x + track.scrollWidth > limit + 4
  }
  // Continuous hand-over: the running slide moves to the outgoing lane (kept as it is) and the other lane becomes the active one
  const finishOutgoing = () => {
    const out = outgoingRef.current
    if (!out) return
    outgoingRef.current = null
    if (outgoingAnimRef.current) { outgoingAnimRef.current.cancel(); outgoingAnimRef.current = null }
    const el = laneEls.current[out.lane]
    if (el) { el.style.transition = 'none'; el.style.transform = ''; el.style.opacity = '0' }
    setOutgoing(null)
  }
  const handOver = (run) => {
    const lane = activeLaneRef.current
    const track = laneEls.current[lane]
    const x = currentX(track)
    const remainingMs = Number.isFinite(x) && track ? Math.max(0, Math.round((x + track.scrollWidth) / run.speed * 1000)) : 0
    const out = { lane, ha: run.kind === 'ha', games: gamesRef.current, ...laneSnapshotRef.current }
    outgoingRef.current = out
    outgoingAnimRef.current = animRef.current
    animRef.current = null
    run.outgoing = true
    setTimeout(() => { if (outgoingRef.current === out) finishOutgoing() }, remainingMs + 300)
    setOutgoing(out)
    setPrebuild(false)
    setActiveLane(1 - lane)
    handoffAtRef.current = Date.now()
    setHandoffCycle((c) => c + 1)
  }
  // park the idle strip, holding the next slot's cards, just off the right edge (where its slide will start)
  const parkedLaneRef = useRef(-1)
  const idleLane = continuous && prebuild && !(outgoing && outgoing.lane === 1 - activeLane) ? 1 - activeLane : -1
  useLayoutEffect(() => {
    if (idleLane < 0) return
    const el = laneEls.current[idleLane]
    if (!el) return
    el.style.transition = 'none'
    el.style.transform = `translateX(${containerWidthRef.current}px)`
    el.style.opacity = '1'
    parkedLaneRef.current = idleLane
  }, [idleLane])
  const sameRun = (run, kind, speed, gap) => Boolean(
    run && run.kind === kind && !run.advanced && run.cycle === handoffCycle && run.speed === speed && run.gap === gap && animRef.current,
  )
  const onHandoffCheckRef = useRef(onHandoffCheck)
  useEffect(() => { onHandoffCheckRef.current = onHandoffCheck }, [onHandoffCheck])

  // ── ResizeObserver — measure actual container, set --panel-height CSS var ──
  useEffect(() => {
    const shell = shellRef.current
    if (!shell) return
    const obs = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      containerWidthRef.current = width
      setContainerWidth(width)
      setContainerHeight(height)
      shell.style.setProperty('--panel-height', `${height}px`)
    })
    obs.observe(shell)
    return () => obs.disconnect()
  }, [])

  // ── Animation setup (synchronous pre-paint) ───────────────────────────────
  // WAA with literal pixel values — compositor thread, no CSS var() issue.
  // Stable track element (no key prop) + will-change: transform = compositor layer
  // survives across league changes; cancel + restart does NOT teardown the layer.
  //
  // Animation starts running immediately (track opacity:0). The image-preload effect
  // below simply sets opacity:1 once textures are decoded. This avoids pause/play
  // timing edge cases and keeps the code simple.
  // ── HA slot animation (separate effect — HA-only deps so sports dep changes don't restart it) ──
  useLayoutEffect(() => {
    if (!haSlotActive) return
    if (sameRun(runRef.current, 'ha', sportsBoard?.scrollSpeed ?? 110, sportsBoard?.cardGap ?? 50) && extendRun(runRef.current)) {
      haMeasuredRef.current = trackRef.current?.scrollWidth || haMeasuredRef.current
      return
    }
    runRef.current = null

    if (animRef.current) { animRef.current.cancel(); animRef.current = null }
    if (backupTimerRef.current) { clearTimeout(backupTimerRef.current); backupTimerRef.current = null }
    if (prefetchTimerRef.current) { clearTimeout(prefetchTimerRef.current); prefetchTimerRef.current = null }

    const track = trackRef.current
    if (!track) return

    track.style.opacity = '1'
    parkedLaneRef.current = -1
    const totalWidth = track.scrollWidth
    haMeasuredRef.current = totalWidth
    if (totalWidth < 10) {
      backupTimerRef.current = setTimeout(() => onAdvanceRef.current(), haRotateMs)
      return
    }
    const speed = sportsBoard?.scrollSpeed ?? 110
    const startX = containerWidthRef.current
    const endX = -totalWidth
    const scrollDist = startX - endX
    const dur = Math.max(3000, Math.round(scrollDist / speed * 1000))
    // continuous: hand over when the last card is one card-gap in from the right edge
    const handDur = continuous ? Math.max(1500, Math.round((totalWidth + (sportsBoard?.cardGap ?? 50) * LEAGUE_GAP_FACTOR) / speed * 1000)) : dur
    const run = { kind: 'ha', cycle: handoffCycle, speed, gap: sportsBoard?.cardGap ?? 50, continuous, advanced: false, prefetched: false }
    run.prefetch = () => { run.prefetched = true; onPrefetchNextRef.current?.(); if (continuous) startTransition(() => setPrebuild(true)) }
    const doHaAdvance = () => {
      if (run.advanced) { if (run.outgoing) finishOutgoing(); return }
      if (notClearYet(run) && extendRun(run)) return
      // the previous slot is still sliding off (a very short slot): wait for it, the next slot needs its lane
      if (continuous && outgoingRef.current) { backupTimerRef.current = setTimeout(doHaAdvance, 150); return }
      run.advanced = true
      if (backupTimerRef.current) { clearTimeout(backupTimerRef.current); backupTimerRef.current = null }
      if (continuous) handOver(run)
      onAdvanceRef.current()
    }
    run.doAdvance = doHaAdvance
    runRef.current = run
    run.endX = slideEndX(totalWidth)
    animRef.current = startScrollTransition(track, startX, run.endX, Math.round((startX - run.endX) / speed * 1000), doHaAdvance)
    backupTimerRef.current = setTimeout(doHaAdvance, continuous ? handDur : dur)
    prefetchTimerRef.current = setTimeout(run.prefetch, Math.max(handDur * 0.5, handDur - PREFETCH_LEAD_MS))
  }, [haSlotActive, haTrackWidth, haRotateMs, sportsBoard?.scrollSpeed, handoffCycle]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sports animation ──────────────────────────────────────────────────────
  useLayoutEffect(() => {
    if (haSlotActive) return  // HA effect owns the track when active
    const runNow = runRef.current
    if (
      sameRun(runNow, 'sports', sportsBoard?.scrollSpeed ?? 110, sportsBoard?.cardGap ?? 50)
      && runNow.leagueId === displayLeague?.id && runNow.session === sessionKey && runNow.boardWidth === boardWidth
      && initialPreFetchesComplete && games.length > 0 && extendRun(runNow)
    ) return
    runRef.current = null

    if (animRef.current) { animRef.current.cancel(); animRef.current = null }
    if (backupTimerRef.current) { clearTimeout(backupTimerRef.current); backupTimerRef.current = null }
    if (prefetchTimerRef.current) { clearTimeout(prefetchTimerRef.current); prefetchTimerRef.current = null }

    const track = trackRef.current
    if (!track) return

    // a strip built ahead of time already sits just off the right edge with its logos drawn: no need to hide it while they decode
    if (parkedLaneRef.current !== activeLaneRef.current) track.style.opacity = '0'
    parkedLaneRef.current = -1

    if (!displayLeague || !initialPreFetchesComplete || games.length === 0) {
      scrolledThisSlotRef.current = 0
      leagueSlotStartTimeRef.current = 0
      handoffGraceRef.current = Date.now() + 400
      setTimeout(() => onHandoffCheckRef.current(), 500)
      return
    }

    // No doubling — one clean pass through all cards right-to-left, then advance.
    // endX = -scrollWidth ensures every card fully exits the left edge before we advance.
    const totalWidth = track.scrollWidth
    if (totalWidth < 10) return

    const speed = sportsBoard?.scrollSpeed ?? 110
    const startX = containerWidthRef.current  // cards enter from right edge (measured)
    const endX = -totalWidth                  // last card fully off left before advance
    const scrollDist = startX - endX          // container width + totalWidth
    const dur = Math.max(3000, Math.round(scrollDist / speed * 1000))

    const cardGap = sportsBoard?.cardGap ?? 50
    track.style.setProperty('--ticker-card-gap', `${cardGap}px`)

    const leagueId = displayLeague.id
    currentSlotLeagueIdRef.current = leagueId
    leagueSlotStartTimeRef.current = performance.now()
    scrolledThisSlotRef.current = 0
    handoffGraceRef.current = Date.now() + 400

    // continuous: hand over when the last card is two card-gaps in from the right edge (its lane carries the rest off screen)
    const handDur = continuous ? Math.max(1500, Math.round((totalWidth + cardGap * LEAGUE_GAP_FACTOR) / speed * 1000)) : dur
    const run = { kind: 'sports', leagueId, session: sessionKey, boardWidth, cycle: handoffCycle, speed, gap: cardGap, continuous, advanced: false, prefetched: false }
    run.prefetch = () => { run.prefetched = true; onPrefetchNextRef.current?.(); if (continuous) startTransition(() => setPrebuild(true)) }
    const doAdvance = () => {
      if (run.advanced) { if (run.outgoing) finishOutgoing(); return }
      if (currentSlotLeagueIdRef.current !== leagueId) return
      if (notClearYet(run) && extendRun(run)) return
      if (continuous && outgoingRef.current) { backupTimerRef.current = setTimeout(doAdvance, 150); return }
      run.advanced = true
      if (backupTimerRef.current) { clearTimeout(backupTimerRef.current); backupTimerRef.current = null }
      if (continuous) handOver(run)
      onAdvanceRef.current()
      handoffGraceRef.current = Date.now() + 800
      setTimeout(() => onHandoffCheckRef.current(), 900)
    }

    run.doAdvance = doAdvance
    runRef.current = run
    run.endX = slideEndX(totalWidth)
    animRef.current = startScrollTransition(track, startX, run.endX, Math.round((startX - run.endX) / speed * 1000), doAdvance)
    backupTimerRef.current = setTimeout(doAdvance, continuous ? handDur : dur)
    prefetchTimerRef.current = setTimeout(run.prefetch, Math.max(handDur * 0.5, handDur - PREFETCH_LEAD_MS))

    setTimeout(() => onHandoffCheckRef.current(), 600)
  }, [displayLeague?.id, games.length, sessionKey, initialPreFetchesComplete, boardWidth, sportsBoard?.scrollSpeed, sportsBoard?.cardGap, handoffCycle]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Image preload + reveal ────────────────────────────────────────────────
  // Animation is already running; we just need to make the track visible once
  // all image textures are in GPU memory (prevents mid-animation decode flash).
  // 1500ms fallback so a slow/unreachable CDN never permanently hides the ticker.
  useEffect(() => {
    if (!displayLeague || !initialPreFetchesComplete || games.length === 0) return
    const leagueId = displayLeague.id
    let cancelled = false

    const revealTrack = () => {
      if (cancelled || currentSlotLeagueIdRef.current !== leagueId) return
      if (trackRef.current) trackRef.current.style.opacity = '1'
    }

    const imageUrls = []
    for (const game of games) {
      if (game?._spacer) continue
      if (game?.isRacing) {
        for (const entry of (game.racingEntries ?? [])) {
          if (entry?.flag?.href) imageUrls.push(entry.flag.href)
        }
      } else {
        if (game?.teams?.home?.logo) imageUrls.push(game.teams.home.logo)
        if (game?.teams?.away?.logo) imageUrls.push(game.teams.away.logo)
      }
    }
    const uniqueUrls = [...new Set(imageUrls.filter(Boolean))]

    if (uniqueUrls.length === 0) { revealTrack(); return }

    const fallbackTimer = setTimeout(revealTrack, 1500)
    Promise.all(
      uniqueUrls.map(url => {
        const img = new Image()
        img.src = url
        return img.decode ? img.decode().catch(() => {}) : new Promise(r => { img.onload = r; img.onerror = r })
      })
    ).then(() => { clearTimeout(fallbackTimer); revealTrack() })

    return () => { cancelled = true; clearTimeout(fallbackTimer) }
  }, [displayLeague?.id, games.length, initialPreFetchesComplete, handoffCycle]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Watermark image size measurement ─────────────────────────────────────
  useEffect(() => {
    if (!watermarkUrl) { setWatermarkSize('82%'); return }
    const img = new Image()
    img.onload = () => {
      const boardH = Number(config?.monitor?.height) || containerHeight
      const targetHeight = boardH * 0.85
      let sizePercent = (targetHeight / img.naturalHeight) * 100
      sizePercent = Math.max(60, Math.min(95, sizePercent))
      setWatermarkSize(`${sizePercent.toFixed(0)}%`)
      if (img.naturalHeight > 0) setWatermarkImageRatio(img.naturalWidth / img.naturalHeight)
    }
    img.src = watermarkUrl
  }, [watermarkUrl, config?.monitor?.height])

  // ── Render ────────────────────────────────────────────────────────────────

  const seamlessGames = games
  const hasEnabledLeagues = leagues.length > 0

  const brandLogoUrl = resolveLeagueLogo(brandLeague, payloadByLeagueId[brandLeague?.id])

  // Continuous mode: the league box in the corner switches when the new league's first card reaches it (it enters at the right edge while
  // the old league is still passing the box), not the moment the slot changes.
  const liveBrand = {
    ha: Boolean(haSlotActive),
    name: typeof renderLeague === 'string' ? renderLeague : (renderLeague?.name || renderLeague?.id || ''),
    id: brandLeague?.id,
    logo: brandLogoUrl,
  }
  const [shownBrand, setShownBrand] = useState(liveBrand)
  const brandKey = `${liveBrand.ha}|${liveBrand.id}|${liveBrand.name}|${liveBrand.logo}`
  useEffect(() => {
    const next = liveBrand
    if (!continuous || Date.now() - handoffAtRef.current > 3000) { setShownBrand(next); return undefined }
    const shell = shellRef.current
    const box = shell?.querySelector('.ticker-runtime-lower')
    const boxRight = box && shell ? box.getBoundingClientRect().right - shell.getBoundingClientRect().left : 0
    const speed = sportsBoard?.scrollSpeed ?? 110
    const timer = setTimeout(() => setShownBrand(next), Math.max(0, (containerWidthRef.current - boxRight) / speed * 1000))
    return () => clearTimeout(timer)
  }, [brandKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Divide the container into equal sections and center one copy in each section.
  // Pixel positions avoid the CSS percentage-of-remaining-space math that causes
  // wide watermark images to cluster together regardless of count.
  let watermarkPositions = 'center'
  let watermarkImages = 'none'
  let watermarkSizeCss = watermarkSize
  if (watermarkUrl) {
    const url = `url(${watermarkUrl})`
    const desiredCount = Math.max(1, sportsBoard?.watermarkCount ?? 2)
    // background-size is "auto <sizePercent>%" — height is sizePercent% of container height,
    // width scales automatically by aspect ratio. Subtract half the rendered width so each
    // copy is centered in its section rather than left-edge-aligned.
    let renderedH = containerHeight * (parseFloat(watermarkSize) / 100)
    let renderedW = renderedH * watermarkImageRatio
    // Cap count to however many copies actually fit without overlapping.
    const maxFit = renderedW > 0 ? Math.max(1, Math.floor(containerWidth / renderedW)) : desiredCount
    const count = Math.min(desiredCount, maxFit)
    const sectionW = containerWidth / count
    // A wide logo with no padding (e.g. the HomeTicker wordmark) can be wider than its section at that height:
    // shrink it to 90% of the section width so it is never cut off at the edges.
    const maxW = sectionW * 0.9
    if (renderedW > maxW && watermarkImageRatio > 0) {
      renderedW = maxW
      renderedH = maxW / watermarkImageRatio
      watermarkSizeCss = `${Math.round(renderedH)}px`
    }
    const positions = Array.from({ length: count }, (_, i) => {
      const sectionCenter = sectionW * (i + 0.5)
      return `${Math.round(sectionCenter - renderedW / 2)}px center`
    })
    watermarkPositions = positions.join(', ')
    watermarkImages = Array(count).fill(url).join(', ')
  }

  return (
    <main ref={shellRef} className={`ticker-runtime-shell ${themeTokens.modeClass}`} style={{ ...shellStyle, '--ticker-watermark-size': watermarkSizeCss }}>
      <AlertOverlay />
      {!hasEnabledLeagues && !haSlotActive ? (
        <p className="ticker-runtime-empty">Enable at least one league.</p>
      ) : (
        <section
          className="ticker-runtime-board"
          style={{
            '--ticker-watermark-images': watermarkImages,
            '--ticker-watermark-positions': watermarkPositions,
          }}
        >
          <div className="ticker-runtime-marquee-window" ref={windowRef}>
            {[0, 1].map((lane) => {
              const isActive = lane === activeLane
              const out = !isActive && outgoing && outgoing.lane === lane ? outgoing : null
              const next = lane === idleLane   // the next slot, built ahead of time
              const showHa = isActive ? haSlotActive : next ? Boolean(nextIsHa) : Boolean(out?.ha)
              const laneGames = isActive ? seamlessGames : next ? (nextIsHa ? [] : nextGames || []) : (out && !out.ha ? out.games : [])
              const laneLeague = isActive ? renderLeague : next ? nextLeague : out?.renderLeague
              const laneLogo = isActive ? brandLogoUrl : next ? resolveLeagueLogo(nextLeague, payloadByLeagueId[nextLeague?.id]) : out?.brandLogoUrl
              return (
                <div
                  key={lane}
                  className={`ticker-runtime-track${showHa ? ' ha-track' : ''}`}
                  ref={laneRefSetters[lane]}
                  role={isActive ? 'list' : undefined}
                  aria-hidden={isActive ? undefined : 'true'}
                  aria-label={isActive ? 'Ticker games' : undefined}
                >
                  {showHa
                    ? <HATickerCards homeAssistantBoard={homeAssistantBoard} sensorValues={sensorValues} />
                    : laneGames.map((item, index) => {
                    if (item && item._spacer) {
                      return (
                        <div
                          key={`spacer-${index}`}
                          style={{ width: `${item.width}px`, flexShrink: 0, height: '100%' }}
                          aria-hidden="true"
                        />
                      )
                    }

                    const game = item
                    const isSoloSlate = laneGames.length === 1
                    const isDuoSlate = laneGames.length === 2
                    // the same in every strip, so a card is not redrawn when its strip becomes active or outgoing
                    const isFirstCardForMeasure = index === 0
                    const CardComponent = (game?.isRacing || WIREFRAME_STYLES.has(game?.cardStyle))
                      ? null
                      : pickCardComponent(game)
                    const copyIdx = index < laneGames.length ? 0 : 1
                    const cardKey = `${copyIdx}-${game.id || `${game?.teams?.away?.id || ''}-${game?.teams?.home?.id || ''}-${game?.startTimeUtc || ''}`}`

                    return (
                      <MemoizedCard
                        key={cardKey}
                        game={game}
                        isSoloSlate={isSoloSlate}
                        isDuoSlate={isDuoSlate}
                        isFirstCardForMeasure={isFirstCardForMeasure}
                        CardComponent={CardComponent}
                        firstCardRef={firstCardRef}
                        renderLeague={laneLeague}
                        leagueLogoUrl={laneLogo}
                      />
                    )
                  })}
                </div>
              )
            })}
          </div>

          <SensorCornerWidgets haSensors={haSensors} sensorValues={sensorValues} />
        </section>
      )}
      <LowerThird clockFormat={config?.theme?.clockFormat ?? '12h'} haSlotActive={shownBrand.ha} leagueName={shownBrand.name} leagueId={shownBrand.id} leagueLogo={shownBrand.logo} />
    </main>
  )
}

export default memo(TickerRuntime)
