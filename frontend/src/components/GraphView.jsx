import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { api } from '../api.js'
import { plural } from '../lib/format.js'
import { criticalPathLinks, cycleLinks, downstream, layoutGraph, parseCycleParam, routePath, upstream } from '../lib/graph.js'
import { motionTokens } from '../arc/motion-tokens.ts'
import { useI18n } from '../i18n/index.jsx'
import { EmptyState, StatusBadge } from './ui.jsx'

const NODE_W = 190
const NODE_H = 58

function nodeClass(n) {
  if (n.status === 'done') return 'g-done'
  if (n.is_blocked) return 'g-blocked'
  if (n.status === 'in_progress') return 'g-progress'
  return 'g-todo'
}

// Room under the graph for the rejected link, which runs back below the nodes.
const CYCLE_MARGIN = 70

// The rejected link goes from a later column back to an earlier one, so it
// leaves the source's bottom edge, dips under every node, and enters the
// target from below. Returns the path and a point for its label.
function rejectedPath(link, positions, floor) {
  const a = positions.get(link.source)
  const b = positions.get(link.target)
  const ax = a.x + NODE_W / 2
  const bx = b.x + NODE_W / 2
  const ay = a.y + NODE_H
  const by = b.y + NODE_H + 2
  return {
    d: `M ${ax} ${ay} C ${ax} ${floor}, ${bx} ${floor}, ${bx} ${by}`,
    label: { x: (ax + bx) / 2, y: (ay + 6 * floor + by) / 8 },
  }
}

function truncate(s, n = 24) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

export default function GraphView({ project, graph, version, openTask, reload }) {
  const [selected, setSelected] = useState(null)
  const [fallbackCriticalPath, setFallbackCriticalPath] = useState(null)
  const layout = useMemo(
    () => layoutGraph(graph.nodes, graph.edges, { nodeWidth: NODE_W, nodeHeight: NODE_H, colWidth: 250, rowHeight: 84 }),
    [graph],
  )
  const nodesById = useMemo(() => new Map(graph.nodes.map((n) => [n.task_id, n])), [graph.nodes])
  const related = useMemo(() => {
    if (selected === null) return null
    return { up: upstream(selected, graph.edges), down: downstream(selected, graph.edges) }
  }, [selected, graph.edges])
  const [params, setParams] = useSearchParams()
  const reduceMotion = useReducedMotion()
  const { t } = useI18n()

  // Prefer critical_path returned directly by /graph; fall back to /reports if an older API omits it.
  useEffect(() => {
    if (graph.critical_path !== undefined || !project?.project_id) return
    let alive = true
    api.reports(project.project_id).then((r) => alive && setFallbackCriticalPath(r.critical_path)).catch(() => {})
    return () => {
      alive = false
    }
  }, [graph.critical_path, project?.project_id, version])

  const criticalData = graph.critical_path ?? fallbackCriticalPath
  const critical = useMemo(() => {
    const links = criticalPathLinks(criticalData?.tasks)
    if (!links || ![...links.nodes].every((id) => layout.positions.has(id))) return null
    return { ...links, total_days: criticalData.total_days, tasks: criticalData.tasks }
  }, [criticalData, layout])

  // A cycle rejected in the task dialog, passed as ?cycle=8,4,8. It is shown
  // only while every task in it is still on the graph.
  const cycle = useMemo(() => {
    const links = cycleLinks(parseCycleParam(params.get('cycle')))
    if (!links || ![...links.nodes].every((id) => layout.positions.has(id))) return null
    return { ...links, keys: new Set(links.existing.map((e) => `${e.source}-${e.target}`)) }
  }, [params, layout])
  const criticalActive = !cycle && params.get('focus') === 'critical' && Boolean(critical)

  // The rejection may come from links someone else added after this page
  // loaded, so fetch the graph again before showing the path.
  const cycleParam = params.get('cycle')
  useEffect(() => {
    if (cycleParam) reload?.()
  }, [cycleParam, reload])
  // Bring the loop into view when the graph is wider than the screen.
  const scroller = useRef(null)
  useEffect(() => {
    if ((!cycle && !criticalActive) || !scroller.current) return
    const first = scroller.current.querySelector(cycle ? '.node.g-cycle' : '.node.g-critical')
    first?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [cycle, criticalActive, reduceMotion])
  const pathShown = cycle && cycle.existing.every((e) => layout.routes.some((r) => r.source === e.source && r.target === e.target))
  const clearCycle = () => {
    const next = new URLSearchParams(params)
    next.delete('cycle')
    setParams(next, { replace: true })
  }
  const toggleCritical = () => {
    const next = new URLSearchParams(params)
    next.delete('cycle')
    if (criticalActive) next.delete('focus')
    else next.set('focus', 'critical')
    setSelected(null)
    setParams(next, { replace: true })
  }

  if (graph.nodes.length === 0) {
    return <EmptyState icon="bi-diagram-3" title={t('graphView.empty')}>{t('graphView.emptyHint')}</EmptyState>
  }

  const tone = (id) => {
    if (cycle) return cycle.nodes.has(id) ? 'g-cycle' : 'g-dim'
    if (criticalActive) return critical.nodes.has(id) ? 'g-critical' : 'g-dim'
    if (!related) return ''
    if (id === selected) return 'g-selected'
    if (related.up.has(id)) return 'g-up'
    if (related.down.has(id)) return 'g-down'
    return 'g-dim'
  }
  const edgeTone = (e) => {
    if (cycle || criticalActive) return 'e-dim'
    if (!related) return ''
    const inUp = (related.up.has(e.source) || e.source === selected) && (related.up.has(e.target) || e.target === selected)
    const inDown = (related.down.has(e.target) || e.target === selected) && (related.down.has(e.source) || e.source === selected)
    if (inUp) return 'e-up'
    if (inDown) return 'e-down'
    return 'e-dim'
  }
  const selectedNode = selected !== null ? nodesById.get(selected) : null

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body">
        <div className="d-flex flex-wrap gap-3 small mb-3 align-items-center">
          <span><span className="legend g-todo" />{t('status.todo')}</span>
          <span><span className="legend g-progress" />{t('status.in_progress')}</span>
          <span><span className="legend g-done" />{t('status.done')}</span>
          <span><span className="legend g-blocked" />{t('common.blocked')}</span>
          {critical && (
            <button
              type="button"
              className={`btn btn-sm ${criticalActive ? 'btn-critical fw-semibold' : 'btn-outline-secondary'}`}
              onClick={toggleCritical}
              aria-pressed={criticalActive}
            >
              <i className="bi bi-signpost-split me-1" />
              {t('graphView.critical', { days: critical.total_days })}
            </button>
          )}
          <span className="text-body-secondary ms-auto">
            {t('graphView.help', {
              prereqs: <span className="text-primary fw-semibold">{t('graphView.prereqs')}</span>,
              dependents: <span className="text-warning-emphasis fw-semibold">{t('graphView.dependents')}</span>,
            })}
          </span>
        </div>
        {cycle && (
          <div className="alert alert-danger d-flex align-items-center gap-2 py-2 small" role="status">
            <i className="bi bi-arrow-repeat" />
            <div className="flex-grow-1">
              <span className="fw-semibold">{t('graphView.rejected')}</span>{' '}
              {t('graphView.rejectedBody', { target: cycle.rejected.target, source: cycle.rejected.source })}
              {pathShown && t('graphView.rejectedPath', { target: cycle.rejected.target, source: cycle.rejected.source })}
            </div>
            <button type="button" className="btn btn-sm btn-outline-danger" onClick={clearCycle}>{t('common.clear')}</button>
          </div>
        )}
        {criticalActive && (
          <div className="alert alert-critical d-flex flex-wrap align-items-center gap-2 py-2 small" role="status">
            <i className="bi bi-signpost-split" />
            <div className="flex-grow-1">
              <span className="fw-semibold">{t('graphView.criticalTitle', { days: plural(critical.total_days, 'day') })}</span>{' '}
              {critical.tasks.map((ct, i) => (
                <span key={ct.task_id}>
                  {i > 0 && <i className="bi bi-arrow-right mx-1 text-body-secondary" />}
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 align-baseline text-decoration-none fw-semibold text-reset"
                    onClick={() => openTask(ct.task_id)}
                  >
                    #{ct.task_id} {ct.title}
                  </button>
                </span>
              ))}
            </div>
            <button type="button" className="btn btn-sm btn-outline-dark" onClick={toggleCritical}>{t('common.clear')}</button>
          </div>
        )}
        {selectedNode && !cycle && (
          <div className="alert alert-light border d-flex flex-wrap align-items-center gap-2 py-2 small" role="status">
            <span className="fw-semibold">#{selectedNode.task_id} {selectedNode.title}</span>
            <StatusBadge status={selectedNode.status} />
            {selectedNode.estimated_days != null && (
              <span className="badge text-bg-light border">{t('graphView.estimate', { n: selectedNode.estimated_days })}</span>
            )}
            {selectedNode.is_blocked && <span className="badge text-bg-danger-subtle text-danger-emphasis">{t('common.blocked')}</span>}
            {selectedNode.is_overdue && <span className="badge text-bg-warning-subtle text-warning-emphasis">{t('common.overdue')}</span>}
            <span className="text-body-secondary">
              {plural(related?.up.size || 0, 'upstream')} · {plural(related?.down.size || 0, 'downstream')}
            </span>
            <div className="d-flex align-items-center gap-2 ms-auto">
              <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => openTask(selectedNode.task_id, 'impact')}>
                <i className="bi bi-lightning-charge me-1" />{t('graphView.analyze')}
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => openTask(selectedNode.task_id)}>
                {t('graphView.open')}
              </button>
              <button type="button" className="btn-close btn-sm" aria-label={t('graphView.clearSelection')} onClick={() => setSelected(null)} />
            </div>
          </div>
        )}
        <div className="graph-scroll" ref={scroller}>
          <svg width={layout.width} height={layout.height + (cycle ? CYCLE_MARGIN : 0)} className="dep-graph" onClick={() => setSelected(null)} role="img" aria-label={t('graphView.aria')}>
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
              </marker>
              <marker id="arrow-cycle" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" className="marker-cycle" />
              </marker>
              <marker id="arrow-critical" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" className="marker-critical" />
              </marker>
            </defs>
            {layout.routes.map((r) => {
              const d = routePath(r, layout.positions, { nodeWidth: NODE_W, nodeHeight: NODE_H })
              if (!d) return null
              return <path key={`${r.source}-${r.target}`} className={`edge ${edgeTone(r)}`} d={d} markerEnd="url(#arrow)" />
            })}
            {criticalActive && layout.routes
              .filter((r) => critical.keys.has(`${r.source}-${r.target}`))
              .map((r, i) => (
                <motion.path
                  key={`critical-${r.source}-${r.target}`}
                  className="edge e-critical"
                  d={routePath(r, layout.positions, { nodeWidth: NODE_W, nodeHeight: NODE_H })}
                  markerEnd="url(#arrow-critical)"
                  initial={reduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: motionTokens.duration.standard, ease: motionTokens.ease.inOut, delay: 0.1 + i * 0.14 }}
                />
              ))}
            {cycle && layout.routes
              .filter((r) => cycle.keys.has(`${r.source}-${r.target}`))
              .map((r, i) => (
                <motion.path
                  key={`cycle-${r.source}-${r.target}`}
                  className="edge e-cycle"
                  d={routePath(r, layout.positions, { nodeWidth: NODE_W, nodeHeight: NODE_H })}
                  markerEnd="url(#arrow-cycle)"
                  initial={reduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: motionTokens.duration.considered, ease: motionTokens.ease.inOut, delay: 0.2 + i * 0.3 }}
                />
              ))}
            {cycle && (() => {
              const ghost = rejectedPath(cycle.rejected, layout.positions, layout.height + CYCLE_MARGIN - 34)
              const delay = 0.2 + cycle.existing.length * 0.3
              return (
                <motion.g
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: motionTokens.duration.standard, delay }}
                >
                  <path className="edge e-rejected" d={ghost.d} markerEnd="url(#arrow-cycle)" />
                  <text x={ghost.label.x} y={ghost.label.y + 16} textAnchor="middle" className="edge-label">{t('graphView.rejectedLabel')}</text>
                </motion.g>
              )
            })()}
            {graph.nodes.map((n) => {
              const p = layout.positions.get(n.task_id)
              const meta = [
                `#${n.task_id}`,
                n.estimated_days != null ? t('common.days', { n: n.estimated_days }) : null,
                n.is_overdue ? t('graphView.overdue') : null,
                n.archived_at ? t('graphView.archived') : null,
              ].filter(Boolean).join(' · ')
              return (
                <g key={n.task_id} transform={`translate(${p.x},${p.y})`}
                  className={`node ${nodeClass(n)} ${tone(n.task_id)}`}
                  onClick={(ev) => {
                    ev.stopPropagation()
                    if (criticalActive) {
                      const next = new URLSearchParams(params)
                      next.delete('focus')
                      setParams(next, { replace: true })
                    }
                    setSelected(n.task_id === selected ? null : n.task_id)
                  }}
                  onDoubleClick={() => openTask(n.task_id)}>
                  <title>{`#${n.task_id} ${n.title}`}</title>
                  <rect width={NODE_W} height={NODE_H} rx="10" />
                  <text x="12" y="22" className="node-id">{meta}</text>
                  <text x="12" y="42" className="node-title">{truncate(n.title)}</text>
                  {n.is_blocked && <text x={NODE_W - 22} y="22" className="node-lock">🔒</text>}
                </g>
              )
            })}
          </svg>
        </div>
      </div>
    </div>
  )
}
