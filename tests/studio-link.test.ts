import { describe, expect, it } from 'vitest'
import {
  DEFAULT_STUDIO_BASE_URL,
  buildStudioDeepLink,
  buildStudioDeepLinkFromPendingAction,
  normalizeGoSafeRef,
  validateStudioBaseUrl,
} from '@yeisme/dsh-muweave-core'

describe('Studio v12 Deep-Link Builder & Ref Normalizer', () => {
  it('builds validated standalone #/app/<id> and hub #/<id> links', () => {
    expect(buildStudioDeepLink({ app: 'analysis', focus: ['beat_01'] })).toBe(
      `${DEFAULT_STUDIO_BASE_URL}/#/app/analysis?focus=beat%3Abeat_01`,
    )
    expect(buildStudioDeepLink({ app: 'script', focus: ['scene_02'] })).toBe(
      `${DEFAULT_STUDIO_BASE_URL}/#/app/script?focus=scene%3Ascene_02`,
    )
    expect(buildStudioDeepLink({ app: 'breakdown', focus: ['shot_03'] })).toBe(
      `${DEFAULT_STUDIO_BASE_URL}/#/app/breakdown?focus=shot%3Ashot_03`,
    )
    expect(buildStudioDeepLink({ app: 'canvas', focus: ['char_888822b8', 'scen_1317e55e'], view: 'bible' })).toBe(
      `${DEFAULT_STUDIO_BASE_URL}/#/app/canvas?focus=bible%3Achar_888822b8%2Cbible%3Ascen_1317e55e&view=bible`,
    )
    expect(buildStudioDeepLink({ app: 'storyboard', focus: ['ep02_shot_001'], rev: 'rev-5', view: 'cost' })).toBe(
      `${DEFAULT_STUDIO_BASE_URL}/#/app/storyboard?focus=shot%3Aep02_shot_001&rev=rev-5&view=cost`,
    )
    expect(buildStudioDeepLink({ app: 'reviews' })).toBe(`${DEFAULT_STUDIO_BASE_URL}/#/reviews`)
  })

  it('preserves already-prefixed Studio refs and normalizes bare Go pending_actions', () => {
    expect(normalizeGoSafeRef('owner:scaena:character:lin-xia', 'assets')).toBe('owner:scaena:character:lin-xia')
    expect(normalizeGoSafeRef('shot:ep02_shot_001', 'storyboard')).toBe('shot:ep02_shot_001')

    expect(
      buildStudioDeepLinkFromPendingAction({
        target_route: '#/app/storyboard',
        safe_ref: 'ep02_shot_001',
      }),
    ).toBe(`${DEFAULT_STUDIO_BASE_URL}/#/app/storyboard?focus=shot%3Aep02_shot_001`)

    expect(
      buildStudioDeepLinkFromPendingAction({
        target_route: '#/app/canvas?view=bible',
        safe_ref: 'char_888822b8',
      }),
    ).toBe(`${DEFAULT_STUDIO_BASE_URL}/#/app/canvas?focus=bible%3Achar_888822b8&view=bible`)
  })

  it('rejects host paths, traversal, credentials, query tokens, and unsafe URLs', () => {
    expect(validateStudioBaseUrl('javascript:alert(1)')).toBeUndefined()
    expect(validateStudioBaseUrl('http://evil.example.com:4196')).toBeUndefined()
    expect(validateStudioBaseUrl('http://user:pass@127.0.0.1:4196')).toBeUndefined()
    expect(validateStudioBaseUrl('http://127.0.0.1:4196/?token=secret')).toBeUndefined()
    expect(validateStudioBaseUrl('https://studio.muweave.example')).toBe('https://studio.muweave.example')
    expect(validateStudioBaseUrl('http://localhost:4196')).toBe('http://localhost:4196')

    expect(normalizeGoSafeRef('../secret', 'storyboard')).toBeUndefined()
    expect(normalizeGoSafeRef('/Users/alice/video.mp4', 'storyboard')).toBeUndefined()
    expect(normalizeGoSafeRef('sk-live-secret123456', 'storyboard')).toBeUndefined()
    expect(normalizeGoSafeRef('ep02_shot_001?token=abc', 'storyboard')).toBeUndefined()

    expect(
      buildStudioDeepLinkFromPendingAction({
        target_route: 'http://evil.example.com/#/app/storyboard',
        safe_ref: 'ep02_shot_001',
      }),
    ).toBeUndefined()
  })
})
