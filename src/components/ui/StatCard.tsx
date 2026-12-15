import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface StatCardProps {
  label: string
  value: string
  icon: string
  badge?: ReactNode
  className?: string
}

// Reference-design card: figure and label on the left, solid round icon on the right
export function StatCard({ label, value, icon, badge, className }: StatCardProps) {
  return (
    <div
      className={cn(
        'bg-white p-5 rounded-xl shadow-level-1 flex items-center justify-between gap-3 h-32 hover:shadow-md transition-shadow',
        className
      )}
    >
      <div className="min-w-0">
        <span className="block text-[26px] font-semibold leading-tight text-aims-green">{value}</span>
        <span className="block text-sm font-semibold text-slate-800 mt-1">{label}</span>
        {badge && <div className="mt-2">{badge}</div>}
      </div>
      <span className="w-12 h-12 rounded-full bg-aims-green text-white flex items-center justify-center shrink-0">
        <span className="material-symbols-outlined text-[24px]">{icon}</span>
      </span>
    </div>
  )
}
