import type { Handle } from 'remix/component'

import { RECEIVE_LABELS, type RiderApp } from '../../shared/order.ts'
import { RIDER_LOGOS } from './rider-logos.ts'

export function RiderLogo(handle: Handle<{ app: RiderApp }>) {
  return () => {
    let { app } = handle.props
    let { viewBox, path } = RIDER_LOGOS[app]
    return (
      <span class="rider-logo" data-app={app}>
        <svg viewBox={viewBox} aria-hidden="true">
          <path d={path} fill="currentColor" fill-rule="evenodd" />
        </svg>
        <span class="visually-hidden">{RECEIVE_LABELS[app]}</span>
      </span>
    )
  }
}
