import type { ScanItem } from '../../app/scanStore'
import { cornersConsistent } from '../../domain/scan/cornerGeometry'
import type { OrientationCheck } from '../../domain/scan/orientation'
import { CORNERS, type Corner } from '../../domain/layout'

/** What the black band above a scan says. The first case that holds wins, in the order of the union. */
export type CornerNotice =
  | { kind: 'turn'; orientation: Exclude<OrientationCheck, { kind: 'ok' }> }
  | { kind: 'inconsistent' }
  | { kind: 'choosePage' }
  | { kind: 'cut' }
  | { kind: 'fourSet' }
  /** `autoFound` is how many corners detection placed, when it placed some but not all; null otherwise. */
  | { kind: 'place'; remaining: Corner[]; qrHint: boolean; autoFound: number | null }

type NoticeScan = Pick<ScanItem, 'corners' | 'page' | 'status' | 'missingCorners'>

export function cornerNotice(scan: NoticeScan, orientation: OrientationCheck, qrHint: boolean): CornerNotice {
  if (orientation.kind !== 'ok') return { kind: 'turn', orientation }
  const remaining = CORNERS.filter((c) => scan.corners[c] === undefined)
  if (remaining.length === 0) {
    if (!cornersConsistent(scan.corners)) return { kind: 'inconsistent' }
    if (scan.page === null) return { kind: 'choosePage' }
    if (scan.status === 'applied') return { kind: 'cut' }
    return { kind: 'fourSet' }
  }
  const missing = scan.missingCorners.length
  return { kind: 'place', remaining, qrHint, autoFound: missing > 0 && missing < 4 ? 4 - missing : null }
}

/** The cut button's label. */
export function applyLabel(status: ScanItem['status']): 'cutting' | 'cutAgain' | 'apply' {
  return status === 'applying' ? 'cutting' : status === 'applied' ? 'cutAgain' : 'apply'
}
