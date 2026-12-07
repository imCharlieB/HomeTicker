import { useAppContext } from '../AppContext'
import { computeDisplayErrors } from './helpers'

export default function DisplayPage() {
  const { config, updateConfigSection, commitConfig } = useAppContext()

  function resetMonitor() {
    commitConfig(current => ({
      ...current,
      monitor: { ...current.monitor, mode: 'single', width: 0, height: 0 },
    }))
  }
  const displayErrors = computeDisplayErrors(config)

  return (
    <article className="page-card">
      <div className="section-heading">
        <div>
          <p className="section-kicker">Display</p>
          <h2>Monitor settings</h2>
        </div>
      </div>

      <div className="field-grid field-grid-2">
        <label className="field">
          <span>Monitor mode</span>
          <select value={config.monitor.mode} onChange={(event) => updateConfigSection('monitor', 'mode', event.target.value)}>
            <option value="single">Single</option>
            <option value="dual">Dual</option>
          </select>
          {displayErrors.mode ? <small className="field-error">{displayErrors.mode}</small> : null}
        </label>

        <label className="field">
          <span>{config.monitor.mode === 'dual' ? 'Width (per monitor)' : 'Width'}</span>
          <input type="number" value={config.monitor.width} onChange={(event) => updateConfigSection('monitor', 'width', Number(event.target.value))} />
          {displayErrors.width ? <small className="field-error">{displayErrors.width}</small> : null}
          {config.monitor.mode === 'dual' ? <small className="field-help">Total span: {config.monitor.width * 2}px</small> : null}
          <small className="field-help">Width of the ticker layout in pixels. Set to 0 to use the display's own screen width.</small>
        </label>

        <label className="field">
          <span>Height</span>
          <input type="number" value={config.monitor.height} onChange={(event) => updateConfigSection('monitor', 'height', Number(event.target.value))} />
          {displayErrors.height ? <small className="field-error">{displayErrors.height}</small> : null}
          <small className="field-help">Height of the ticker bar in pixels. Set to 0 to use the browser window height.</small>
        </label>

        <div className="field field-full" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="button-secondary" onClick={resetMonitor}>
            Reset to defaults
          </button>
          <small className="field-help" style={{ width: '100%' }}>Reset clears mode back to single and sets width and height to 0.</small>
        </div>

        <div className="field field-full" style={{ marginTop: '0.5rem' }}>
          <p className="section-kicker">Layout</p>
        </div>

        <label className="field field-full">
          <span>Layout mode</span>
          <select value={config.layout.mode} onChange={(e) => updateConfigSection('layout', 'mode', e.target.value)}>
            <option value="unified-scroll">Unified Scroll</option>
            <option value="grid">Grid</option>
          </select>
          <small className="field-help">Unified Scroll: ticker fills the full display. Grid: divide the screen into configurable panel slots.</small>
        </label>

        {config.layout.mode === 'grid' && (() => {
          const haPanel = config.layout.panels.find(p => p.type === 'ha')
          const newsPanel = config.layout.panels.find(p => p.type === 'news')

          function setPanelPosition(type, position) {
            let panels = config.layout.panels.filter(p => p.type !== type)
            if (position) panels = [...panels, { id: type, type, position, size: 20, enabled: true }]
            updateConfigSection('layout', 'panels', panels)
          }

          function setPanelSize(type, size) {
            const panels = config.layout.panels.map(p => p.type === type ? { ...p, size } : p)
            updateConfigSection('layout', 'panels', panels)
          }

          return (
            <>
              <div className="field field-full"><p className="section-kicker" style={{ marginBottom: 0 }}>Panels</p></div>

              <label className="field">
                <span>Home Assistant</span>
                <select value={haPanel?.position || ''} onChange={(e) => setPanelPosition('ha', e.target.value)}>
                  <option value="">In ticker (default)</option>
                  <option value="bottom">Own panel — bottom</option>
                  <option value="top">Own panel — top</option>
                  <option value="left">Own panel — left</option>
                  <option value="right">Own panel — right</option>
                </select>
                <small className="field-help">Show HA cards in a dedicated section instead of the ticker scroll.</small>
              </label>

              {haPanel && (
                <label className="field">
                  <span>HA panel size (%)</span>
                  <input type="number" min="5" max="95" value={haPanel.size}
                    onChange={(e) => setPanelSize('ha', Number(e.target.value))} />
                  <small className="field-help">How much of the screen height (top/bottom) or width (left/right) this panel occupies.</small>
                </label>
              )}

              <label className="field">
                <span>News</span>
                <select value={newsPanel?.position || ''} onChange={(e) => setPanelPosition('news', e.target.value)}>
                  <option value="">In ticker (default)</option>
                  <option value="bottom">Own panel — bottom</option>
                  <option value="top">Own panel — top</option>
                  <option value="left">Own panel — left</option>
                  <option value="right">Own panel — right</option>
                </select>
                <small className="field-help">Show news headlines in a dedicated section. When active, news is suppressed from the main ticker. Requires "Show news" to be enabled on at least one league.</small>
              </label>

              {newsPanel && (
                <label className="field">
                  <span>News panel size (%)</span>
                  <input type="number" min="5" max="95" value={newsPanel.size}
                    onChange={(e) => setPanelSize('news', Number(e.target.value))} />
                  <small className="field-help">How much of the screen height (top/bottom) or width (left/right) this panel occupies.</small>
                </label>
              )}
            </>
          )
        })()}

      </div>
    </article>
  )
}
