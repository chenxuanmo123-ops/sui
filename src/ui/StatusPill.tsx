import type { ReactNode } from 'react'

export type StatusTone = 'ok' | 'info' | 'warn' | 'quiet'

/** Small state label used above result sheets and inside evidence blocks.
 * It is presentational only: the text is always provided by the caller. */
export function StatusPill({ tone = 'info', children, icon }: { tone?: StatusTone; children: ReactNode; icon?: ReactNode }) {
  return <span className={'ui-pill is-' + tone}>{icon ?? <i className="ui-pill__dot" aria-hidden="true" />}<span>{children}</span></span>
}
