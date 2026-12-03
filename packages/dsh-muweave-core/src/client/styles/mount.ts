export interface MuweaveStyleChunk {
  readonly id: string
  readonly css: string
}

interface MountedStyle {
  hash: string
  refCount: number
  el: HTMLStyleElement
}

const mounted = new Map<string, MountedStyle>()
export const MUWEAVE_STYLE_ATTR = 'data-muweave-dsh-styles'

function hashCss(css: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < css.length; i += 1) {
    hash ^= css.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function mountChunk(chunk: MuweaveStyleChunk): () => void {
  const hash = hashCss(chunk.css)
  const existing = mounted.get(chunk.id)
  if (existing && existing.hash === hash) {
    existing.refCount += 1
    return () => releaseChunk(chunk.id, hash)
  }
  if (existing) existing.el.remove()
  const el = document.createElement('style')
  el.dataset.mwStyleChunk = chunk.id
  el.dataset.mwStyleHash = hash
  if (chunk.id === 'tokens') el.setAttribute(MUWEAVE_STYLE_ATTR, 'v2')
  el.textContent = chunk.css
  document.head.appendChild(el)
  mounted.set(chunk.id, { hash, refCount: 1, el })
  return () => releaseChunk(chunk.id, hash)
}

function releaseChunk(id: string, hash: string): void {
  const current = mounted.get(id)
  if (!current || current.hash !== hash) return
  current.refCount -= 1
  if (current.refCount <= 0) {
    current.el.remove()
    mounted.delete(id)
  }
}

export function mountMuweaveStyleChunks(chunks: readonly MuweaveStyleChunk[]): () => void {
  if (typeof document === 'undefined') return () => undefined
  const releases = chunks.map(mountChunk)
  return () => releases.forEach((release) => release())
}

import { AGENT_CSS_CHUNK } from './agent.css'
import { BASE_CSS_CHUNK } from './base.css'
import { SHELL_CSS_CHUNK } from './shell.css'
import { THEATER_CSS_CHUNK } from './theater.css'
import { TOKENS_CSS_CHUNK } from './tokens.css'

export const DEFAULT_STYLE_CHUNKS = [
  TOKENS_CSS_CHUNK,
  BASE_CSS_CHUNK,
  SHELL_CSS_CHUNK,
  THEATER_CSS_CHUNK,
  AGENT_CSS_CHUNK,
] as const
