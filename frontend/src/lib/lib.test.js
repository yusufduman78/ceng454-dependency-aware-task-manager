import { describe, expect, it } from 'vitest'
import { cycleLinks, downstream, layoutGraph, parseCycleParam, routePath, upstream } from './graph.js'
import { daysUntil, describeHistory, relativeDeadline } from './format.js'

const nodes = [1, 2, 3, 4, 5].map((task_id) => ({ task_id }))
// 1 -> 2 -> 4, 1 -> 3 -> 4, 4 -> 5 ; plus 1 -> 5 shortcut
const edges = [
  { source: 1, target: 2 },
  { source: 1, target: 3 },
  { source: 2, target: 4 },
  { source: 3, target: 4 },
  { source: 4, target: 5 },
  { source: 1, target: 5 },
]

describe('layoutGraph', () => {
  it('places each task after its longest prerequisite chain', () => {
    const { positions, layers } = layoutGraph(nodes, edges)
    expect(positions.get(1).layer).toBe(0)
    expect(positions.get(2).layer).toBe(1)
    expect(positions.get(3).layer).toBe(1)
    expect(positions.get(4).layer).toBe(2)
    expect(positions.get(5).layer).toBe(3) // not 1, despite the 1 -> 5 shortcut
    expect(layers.map((l) => l.length)).toEqual([1, 2, 1, 1])
  })

  it('routes long edges through waypoints in the columns they cross', () => {
    const { routes, positions } = layoutGraph(nodes, edges)
    const long = routes.find((r) => r.source === 1 && r.target === 5)
    expect(long.waypoints).toHaveLength(2)
    expect(routes.find((r) => r.source === 1 && r.target === 2).waypoints).toHaveLength(0)
    const d = routePath(long, positions)
    expect(d.startsWith('M ')).toBe(true)
    expect(d.match(/ C /g)).toHaveLength(3)
    expect(d.match(/ L /g)).toHaveLength(2)
    // Waypoints never share a slot with a real task in the same column.
    for (const w of long.waypoints) {
      for (const p of positions.values()) {
        expect(w.x === p.x + 95 && w.y === p.y + 29).toBe(false)
      }
    }
  })

  it('handles empty graphs and unconnected tasks', () => {
    expect(layoutGraph([], []).positions.size).toBe(0)
    const { positions } = layoutGraph([{ task_id: 9 }, { task_id: 8 }], [])
    expect(positions.get(9).layer).toBe(0)
    expect(positions.get(8).layer).toBe(0)
  })

  it('ignores edges to unknown nodes', () => {
    const { positions } = layoutGraph([{ task_id: 1 }], [{ source: 1, target: 42 }])
    expect(positions.size).toBe(1)
  })
})

describe('reachability', () => {
  it('finds transitive dependents and prerequisites', () => {
    expect([...downstream(2, edges)].sort()).toEqual([4, 5])
    expect([...upstream(4, edges)].sort()).toEqual([1, 2, 3])
    expect(downstream(5, edges).size).toBe(0)
  })
})

describe('dates', () => {
  const today = new Date(2026, 11, 1)
  it('counts calendar days without time-zone drift', () => {
    expect(daysUntil('2026-12-01', today)).toBe(0)
    expect(daysUntil('2026-12-04', today)).toBe(3)
    expect(daysUntil('2026-11-28', today)).toBe(-3)
    expect(daysUntil(null, today)).toBeNull()
  })
  it('describes deadlines', () => {
    expect(relativeDeadline('2026-12-02', today)).toBe('Due tomorrow')
    expect(relativeDeadline('2026-11-29', today)).toBe('2 days overdue')
    expect(relativeDeadline(null, today)).toBe('No deadline')
  })
})

describe('describeHistory', () => {
  it('renders readable change entries', () => {
    expect(describeHistory({ change_type: 'updated', field_name: 'status', old_value: 'todo', new_value: 'done' }))
      .toBe('changed status from To do to Done')
    expect(describeHistory({ change_type: 'updated', field_name: 'assignee', old_value: 'bob', new_value: null }))
      .toBe('changed assignee from bob to none')
    expect(describeHistory({ change_type: 'dependency_added', new_value: '#4' })).toBe('added prerequisite #4')
  })
})

describe('cycleLinks', () => {
  it('splits the API cycle into the rejected link and the existing path', () => {
    // #8 wanted to depend on #4, but #4 already depends on #8.
    const c = cycleLinks([8, 4, 8])
    expect(c.rejected).toEqual({ source: 4, target: 8 })
    expect(c.existing).toEqual([{ source: 8, target: 4 }])
    expect([...c.nodes].sort()).toEqual([4, 8])
  })

  it('handles longer cycles', () => {
    const c = cycleLinks([3, 10, 9, 4, 3])
    expect(c.rejected).toEqual({ source: 10, target: 3 })
    expect(c.existing).toEqual([
      { source: 9, target: 10 },
      { source: 4, target: 9 },
      { source: 3, target: 4 },
    ])
  })

  it('rejects anything that is not a closed path', () => {
    expect(cycleLinks(null)).toBeNull()
    expect(cycleLinks([8, 4])).toBeNull()
    expect(cycleLinks([8, 4, 9])).toBeNull()
  })

  it('parses the query value', () => {
    expect(parseCycleParam('8,4,8')).toEqual([8, 4, 8])
    expect(parseCycleParam('8,x,8')).toBeNull()
    expect(parseCycleParam('')).toBeNull()
  })
})
