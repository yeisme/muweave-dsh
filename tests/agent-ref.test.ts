import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  MUWEAVE_AGENT_REF_SCHEME,
  containsHostPath,
  findPlaintextCredential,
  formatAgentRefLine,
  formatAgentRefUri,
  formatAgentRefsClipboard,
  parseAgentRefUris,
  parseBundleIndex,
  parseElementSummary,
  type MuweaveAgentRefV1,
} from '@yeisme/muweave-bundle/consumer'
import {
  computeAspectRatio,
  computeDominantToneFromDigest,
  extractImageDimensions,
  initBundle,
  normalizeEikonaPayload,
  putCasBlob,
  sha256Digest,
} from '@yeisme/muweave-bundle'

function makeMinimalPngHeader(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32)
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  const view = new DataView(buf.buffer)
  view.setUint32(8, 13, false)
  buf.set([0x49, 0x48, 0x44, 0x52], 12) // IHDR
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return buf
}

function makeMinimalJpegHeader(width: number, height: number, sofMarker = 0xc0): Uint8Array {
  // SOI + APP0 (16 bytes) + SOF0/SOF2 (11 bytes) + EOI
  const buf = new Uint8Array(2 + 2 + 16 + 2 + 11 + 2)
  const view = new DataView(buf.buffer)
  let o = 0
  buf[o++] = 0xff
  buf[o++] = 0xd8 // SOI
  buf[o++] = 0xff
  buf[o++] = 0xe0 // APP0
  view.setUint16(o, 16, false)
  o += 16
  buf[o++] = 0xff
  buf[o++] = sofMarker
  view.setUint16(o, 11, false)
  buf[o + 2] = 8 // precision
  view.setUint16(o + 3, height, false)
  view.setUint16(o + 5, width, false)
  o += 11
  buf[o++] = 0xff
  buf[o++] = 0xd9 // EOI
  return buf
}

function makeMinimalWebpVp8(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32)
  const view = new DataView(buf.buffer)
  buf.set([0x52, 0x49, 0x46, 0x46], 0) // RIFF
  view.setUint32(4, 24, true)
  buf.set([0x57, 0x45, 0x42, 0x50], 8) // WEBP
  buf.set([0x56, 0x50, 0x38, 0x20], 12) // VP8
  view.setUint32(16, 12, true)
  buf[20] = 0x10 // keyframe (bit 0 = 0)
  buf.set([0x9d, 0x01, 0x2a], 23)
  view.setUint16(26, width & 0x3fff, true)
  view.setUint16(28, height & 0x3fff, true)
  return buf
}

function makeMinimalWebpVp8l(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(28)
  const view = new DataView(buf.buffer)
  buf.set([0x52, 0x49, 0x46, 0x46], 0) // RIFF
  view.setUint32(4, 20, true)
  buf.set([0x57, 0x45, 0x42, 0x50], 8) // WEBP
  buf.set([0x56, 0x50, 0x38, 0x4c], 12) // VP8L
  view.setUint32(16, 8, true)
  buf[20] = 0x2f // VP8L signature
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14)
  view.setUint32(21, bits >>> 0, true)
  return buf
}

function makeMinimalWebpVp8x(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30)
  const view = new DataView(buf.buffer)
  buf.set([0x52, 0x49, 0x46, 0x46], 0) // RIFF
  view.setUint32(4, 22, true)
  buf.set([0x57, 0x45, 0x42, 0x50], 8) // WEBP
  buf.set([0x56, 0x50, 0x38, 0x58], 12) // VP8X
  view.setUint32(16, 10, true)
  const wMinus1 = width - 1
  const hMinus1 = height - 1
  buf[24] = wMinus1 & 0xff
  buf[25] = (wMinus1 >> 8) & 0xff
  buf[26] = (wMinus1 >> 16) & 0xff
  buf[27] = hMinus1 & 0xff
  buf[28] = (hMinus1 >> 8) & 0xff
  buf[29] = (hMinus1 >> 16) & 0xff
  return buf
}

describe('MuWeave Agent Reference URI codec & redaction fence', () => {
  const sampleDigest = sha256Digest('sample-eikona-candidate-01')

  const sampleRef: MuweaveAgentRefV1 = {
    elementId: 'eikona-candidates-run_01',
    owner: 'eikona',
    sourceRef: 'eikona://runs/run_01',
    digest: sampleDigest,
    title: '角色定妆候选 art_007\n第二行换行应折叠',
    domain: 'eikona',
    kind: 'eikona.candidate_group',
    artifactId: 'art_007',
    runId: 'run_01',
    role: 'character',
    width: 1152,
    height: 2048,
  }

  it('formats canonical sorted URIs and structured [MuWeaveRef] lines cleanly and round-trips via parseAgentRefUris', () => {
    expect(MUWEAVE_AGENT_REF_SCHEME).toBe('muweave://element/')
    const uri = formatAgentRefUri(sampleRef)
    expect(uri).toBe(
      `muweave://element/eikona-candidates-run_01?artifact=art_007&run=run_01&sha256=${sampleDigest}`,
    )

    const line = formatAgentRefLine(sampleRef)
    expect(line).toBe(
      `[MuWeaveRef uri=${uri} owner=eikona ref=eikona://runs/run_01 digest=sha256:${sampleDigest.slice(7, 19)} role=character size=1152x2048] 角色定妆候选 art_007 第二行换行应折叠`,
    )
    expect(line).not.toContain('\n')

    // Optional fields omitted cleanly when absent
    const minimal: MuweaveAgentRefV1 = {
      elementId: 'script-scenecard-scene_01',
      owner: 'auctra',
      sourceRef: 'scene_01',
      title: '第一场',
    }
    expect(formatAgentRefUri(minimal)).toBe('muweave://element/script-scenecard-scene_01')
    expect(formatAgentRefLine(minimal)).toBe(
      '[MuWeaveRef uri=muweave://element/script-scenecard-scene_01 owner=auctra ref=scene_01] 第一场',
    )

    const parsed = parseAgentRefUris(`请帮我对比 ${line} 以及 ${formatAgentRefUri(minimal)}。重复引用 ${uri}`)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toEqual({
      rawUri: uri,
      elementId: 'eikona-candidates-run_01',
      artifactId: 'art_007',
      runId: 'run_01',
      sha256: sampleDigest,
    })
    expect(parsed[1]).toEqual({
      rawUri: 'muweave://element/script-scenecard-scene_01',
      elementId: 'script-scenecard-scene_01',
    })
  })

  it('formats single and multi-select clipboard blocks in structured and uri_only modes while enforcing UTF-8 byte budgets', () => {
    expect(formatAgentRefsClipboard([])).toEqual({
      ok: false,
      code: 'empty',
      reason: expect.any(String),
    })

    const singleStructured = formatAgentRefsClipboard([sampleRef])
    expect(singleStructured.ok).toBe(true)
    if (singleStructured.ok) {
      expect(singleStructured.includedCount).toBe(1)
      expect(singleStructured.truncatedCount).toBe(0)
      expect(singleStructured.text.startsWith('[MuWeaveRef ')).toBe(true)
    }

    const singleUriOnly = formatAgentRefsClipboard([sampleRef], { mode: 'uri_only' })
    expect(singleUriOnly.ok).toBe(true)
    if (singleUriOnly.ok) {
      expect(singleUriOnly.text).toBe(formatAgentRefUri(sampleRef))
    }

    const ref2: MuweaveAgentRefV1 = {
      elementId: 'drama-assets-readiness',
      owner: 'scaena',
      sourceRef: 'owner:scaena:assets',
      assetRef: 'asset:scene_darkroom',
      role: 'scene',
      title: '暗室场景资产',
    }
    const multiStructured = formatAgentRefsClipboard([sampleRef, ref2], {
      projectId: 'proj_demo',
      revision: 42,
    })
    expect(multiStructured.ok).toBe(true)
    if (multiStructured.ok) {
      expect(multiStructured.includedCount).toBe(2)
      expect(multiStructured.truncatedCount).toBe(0)
      expect(multiStructured.text).toContain('# MuWeave Agent References (2 items · project proj_demo · rev 42)')
      expect(multiStructured.text).toContain('- [MuWeaveRef ')
      expect(parseAgentRefUris(multiStructured.text)).toHaveLength(2)
    }

    const multiUriOnly = formatAgentRefsClipboard([sampleRef, ref2], { mode: 'uri_only' })
    expect(multiUriOnly.ok).toBe(true)
    if (multiUriOnly.ok) {
      expect(multiUriOnly.text).not.toContain('[MuWeaveRef')
      expect(multiUriOnly.text.split('\n')).toHaveLength(2)
    }

    // 32 KiB default budget truncation across 320 references
    const manyRefs: MuweaveAgentRefV1[] = Array.from({ length: 320 }, (_, idx) => ({
      elementId: `eikona-candidates-run_${String(idx).padStart(3, '0')}`,
      owner: 'eikona',
      sourceRef: `eikona://runs/run_${String(idx).padStart(3, '0')}`,
      artifactId: `art_${String(idx).padStart(3, '0')}`,
      runId: `run_${String(idx).padStart(3, '0')}`,
      digest: sha256Digest(`cand-${idx}`),
      role: 'character',
      width: 1152,
      height: 2048,
      title: `角色造型候选第 ${idx + 1} 号参考图`,
    }))
    const budgeted = formatAgentRefsClipboard(manyRefs, { projectId: 'proj_320', revision: 7 })
    expect(budgeted.ok).toBe(true)
    if (budgeted.ok) {
      expect(Buffer.byteLength(budgeted.text, 'utf8')).toBeLessThanOrEqual(32_768)
      expect(budgeted.includedCount).toBeGreaterThan(0)
      expect(budgeted.truncatedCount).toBeGreaterThan(0)
      expect(budgeted.includedCount + budgeted.truncatedCount).toBe(320)
      expect(containsHostPath(budgeted.text)).toBe(false)
      expect(findPlaintextCredential(budgeted.text)).toBeUndefined()
    }
  })

  it('fails closed on host paths, plaintext credentials, media tokens, and raw prompt fields', () => {
    expect(() =>
      formatAgentRefUri({ ...sampleRef, elementId: '/Users/alice/secret.png' }),
    ).toThrow(/host filesystem path|safe opaque/)

    expect(() =>
      formatAgentRefLine({ ...sampleRef, title: 'Leak sk-1234567890abcdefghijklmnop' }),
    ).toThrow(/plaintext credential/)

    expect(() =>
      formatAgentRefLine({ ...sampleRef, title: 'Path /home/dev/private/shot.png' }),
    ).toThrow(/host filesystem path/)

    expect(() =>
      formatAgentRefLine({ ...sampleRef, sourceRef: '/api/muweave-dsh/media?token=abcdef1234567890' }),
    ).toThrow(/forbidden media URL/)

    const credClip = formatAgentRefsClipboard([{ ...sampleRef, title: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig' }])
    expect(credClip).toMatchObject({ ok: false, code: 'unsafe_payload' })

    const pathClip = formatAgentRefsClipboard([{ ...sampleRef, title: 'C:\\Users\\alice\\frame.png' }])
    expect(pathClip).toMatchObject({ ok: false, code: 'unsafe_payload' })

    const promptLeakClip = formatAgentRefsClipboard([
      { ...sampleRef, promptExcerpt: 'secret raw prompt' } as unknown as MuweaveAgentRefV1,
    ])
    expect(promptLeakClip).toMatchObject({ ok: false, code: 'unsafe_payload' })

    // parseAgentRefUris ignores unsafe URIs (host paths, tokens, traversal, credentials)
    const parsed = parseAgentRefUris([
      'muweave://element/good-el?artifact=art_1',
      'muweave://element/bad-token?token=secret12345678',
      'muweave://element/..%2Fetc%2Fpasswd',
      'muweave://element/bad-path?handle=/Users/alice/x.png',
      'muweave://element/bad-cred?run=sk-1234567890abcdefghij',
    ].join('\n'))
    expect(parsed).toEqual([
      { rawUri: 'muweave://element/good-el?artifact=art_1', elementId: 'good-el', artifactId: 'art_1' },
    ])
  })
})

describe('Bundle v10 optional aspectRatio/dominantTone validation & pure TS image header extraction', () => {
  it('validates optional aspectRatio and dominantTone backward-compatibly in consumer SDK', () => {
    const baseSummary = {
      elementId: 'eikona-candidates-run_1',
      domain: 'eikona',
      kind: 'eikona.candidate_group',
      title: 'Test',
      sourceOwner: 'eikona',
      sourceRef: 'eikona://runs/run_1',
      status: 'ready',
      digest: sha256Digest('el-1'),
      updatedAt: new Date().toISOString(),
    }

    // Legacy bundle without aspectRatio or dominantTone stays 100% valid
    expect(
      parseElementSummary({
        ...baseSummary,
        mediaBlobs: [{ blobDigest: sha256Digest('img'), mimeType: 'image/png', role: 'candidate' }],
      }).ok,
    ).toBe(true)

    // Valid v10 visual summary fields pass
    expect(
      parseElementSummary({
        ...baseSummary,
        mediaBlobs: [
          {
            blobDigest: sha256Digest('img'),
            mimeType: 'image/png',
            role: 'candidate',
            width: 1152,
            height: 2048,
            aspectRatio: 0.5625,
            dominantTone: { l: 0.34, c: 0.03, h: 220 },
          },
        ],
      }).ok,
    ).toBe(true)

    // Invalid aspectRatio rejected
    expect(
      parseElementSummary({
        ...baseSummary,
        mediaBlobs: [{ blobDigest: sha256Digest('img'), mimeType: 'image/png', role: 'candidate', aspectRatio: 0.01 }],
      }),
    ).toMatchObject({ ok: false, code: 'contract_mismatch' })

    // Invalid dominantTone (h === 360 or c > 0.4) rejected via parseBundleIndex too
    expect(
      parseBundleIndex({
        schemaVersion: 'muweave.index.v1',
        projectId: 'proj_1',
        title: 'Test',
        revision: 1,
        generatedAt: new Date().toISOString(),
        ownerStates: { eikona: 'ready', auctra: 'empty', scaena: 'empty', pi: 'empty', dsh: 'empty' },
        counts: { total: 1, byDomain: { eikona: 1, script: 0, drama: 0, harness: 0 } },
        elements: [
          {
            ...baseSummary,
            mediaBlobs: [
              {
                blobDigest: sha256Digest('img'),
                mimeType: 'image/png',
                role: 'candidate',
                dominantTone: { l: 0.3, c: 0.02, h: 360 },
              },
            ],
          },
        ],
      }),
    ).toMatchObject({ ok: false, code: 'contract_mismatch' })
  })

  it('extracts PNG, JPEG (SOF0/SOF2), and WebP (VP8/VP8L/VP8X) dimensions and populates putCasBlob + normalizeEikonaPayload', async () => {
    expect(extractImageDimensions(makeMinimalPngHeader(1152, 2048), 'image/png')).toEqual({ width: 1152, height: 2048 })
    expect(extractImageDimensions(makeMinimalJpegHeader(1920, 1080, 0xc0), 'image/jpeg')).toEqual({ width: 1920, height: 1080 })
    expect(extractImageDimensions(makeMinimalJpegHeader(1024, 1536, 0xc2), 'image/jpeg')).toEqual({ width: 1024, height: 1536 })
    expect(extractImageDimensions(makeMinimalWebpVp8(800, 600), 'image/webp')).toEqual({ width: 800, height: 600 })
    expect(extractImageDimensions(makeMinimalWebpVp8l(720, 1280), 'image/webp')).toEqual({ width: 720, height: 1280 })
    expect(extractImageDimensions(makeMinimalWebpVp8x(2048, 1152), 'image/webp')).toEqual({ width: 2048, height: 1152 })
    expect(extractImageDimensions(new Uint8Array([1, 2, 3]), 'image/png')).toBeUndefined()

    expect(computeAspectRatio(1152, 2048)).toBe(0.5625)
    expect(computeAspectRatio(50_000, 10)).toBe(10)
    expect(computeAspectRatio(10, 50_000)).toBe(0.1)

    // Deterministic dominantTone never enters the [30, 80] orange band and keeps chroma <= 0.05
    for (let i = 0; i < 64; i += 1) {
      const tone = computeDominantToneFromDigest(sha256Digest(`tile-${i}`))
      expect(tone.l).toBeGreaterThanOrEqual(0)
      expect(tone.l).toBeLessThanOrEqual(1)
      expect(tone.c).toBeGreaterThanOrEqual(0)
      expect(tone.c).toBeLessThanOrEqual(0.05)
      expect(tone.h).toBeGreaterThanOrEqual(0)
      expect(tone.h).toBeLessThan(360)
      expect(tone.h < 30 || tone.h > 80).toBe(true)
    }

    const ws = await mkdtemp(path.join(tmpdir(), 'muweave-cas-dims-'))
    try {
      await initBundle(ws)
      const blob = await putCasBlob(ws, makeMinimalPngHeader(1152, 2048), 'image/png', 'candidate')
      expect(blob.width).toBe(1152)
      expect(blob.height).toBe(2048)
      expect(blob.aspectRatio).toBe(0.5625)
      expect(blob.dominantTone).toBeDefined()
      expect(blob.dominantTone!.c).toBeLessThanOrEqual(0.05)
      expect(blob.dominantTone!.h < 30 || blob.dominantTone!.h > 80).toBe(true)

      const normalized = normalizeEikonaPayload({
        schema_version: 'eikona.review_packet.v1',
        run_id: 'run_dims_01',
        review_state: 'waiting_review',
        candidates: [
          {
            artifact_id: 'art_dims_1',
            handle: 'char_lead_v1',
            uri: 'eikona://runs/run_dims_01/art_dims_1',
            role: 'character',
            width: 1152,
            height: 2048,
            sha256: blob.blobDigest,
            mime_type: 'image/png',
          },
        ],
      })
      expect(normalized).toHaveLength(1)
      expect(normalized[0]!.mediaBlobs?.[0]).toMatchObject({
        blobDigest: blob.blobDigest,
        width: 1152,
        height: 2048,
        aspectRatio: 0.5625,
      })
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})
