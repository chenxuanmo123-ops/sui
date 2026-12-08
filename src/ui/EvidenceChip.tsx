import { ShieldCheck } from 'lucide-react'

/** A compact pointer from a claim to one computed row of evidence.
 * Clicking it opens the same evidence inspector as the result sheet. */
export function EvidenceChip({ index, label, value, unit, title, onClick }: {
  index?: number
  label?: string
  value?: string
  unit?: string
  title?: string
  onClick: () => void
}) {
  return <button type="button" className="ui-evidence" onClick={onClick} title={title}>
    <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
    <span className="ui-evidence__index">依据{typeof index === 'number' ? ' ' + index : ''}</span>
    {label && <strong>{label}</strong>}
    {value && <em>{value}{unit}</em>}
  </button>
}
