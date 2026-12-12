import { AnimatedCounter } from '../arc/animated-counter.tsx'

// A numeric value rolls into place like an odometer; text values render as is.
export function StatCard({ label, value, suffix = '', icon, tone = 'primary', hint }) {
  return (
    <div className="card stat-card h-100 border-0 shadow-sm">
      <div className="card-body d-flex align-items-center gap-3">
        <div className={`stat-icon bg-${tone}-subtle text-${tone}-emphasis`}>
          <i className={`bi ${icon}`} />
        </div>
        <div>
          <div className="stat-value fs-4 fw-semibold lh-1">
            {typeof value === 'number' ? <AnimatedCounter value={value} suffix={suffix} animateOnView /> : `${value}${suffix}`}
          </div>
          <div className="small text-body-secondary">{label}</div>
          {hint && <div className="small text-body-tertiary">{hint}</div>}
        </div>
      </div>
    </div>
  )
}
