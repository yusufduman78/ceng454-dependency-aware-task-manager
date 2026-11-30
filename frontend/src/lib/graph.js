// Layered layout for the dependency graph (a DAG). Edges go prerequisite -> dependent.

/**
 * Assign each node a column = length of the longest prerequisite chain before it,
 * then order nodes inside a column to reduce crossings (barycenter of parents).
 * Returns { positions: Map(id -> {x, y, layer}), width, height, layers }.
 */
export function layoutGraph(nodes, edges, opts = {}) {
  const { colWidth = 240, rowHeight = 86, padX = 20, padY = 20, nodeWidth = 190 } = opts
  const ids = nodes.map((n) => n.task_id)
  const idSet = new Set(ids)
  const parents = new Map(ids.map((id) => [id, []]))
  const children = new Map(ids.map((id) => [id, []]))
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target)) continue
    parents.get(e.target).push(e.source)
    children.get(e.source).push(e.target)
  }

  // Kahn topological order; any leftover (should not happen: cycles are rejected) goes last.
  const indeg = new Map(ids.map((id) => [id, parents.get(id).length]))
  const queue = ids.filter((id) => indeg.get(id) === 0)
  const order = []
  while (queue.length) {
    const id = queue.shift()
    order.push(id)
    for (const c of children.get(id)) {
      indeg.set(c, indeg.get(c) - 1)
      if (indeg.get(c) === 0) queue.push(c)
    }
  }
  for (const id of ids) if (!order.includes(id)) order.push(id)

  const layer = new Map()
  for (const id of order) {
    const ps = parents.get(id).filter((p) => layer.has(p))
    layer.set(id, ps.length ? Math.max(...ps.map((p) => layer.get(p))) + 1 : 0)
  }

  const layers = []
  for (const id of order) {
    const l = layer.get(id)
    ;(layers[l] ||= []).push(id)
  }

  const rowIndex = new Map()
  layers.forEach((col, l) => {
    if (l > 0) {
      const score = (id) => {
        const ps = parents.get(id)
        return ps.length ? ps.reduce((s, p) => s + rowIndex.get(p), 0) / ps.length : 0
      }
      col.sort((a, b) => score(a) - score(b) || a - b)
    }
    col.forEach((id, i) => rowIndex.set(id, i))
  })

  const positions = new Map()
  layers.forEach((col, l) =>
    col.forEach((id, i) => positions.set(id, { x: padX + l * colWidth, y: padY + i * rowHeight, layer: l })),
  )
  const maxRows = Math.max(1, ...layers.map((c) => c.length))
  return {
    positions,
    layers,
    width: padX * 2 + Math.max(0, layers.length - 1) * colWidth + nodeWidth,
    height: padY * 2 + maxRows * rowHeight,
  }
}

/** All task ids reachable downstream (dependents, transitively) from `id`. */
export function downstream(id, edges) {
  const out = new Set()
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()
    for (const e of edges) {
      if (e.source === cur && !out.has(e.target)) {
        out.add(e.target)
        stack.push(e.target)
      }
    }
  }
  return out
}

/** All task ids upstream (prerequisites, transitively) of `id`. */
export function upstream(id, edges) {
  return downstream(id, edges.map((e) => ({ source: e.target, target: e.source })))
}
