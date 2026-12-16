// Layered layout for the dependency graph (a DAG). Edges go prerequisite -> dependent.
import { t } from '../i18n/index.jsx'

/**
 * Layered (Sugiyama-style) layout.
 *
 * 1. Each task goes in column = length of the longest prerequisite chain before it.
 * 2. Edges that skip columns get invisible waypoints in every column they cross,
 *    so long edges get their own lane instead of running behind other tasks.
 * 3. Rows inside each column are ordered by the average position of neighbours
 *    (a few downward and upward sweeps) to reduce crossings.
 *
 * Returns { positions: Map(id -> {x, y, layer}), routes: [{source, target, waypoints: [{x, y}]}],
 *           layers: real task ids per column, width, height }.
 * Waypoint coordinates are lane centres; node positions are top-left corners.
 */
export function layoutGraph(nodes, edges, opts = {}) {
  const { colWidth = 240, rowHeight = 86, padX = 20, padY = 20, nodeWidth = 190, nodeHeight = 58 } = opts
  const ids = nodes.map((n) => n.task_id)
  const idSet = new Set(ids)
  const validEdges = edges.filter((e) => idSet.has(e.source) && idSet.has(e.target) && e.source !== e.target)

  const parents = new Map(ids.map((id) => [id, []]))
  const children = new Map(ids.map((id) => [id, []]))
  for (const e of validEdges) {
    parents.get(e.target).push(e.source)
    children.get(e.source).push(e.target)
  }

  // Kahn topological order; any leftover (cycles are rejected upstream) goes last.
  const indeg = new Map(ids.map((id) => [id, parents.get(id).length]))
  const queue = ids.filter((id) => indeg.get(id) === 0)
  const order = []
  const seen = new Set()
  while (queue.length) {
    const id = queue.shift()
    order.push(id)
    seen.add(id)
    for (const c of children.get(id)) {
      indeg.set(c, indeg.get(c) - 1)
      if (indeg.get(c) === 0) queue.push(c)
    }
  }
  for (const id of ids) if (!seen.has(id)) order.push(id)

  const layer = new Map()
  for (const id of order) {
    const ps = parents.get(id).filter((p) => layer.has(p))
    layer.set(id, ps.length ? Math.max(...ps.map((p) => layer.get(p))) + 1 : 0)
  }

  // Expanded graph with virtual waypoint nodes ("v:<source>:<target>:<i>").
  const up = new Map(ids.map((id) => [id, []]))
  const down = new Map(ids.map((id) => [id, []]))
  const vLayer = new Map(layer)
  const chains = []
  for (const e of validEdges) {
    const from = layer.get(e.source)
    const to = layer.get(e.target)
    const chain = [e.source]
    for (let l = from + 1; l < to; l++) {
      const v = `v:${e.source}:${e.target}:${l}`
      vLayer.set(v, l)
      up.set(v, [])
      down.set(v, [])
      chain.push(v)
    }
    chain.push(e.target)
    for (let i = 0; i + 1 < chain.length; i++) {
      down.get(chain[i]).push(chain[i + 1])
      up.get(chain[i + 1]).push(chain[i])
    }
    chains.push({ edge: e, chain })
  }

  const columns = []
  for (const [id, l] of vLayer) (columns[l] ||= []).push(id)
  for (const col of columns) {
    if (!col) continue
    // Real tasks in topological order first, then waypoints.
    col.sort((a, b) => {
      const va = typeof a === 'string'
      const vb = typeof b === 'string'
      if (va !== vb) return va ? 1 : -1
      return va ? (a < b ? -1 : 1) : order.indexOf(a) - order.indexOf(b)
    })
  }

  const row = new Map()
  const index = () => columns.forEach((col) => col?.forEach((id, i) => row.set(id, i)))
  index()
  const sortBy = (col, neighbours) => {
    const score = new Map(
      col.map((id, i) => {
        const ns = neighbours.get(id)
        return [id, ns.length ? ns.reduce((s, n) => s + row.get(n), 0) / ns.length : i]
      }),
    )
    col.sort((a, b) => score.get(a) - score.get(b))
  }
  for (let sweep = 0; sweep < 3; sweep++) {
    for (let l = 1; l < columns.length; l++) if (columns[l]) { sortBy(columns[l], up); index() }
    for (let l = columns.length - 2; l >= 0; l--) if (columns[l]) { sortBy(columns[l], down); index() }
  }
  for (let l = 1; l < columns.length; l++) if (columns[l]) { sortBy(columns[l], up); index() }

  const positions = new Map()
  const lane = new Map()
  columns.forEach((col, l) =>
    col?.forEach((id, i) => {
      const x = padX + l * colWidth
      const y = padY + i * rowHeight
      if (typeof id === 'string') lane.set(id, { x: x + nodeWidth / 2, y: y + nodeHeight / 2 })
      else positions.set(id, { x, y, layer: l })
    }),
  )

  const routes = chains.map(({ edge, chain }) => ({
    source: edge.source,
    target: edge.target,
    waypoints: chain.slice(1, -1).map((v) => lane.get(v)),
  }))

  const layers = columns.map((col) => (col || []).filter((id) => typeof id !== 'string'))
  const maxRows = Math.max(1, ...columns.map((c) => (c ? c.length : 0)))
  return {
    positions,
    routes,
    layers,
    width: padX * 2 + Math.max(0, columns.length - 1) * colWidth + nodeWidth,
    height: padY * 2 + (maxRows - 1) * rowHeight + nodeHeight,
  }
}

/**
 * SVG path for a route: leaves the source's right edge, runs horizontally
 * through each waypoint lane, and enters the target's left edge.
 */
export function routePath(route, positions, { nodeWidth = 190, nodeHeight = 58 } = {}) {
  const a = positions.get(route.source)
  const b = positions.get(route.target)
  if (!a || !b) return null
  const half = nodeWidth / 2
  const pts = [[a.x + nodeWidth, a.y + nodeHeight / 2]]
  for (const w of route.waypoints) pts.push([w.x - half, w.y], [w.x + half, w.y])
  pts.push([b.x - 2, b.y + nodeHeight / 2])
  let d = `M ${pts[0][0]} ${pts[0][1]}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    // Odd steps cross the gap between columns (curve); even steps cross a waypoint lane (straight).
    if (i % 2 === 1) {
      const mx = (x0 + x1) / 2
      d += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`
    } else {
      d += ` L ${x1} ${y1}`
    }
  }
  return d
}

/** All task ids reachable downstream (dependents, transitively) from `id`. */
export function downstream(id, edges) {
  const next = new Map()
  for (const e of edges) {
    if (!next.has(e.source)) next.set(e.source, [])
    next.get(e.source).push(e.target)
  }
  const out = new Set()
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()
    for (const t of next.get(cur) || []) {
      if (!out.has(t)) {
        out.add(t)
        stack.push(t)
      }
    }
  }
  return out
}

/** All task ids upstream (prerequisites, transitively) of `id`. */
export function upstream(id, edges) {
  return downstream(id, edges.map((e) => ({ source: e.target, target: e.source })))
}

/**
 * Splits a cycle reported by the API, such as [8, 4, 8], into graph edges.
 * Each pair (a, b) reads "a depends on b", which the graph draws as b → a.
 * The first pair is the rejected link; the rest already exist.
 * Returns null unless the list is a closed path of at least three ids.
 */
export function cycleLinks(cycle) {
  if (!Array.isArray(cycle) || cycle.length < 3 || cycle[0] !== cycle[cycle.length - 1]) return null
  if (!cycle.every((id) => Number.isInteger(id))) return null
  const pairs = cycle.slice(1).map((b, i) => ({ source: b, target: cycle[i] }))
  return { rejected: pairs[0], existing: pairs.slice(1), nodes: new Set(cycle) }
}

/** Reads a `cycle` query value such as "8,4,8" into task ids. */
export function parseCycleParam(value) {
  if (!value) return null
  const ids = value.split(',').map((s) => (/^\d+$/.test(s.trim()) ? Number(s) : NaN))
  return ids.every(Number.isInteger) ? ids : null
}

/**
 * Turns a critical path task list into node/edge sets for graph highlighting.
 * Adjacent tasks [a, b] in the critical path correspond to edge a -> b.
 */
export function criticalPathLinks(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return null
  const ids = tasks.map((t) => (typeof t === 'number' ? t : t?.task_id)).filter(Number.isInteger)
  if (ids.length === 0) return null
  const edges = []
  for (let i = 0; i + 1 < ids.length; i++) {
    edges.push({ source: ids[i], target: ids[i + 1] })
  }
  return {
    ids,
    nodes: new Set(ids),
    edges,
    keys: new Set(edges.map((e) => `${e.source}-${e.target}`)),
  }
}

/**
 * Direct dependents that become unblocked when `completedTaskId` is marked done.
 * A dependent is unblocked if it is open, not archived, and has no other
 * unfinished prerequisite in `graph`.
 */
export function newlyUnblockedTasks(completedTaskId, graph) {
  if (!graph?.nodes?.length || !graph?.edges?.length) return []
  const byId = new Map(graph.nodes.map((n) => [n.task_id, n]))
  const current = byId.get(completedTaskId)
  if (!current || current.status === 'done') return []

  const prereqsByTask = new Map()
  const dependents = new Set()
  for (const e of graph.edges) {
    if (!prereqsByTask.has(e.target)) prereqsByTask.set(e.target, [])
    prereqsByTask.get(e.target).push(e.source)
    if (e.source === completedTaskId) dependents.add(e.target)
  }

  const unblocked = []
  for (const depId of dependents) {
    const dep = byId.get(depId)
    if (!dep || dep.status === 'done' || dep.archived_at) continue
    const prereqs = prereqsByTask.get(depId) || []
    const otherOpen = prereqs.some((pid) => pid !== completedTaskId && byId.get(pid)?.status !== 'done')
    if (!otherOpen) unblocked.push({ task_id: dep.task_id, title: dep.title })
  }
  return unblocked.sort((a, b) => a.task_id - b.task_id)
}

/** Formats a toast message announcing any tasks newly unblocked by completion. */
export function formatUnblockedToast(baseMessage, unblocked) {
  if (!unblocked || unblocked.length === 0) return baseMessage
  if (unblocked.length <= 3) {
    const labels = unblocked.map((t) => `#${t.task_id}`).join(', ')
    return t('graph.unblocked', { base: baseMessage, labels })
  }
  const preview = unblocked.slice(0, 3).map((t) => `#${t.task_id}`).join(', ')
  return t('graph.unblockedMany', { base: baseMessage, count: unblocked.length, preview, more: unblocked.length - 3 })
}

/** Unfinished direct prerequisites of `taskId` in `graph`, ordered by id. */
export function openPrerequisites(taskId, graph) {
  if (!graph?.nodes?.length || !graph?.edges?.length) return []
  const byId = new Map(graph.nodes.map((n) => [n.task_id, n]))
  return graph.edges
    .filter((e) => e.target === taskId)
    .map((e) => byId.get(e.source))
    .filter((p) => p && p.status !== 'done' && !p.archived_at)
    .map((p) => ({ task_id: p.task_id, title: p.title }))
    .sort((a, b) => a.task_id - b.task_id)
}

/** Joins task numbers as "#4", "#4 and #6", or "#2, #4 and #6". */
export function joinTaskNumbers(tasks) {
  const labels = tasks.map((t) => `#${t.task_id}`)
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} ${t('graph.and')} ${labels.at(-1)}` : labels.join('')
}

/** Names the prerequisites to finish first, falling back to a count. */
export function formatWaitingFor(taskId, prerequisites, count) {
  const prereqs = t('count.unfinishedPrerequisite', { count })
  if (!prerequisites.length) return t('graph.waitingFor', { id: taskId, prereqs })
  return t('graph.waitingForFinish', { id: taskId, prereqs, list: joinTaskNumbers(prerequisites) })
}
