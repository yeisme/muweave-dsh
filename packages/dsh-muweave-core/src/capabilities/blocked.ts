import type { CapabilityAdapter, CapabilityInput } from './types'

/*
 * All 10/10 MuWeave creator capabilities now have verified Phase 4 owner CLI adapters:
 *   - eikona.image.generate
 *   - sonora.sfx.generate / sonora.voice.tts / sonora.music.generate
 *   - scaena.shot.draw / scaena.shot.video
 *   - anatomia.reference.analyze / auctra.text.generate
 *   - pinax.inbox.capture / manju-hotlist.research.query
 * Kept as an empty export for compatibility with callers that inspect blocked capability lists.
 */

export const BLOCKED_ADAPTERS: readonly CapabilityAdapter[] = []

export type { CapabilityInput }
