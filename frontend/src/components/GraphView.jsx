import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { cycleLinks, downstream, layoutGraph, parseCycleParam, routePath, upstream } from '../lib/graph.js'
import { motionTokens } from '../arc/motion-tokens.ts'
import { EmptyState } from './ui.jsx'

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

export default function GraphView({ graph, openTask, reload }) {
  const [selected, setSelected] = useState(null)
  const layout = useMemo(
    () => layoutGraph(graph.nodes, graph.edges, { nodeWidth: NODE_W, nodeHeight: NODE_H, colWidth: 250, rowHeight: 84 }),
    [graph],
  )
  const related = useMemo(() => {
    if (selected === null) return null
    return { up: upstream(selected, graph.edges), down: downstream(selected, graph.edges) }
  }, [selected, graph.edges])
  const [params, setParams] = useSearchParams()
  const reduceMotion = useReducedMotion()
  // A cycle rejected in the task dialog, passed as ?cycle=8,4,8. It is shown
  // only while every task in it is still on the graph.
  const cycle = useMemo(() => {
    const links = cycleLinks(parseCycleParam(params.get('cycle')))
    if (!links || ![...links.nodes].every((id) => layout.positions.has(id))) return null
    return { ...links, keys: new Set(links.existing.map((e) => `${e.source}-${e.target}`)) }
  }, [params, layout])
  // The rejection may come from links someone else added after this page
  // loaded, so fetch the graph again before showing the path.
  const cycleParam = params.get('cycle')
  useEffect(() => {
    if (cycleParam) reload?.()
  }, [cycleParam, reload])
  // Bring the loop into view when the graph is wider than the screen.
  const scroller = useRef(null)
  useEffect(() => {
    if (!cycle || !scroller.current) return
    const first = scroller.current.querySelector('.node.g-cycle')
    first?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [cycle, reduceMotion])
  const pathShown = cycle && cycle.existing.every((e) => layout.routes.some((r) => r.source === e.source && r.target === e.target))
  const clearCycle = () => {
    const next = new URLSearchParams(params)
    next.delete('cycle')
    setParams(next, { replace: true })
  }

  if (graph.nodes.length === 0) {
    return <EmptyState icon="bi-diagram-3" title="No tasks yet">Create tasks and link prerequisites to see the graph.</EmptyState>
  }

  const tone = (id) => {
    if (cycle) return cycle.nodes.has(id) ? 'g-cycle' : 'g-dim'
    if (!related) return ''
    if (id === selected) return 'g-selected'
    if (related.up.has(id)) return 'g-up'
    if (related.down.has(id)) return 'g-down'
    return 'g-dim'
  }
  const edgeTone = (e) => {
    if (cycle) return 'e-dim'
    if (!related) return ''
    const inUp = (related.up.has(e.source) || e.source === selected) && (related.up.has(e.target) || e.target === selected)
    const inDown = (related.down.has(e.target) || e.target === selected) && (related.down.has(e.source) || e.source === selected)
    if (inUp) return 'e-up'
    if (inDown) return 'e-down'
    return 'e-dim'
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body">
        <div className="d-flex flex-wrap gap-3 small mb-3 align-items-center">
          <span><span className="legend g-todo" />To do</span>
          <span><span className="legend g-progress" />In progress</span>
          <span><span className="legend g-done" />Done</span>
          <span><span className="legend g-blocked" />Blocked</span>
          <span className="text-body-secondary ms-auto">
            Click a task to highlight its <span className="text-primary fw-semibold">prerequisites</span> and{' '}
            <span className="text-warning-emphasis fw-semibold">dependents</span>; double-click to open it.
          </span>
        </div>
        {cycle && (
          <div className="alert alert-danger d-flex align-items-center gap-2 py-2 small" role="status">
            <i className="bi bi-arrow-repeat" />
            <div className="flex-grow-1">
              <span className="fw-semibold">Rejected link:</span> #{cycle.rejected.target} cannot depend on #{cycle.rejected.source}.
              {pathShown && <> The red path already leads from #{cycle.rejected.target} to #{cycle.rejected.source}, so the new link would close a loop.</>}
            </div>
            <button type="button" className="btn btn-sm btn-outline-danger" onClick={clearCycle}>Clear</button>
          </div>
        )}
        <div className="graph-scroll" ref={scroller}>
          <svg width={layout.width} height={layout.height + (cycle ? CYCLE_MARGIN : 0)} className="dep-graph" onClick={() => setSelected(null)} role="img" aria-label="Task dependency graph">
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
              </marker>
              <marker id="arrow-cycle" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#dc3545" />
              </marker>
            </defs>
            {layout.routes.map((r) => {
              const d = routePath(r, layout.positions, { nodeWidth: NODE_W, nodeHeight: NODE_H })
              if (!d) return null
              return <path key={`${r.source}-${r.target}`} className={`edge ${edgeTone(r)}`} d={d} markerEnd="url(#arrow)" />
            })}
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
                  <text x={ghost.label.x} y={ghost.label.y + 16} textAnchor="middle" className="edge-label">rejected</text>
                </motion.g>
              )
            })()}
            {graph.nodes.map((n) => {
              const p = layout.positions.get(n.task_id)
              return (
                <g key={n.task_id} transform={`translate(${p.x},${p.y})`}
                  className={`node ${nodeClass(n)} ${tone(n.task_id)}`}
                  onClick={(ev) => {
                    ev.stopPropagation()
                    setSelected(n.task_id === selected ? null : n.task_id)
                  }}
                  onDoubleClick={() => openTask(n.task_id)}>
                  <title>{`#${n.task_id} ${n.title}`}</title>
                  <rect width={NODE_W} height={NODE_H} rx="10" />
                  <text x="12" y="22" className="node-id">#{n.task_id}{n.is_overdue ? '  · overdue' : ''}</text>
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
