import { useMemo, useState } from 'react'
import { downstream, layoutGraph, upstream } from '../lib/graph.js'
import { EmptyState } from './ui.jsx'

const NODE_W = 190
const NODE_H = 58

function nodeClass(n) {
  if (n.status === 'done') return 'g-done'
  if (n.is_blocked) return 'g-blocked'
  if (n.status === 'in_progress') return 'g-progress'
  return 'g-todo'
}

function truncate(s, n = 24) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

export default function GraphView({ graph, openTask }) {
  const [selected, setSelected] = useState(null)
  const layout = useMemo(
    () => layoutGraph(graph.nodes, graph.edges, { nodeWidth: NODE_W, colWidth: 250, rowHeight: 84 }),
    [graph],
  )
  const related = useMemo(() => {
    if (selected === null) return null
    return { up: upstream(selected, graph.edges), down: downstream(selected, graph.edges) }
  }, [selected, graph.edges])

  if (graph.nodes.length === 0) {
    return <EmptyState icon="bi-diagram-3" title="No tasks yet">Create tasks and link prerequisites to see the graph.</EmptyState>
  }

  const tone = (id) => {
    if (!related) return ''
    if (id === selected) return 'g-selected'
    if (related.up.has(id)) return 'g-up'
    if (related.down.has(id)) return 'g-down'
    return 'g-dim'
  }
  const edgeTone = (e) => {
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
        <div className="graph-scroll">
          <svg width={layout.width} height={layout.height} className="dep-graph" onClick={() => setSelected(null)} role="img" aria-label="Task dependency graph">
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
              </marker>
            </defs>
            {graph.edges.map((e) => {
              const a = layout.positions.get(e.source)
              const b = layout.positions.get(e.target)
              if (!a || !b) return null
              const x1 = a.x + NODE_W
              const y1 = a.y + NODE_H / 2
              const x2 = b.x - 2
              const y2 = b.y + NODE_H / 2
              const mx = (x1 + x2) / 2
              return (
                <path key={`${e.source}-${e.target}`} className={`edge ${edgeTone(e)}`}
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`} markerEnd="url(#arrow)" />
              )
            })}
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
