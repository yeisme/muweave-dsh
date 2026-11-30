export type DataGapReason = 'unbound' | 'not_synced' | 'owner_missing' | 'field_absent' | 'not_measured' | 'not_reported' | 'unit_mismatch'

export interface DataGap {
  reason: DataGapReason
  scope: 'project' | 'episode' | 'scene' | 'shot' | 'asset' | 'job'
  ref?: string
  count: number
}

export type Measured<T> =
  | { kind: 'value'; value: T }
  | { kind: 'unknown'; reason: DataGapReason }

export function measuredValue<T>(value: T): Measured<T> {
  return { kind: 'value', value }
}

export function measuredUnknown<T = never>(reason: DataGapReason): Measured<T> {
  return { kind: 'unknown', reason }
}

export function isMeasuredValue<T>(value: Measured<T>): value is { kind: 'value'; value: T } {
  return value.kind === 'value'
}
