// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { assertSmokeTarget, EXPECTED_HEADER_TABS, FORBIDDEN_SURFACE_TEXT, redact, RETIRED_ACTIONS, SMOKE_ORIGIN } from '../scripts/smoke-3082.mjs'

describe('3082 smoke guard', () => {
  it('locks the smoke target to the isolated test instance', () => {
    expect(SMOKE_ORIGIN).toBe('http://127.0.0.1:3082')
    expect(assertSmokeTarget({}, '/tmp/smoke-home')).toBe('/tmp/smoke-home/.dsh-test')
    expect(() => assertSmokeTarget({ DSH_HOME: '/tmp/smoke-home/.dsh' }, '/tmp/smoke-home')).toThrow(/~\/.dsh-test/)
    expect(() => assertSmokeTarget({ DSH_PORT: '3081' }, '/tmp/smoke-home')).toThrow(/3082/)
  })

  it('redacts token, auth, cookie and host path text before evidence output', () => {
    const safe = redact('?token=secret Bearer abc cookie=session')
    const safePath = redact('/Users/example/private.txt')
    expect(safe).not.toMatch(/secret|abc|session|\/Users\//)
    expect(safe).toContain('[REDACTED]')
    expect(safePath).toContain('[REDACTED_PATH]')
    expect('3D导演台'.match(FORBIDDEN_SURFACE_TEXT)).not.toBeNull()
    expect(EXPECTED_HEADER_TABS).toHaveLength(4)
    expect(RETIRED_ACTIONS).toHaveLength(7)
  })
})
