export interface MuweaveDataChangedDetail {
  workspaceId?: string
  revision?: string
  source?: string
}

const EVENT_NAME = 'muweave:data-changed'
type Listener = (detail: MuweaveDataChangedDetail) => void

function target(): EventTarget | undefined {
  return typeof globalThis !== 'undefined' && 'addEventListener' in globalThis ? globalThis as unknown as EventTarget : undefined
}

export function publishMuweaveDataChanged(detail: MuweaveDataChangedDetail = {}): void {
  const host = target()
  if (!host) return
  host.dispatchEvent(new CustomEvent<MuweaveDataChangedDetail>(EVENT_NAME, { detail }))
}

export function subscribeMuweaveDataChanged(listener: Listener): () => void {
  const host = target()
  if (!host) return () => undefined
  const handler = (event: Event) => listener((event as CustomEvent<MuweaveDataChangedDetail>).detail ?? {})
  host.addEventListener(EVENT_NAME, handler)
  return () => host.removeEventListener(EVENT_NAME, handler)
}
