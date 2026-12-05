import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { buildSafeCliEnv, defaultCliRunner, redactCliStderr, type CliRunner } from '@yeisme/muweave-bundle'
import { CreatorHostService, type JobRecordV1 } from '@yeisme/dsh-muweave-core'
import { CapabilityRegistry } from '../packages/dsh-muweave-core/src/capabilities/registry'
import { BLOCKED_ADAPTERS } from '../packages/dsh-muweave-core/src/capabilities/blocked'
import { probeMediaBeforeCas } from '../packages/dsh-muweave-core/src/capabilities/media-probe'
import { extractOwnerErrorCode, parseOwnerJson } from '../packages/dsh-muweave-core/src/capabilities/types'

const PROMPT = 'a rainy rooftop confrontation with neon reflections'

function makeValidPng(): Buffer {
  // Minimal valid 1x1 PNG header + IHDR + IEND
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(25)
  ihdr.writeUInt32BE(13, 0)
  ihdr.write('IHDR', 4, 'ascii')
  ihdr.writeUInt32BE(1, 8) // width
  ihdr.writeUInt32BE(1, 12) // height
  ihdr[16] = 8 // bit depth
  ihdr[17] = 2 // RGB
  const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])
  return Buffer.concat([sig, ihdr, iend])
}

function makeValidWav(samples = 800): Buffer {
  const dataSize = samples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVEfmt ', 8, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(16000, 24)
  buf.writeUInt32LE(32000, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i += 1) buf.writeInt16LE((i % 32) * 100, 44 + i * 2)
  return buf
}

function makeValidMp3(): Buffer {
  // ID3v2 header (10 bytes, size=0) + valid MPEG1 Layer3 128kbps 44.1kHz frame sync header + payload
  const id3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
  const frame = Buffer.alloc(417)
  frame[0] = 0xff
  frame[1] = 0xfb
  frame[2] = 0x90
  frame[3] = 0x00
  return Buffer.concat([id3, frame])
}

function makeValidMp4(): Buffer {
  const ftyp = Buffer.alloc(20)
  ftyp.writeUInt32BE(20, 0)
  ftyp.write('ftyp', 4, 'ascii')
  ftyp.write('isom', 8, 'ascii')
  ftyp.writeUInt32BE(0x200, 12)
  ftyp.write('mp41', 16, 'ascii')

  const moov = Buffer.alloc(24)
  moov.writeUInt32BE(24, 0)
  moov.write('moov', 4, 'ascii')
  moov.write('mvhd', 12, 'ascii')

  const mdat = Buffer.alloc(24)
  mdat.writeUInt32BE(24, 0)
  mdat.write('mdat', 4, 'ascii')
  mdat.fill(0x11, 8)
  return Buffer.concat([ftyp, moov, mdat])
}

const IMG = makeValidPng()
const IMG_SHA = `sha256:${createHash('sha256').update(IMG).digest('hex')}`
const WAV = makeValidWav()
const WAV_SHA = `sha256:${createHash('sha256').update(WAV).digest('hex')}`
const MP3 = makeValidMp3()
const MP4 = makeValidMp4()
const MP4_SHA = `sha256:${createHash('sha256').update(MP4).digest('hex')}`

interface Harness {
  svc: CreatorHostService
  calls: Array<{ bin: string; args: string[]; stdin?: string }>
  dir: string
  data: string
  setStatus(s: string): void
}

const dirs: string[] = []
const services: CreatorHostService[] = []
afterEach(async () => {
  for (const s of services.splice(0)) s.dispose()
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true })
})

async function setup(opts: {
  installed?: string[]
  estimateUsd?: number | null
  settings?: Record<string, unknown>
  customRunner?: CliRunner
  ffprobe?: CreatorHostService extends never ? never : NonNullable<ConstructorParameters<typeof CreatorHostService>[0]>['ffprobe']
} = {}): Promise<Harness> {
  const dir = await mkdtemp(path.join(tmpdir(), 'muweave-cap-'))
  dirs.push(dir)
  const data = path.join(dir, 'plugin-data')
  const art = path.join(dir, 'art.png')
  await writeFile(art, IMG)
  const installed = new Set(opts.installed ?? ['eikona', 'sonora', 'scaena', 'auctra', 'anatomia', 'pinax', 'manju-hotlist'])
  let status = 'running'
  const calls: Harness['calls'] = []
  const runner: CliRunner = async (bin, args, runOpts) => {
    calls.push({ bin, args: [...args], ...(runOpts.stdin !== undefined ? { stdin: runOpts.stdin } : {}) })
    const a = [...args]
    if (!installed.has(bin)) return { exitCode: 1, stdout: '', stderr: 'not found' }
    if (a[0] === '--version') return { exitCode: 0, stdout: 'v1', stderr: '' }
    if (opts.customRunner) {
      const custom = await opts.customRunner(bin, args, runOpts)
      if (custom.stderr !== '__FALLTHROUGH__') return custom
    }
    if (bin === 'eikona' && a[0] === 'generate' && a.includes('--dry-run')) {
      const payload = opts.estimateUsd === null ? {} : { estimated_usd: opts.estimateUsd ?? 0.4 }
      return { exitCode: 0, stdout: JSON.stringify({ data: payload }), stderr: '' }
    }
    if (bin === 'eikona' && a[0] === 'generate') {
      const out = a[a.indexOf('--output-dir') + 1]!
      await mkdir(out, { recursive: true })
      await writeFile(path.join(out, 'art.png'), IMG)
      return { exitCode: 0, stdout: JSON.stringify({ data: { run_id: a[a.indexOf('--run-id') + 1] } }), stderr: '' }
    }
    if (bin === 'eikona' && a[0] === 'status') {
      return { exitCode: 0, stdout: JSON.stringify({ data: { status, cost: { actual_usd: 0.35 }, artifacts: [{ artifact_id: 'art_1', sha256: IMG_SHA, mime_type: 'image/png', path: art }] } }), stderr: '' }
    }
    if (bin === 'eikona' && a[0] === 'feedback') return { exitCode: 0, stdout: '{}', stderr: '' }
    return { exitCode: 1, stdout: '', stderr: 'unexpected' }
  }
  if (opts.settings) {
    await mkdir(data, { recursive: true })
    await writeFile(path.join(data, 'settings.v1.json'), JSON.stringify(opts.settings))
  }
  const svc = new CreatorHostService({ defaultWorkspaceDir: dir, pluginDataDir: data, runner, ...(opts.ffprobe ? { ffprobe: opts.ffprobe } : {}) })
  services.push(svc)
  return { svc, calls, dir, data, setStatus: (s) => { status = s } }
}

const rpc = (h: Harness, action: string, payload: Record<string, unknown> = {}) => h.svc.handleRpcAction(action, payload)
const ownerCalls = (h: Harness) => h.calls.filter((c) => c.args[0] === 'generate' && !c.args.includes('--dry-run'))
const engineOf = (h: Harness) => (h.svc as unknown as { capabilities: { engine: { tick(): Promise<void> } } }).capabilities.engine

async function requestJob(h: Harness, key = 'k1', anchor?: Record<string, unknown>): Promise<JobRecordV1> {
  const est = await rpc(h, 'capability.estimate', { capabilityId: 'eikona.image.generate', input: { prompt: PROMPT }, slots: 2, ...(anchor ? { anchor } : {}) })
  if (!est.ok) throw new Error(JSON.stringify(est))
  const id = (est.data as { estimate: { estimateId: string } }).estimate.estimateId
  const req = await rpc(h, 'job.request', { estimateId: id, idempotencyKey: key, requestedBy: 'ui' })
  if (!req.ok) throw new Error(JSON.stringify(req))
  return (req.data as { job: JobRecordV1 }).job
}

describe('capability catalog and 10/10 unlock', () => {
  it('unlocks all 10/10 capabilities when all owner CLIs are installed and reports OWNER_NOT_INSTALLED when missing', async () => {
    expect(BLOCKED_ADAPTERS).toEqual([])
    const hAll = await setup()
    const catAll = await rpc(hAll, 'capability.catalog')
    const capsAll = (catAll as { data: { paidEnabled: boolean; capabilities: Array<{ capabilityId: string; available: boolean; unavailableReason?: string }> } }).data
    expect(capsAll.capabilities).toHaveLength(10)
    expect(capsAll.capabilities.every((c) => c.available)).toBe(true)

    const h = await setup({ installed: ['eikona', 'sonora', 'scaena', 'auctra', 'anatomia'] })
    const cat = await rpc(h, 'capability.catalog')
    const caps = (cat as { data: { paidEnabled: boolean; capabilities: Array<{ capabilityId: string; available: boolean; unavailableReason?: string }> } }).data
    const by = Object.fromEntries(caps.capabilities.map((c) => [c.capabilityId, c]))
    expect(caps.paidEnabled).toBe(false)
    expect(by['eikona.image.generate']!.available).toBe(true)
    expect(by['sonora.sfx.generate']!.available).toBe(true)
    expect(by['sonora.voice.tts']!.available).toBe(true)
    expect(by['sonora.music.generate']!.available).toBe(true)
    expect(by['scaena.shot.draw']!.available).toBe(true)
    expect(by['scaena.shot.video']!.available).toBe(true)
    expect(by['anatomia.reference.analyze']!.available).toBe(true)
    expect(by['auctra.text.generate']!.available).toBe(true)
    expect(by['pinax.inbox.capture']!.available).toBe(false)
    expect(by['pinax.inbox.capture']!.unavailableReason).toBe('OWNER_NOT_INSTALLED')
    expect(by['manju-hotlist.research.query']!.unavailableReason).toBe('OWNER_NOT_INSTALLED')

    const est = await rpc(h, 'capability.estimate', { capabilityId: 'eikona.image.generate', input: { prompt: PROMPT }, slots: 4 })
    expect(est.ok).toBe(true)
    expect(ownerCalls(h)).toHaveLength(0)
    const e = (est as { data: { estimate: { estimate: { amount: number }; title: string } } }).data.estimate
    expect(e.estimate.amount).toBe(0.4)
    expect(e.title.length).toBeLessThanOrEqual(24)

    const unavail = await rpc(h, 'capability.estimate', { capabilityId: 'pinax.inbox.capture', input: { text: 'idea' } })
    expect(unavail.ok ? '' : unavail.error.code).toBe('CAPABILITY_UNAVAILABLE')
  })

  it('rejects job.request from other requesters and bad eikona decisions', async () => {
    const h = await setup()
    const est = await rpc(h, 'capability.estimate', { capabilityId: 'eikona.image.generate', input: { prompt: PROMPT } })
    const id = (est as { data: { estimate: { estimateId: string } } }).data.estimate.estimateId
    const bad = await rpc(h, 'job.request', { estimateId: id, idempotencyKey: 'x', requestedBy: 'system' })
    expect(bad.ok).toBe(false)
    const dec = await rpc(h, 'eikona.feedback.decide', { runId: 'r', artifactId: 'a', decision: 'maybe', idempotencyKey: 'i' })
    expect(dec.ok ? '' : dec.error.code).toBe('eikona/invalid_decision')
  })

  it('caches failed binary probes with a 30s TTL and supports manual invalidation (A-06)', async () => {
    let nowMs = 1_000_000
    let installed = false
    let probeCalls = 0
    const reg = new CapabilityRegistry(undefined, { failureTtlMs: 30_000, now: () => nowMs })
    const runner: CliRunner = async () => {
      probeCalls += 1
      return installed ? { exitCode: 0, stdout: 'v1', stderr: '' } : { exitCode: 1, stdout: '', stderr: 'not found' }
    }
    const ctx = { runner, cwd: tmpdir(), tmpDir: path.join(tmpdir(), 't') }
    const adapter = reg.find('pinax.inbox.capture')!

    expect((await reg.describe(ctx, adapter)).available).toBe(false)
    expect(probeCalls).toBe(1)

    // Still within 30s TTL -> cached failure
    nowMs += 15_000
    installed = true
    expect((await reg.describe(ctx, adapter)).available).toBe(false)
    expect(probeCalls).toBe(1)

    // Past 30s TTL -> re-probes and succeeds
    nowMs += 20_000
    expect((await reg.describe(ctx, adapter)).available).toBe(true)
    expect(probeCalls).toBe(2)

    // Manual invalidation clears cache immediately
    installed = false
    reg.invalidateProbe('pinax')
    expect((await reg.describe(ctx, adapter)).available).toBe(false)
    expect(probeCalls).toBe(3)
  })

  it('falls back from --version to version subcommand for CLIs like anatomia/pinax/manju-hotlist (T5-03)', async () => {
    const reg = new CapabilityRegistry(undefined, { failureTtlMs: 30_000 })
    const calls: string[][] = []
    const runner: CliRunner = async (_bin, args) => {
      calls.push([...args])
      if (args[0] === '--version') return { exitCode: 2, stdout: '', stderr: 'Error: unknown flag: --version' }
      if (args[0] === 'version') return { exitCode: 0, stdout: '0.4.0', stderr: '' }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' }
    }
    const ctx = { runner, cwd: tmpdir(), tmpDir: path.join(tmpdir(), 't') }
    const adapter = reg.find('anatomia.reference.analyze')!
    expect((await reg.describe(ctx, adapter)).available).toBe(true)
    expect(calls).toEqual([['--version'], ['version']])

    // ENOENT should NOT invoke fallback version subcommand
    const enoentCalls: string[][] = []
    const reg2 = new CapabilityRegistry(undefined, { failureTtlMs: 30_000 })
    const enoentRunner: CliRunner = async (_bin, args) => {
      enoentCalls.push([...args])
      return { exitCode: 127, stdout: '', stderr: 'spawn missing-bin ENOENT' }
    }
    expect((await reg2.describe({ ...ctx, runner: enoentRunner }, adapter)).available).toBe(false)
    expect(enoentCalls).toEqual([['--version']])
  })
})

describe('approval gates (S-06)', () => {
  it('blocks before the owner for PAID_DISABLED, CEILING_BELOW_ESTIMATE, UNKNOWN_COST_NOT_ACCEPTED, BUDGET_EXCEEDED', async () => {
    const h = await setup()
    const job = await requestJob(h)
    const code = async (payload: Record<string, unknown>) => {
      const r = await rpc(h, 'job.approve', { jobId: job.jobId, ...payload })
      return r.ok ? 'ok' : r.error.code
    }
    expect(await code({ ceiling: { unit: 'usd', amount: 1 } })).toBe('PAID_DISABLED')
    await mkdir(h.data, { recursive: true })
    await writeFile(path.join(h.data, 'settings.v1.json'), JSON.stringify({ paidEnabled: true, dailyCap: { usd: 0.5 } }))
    expect(await code({ ceiling: { unit: 'usd', amount: 0.1 } })).toBe('CEILING_BELOW_ESTIMATE')
    expect(await code({ ceiling: { unit: 'usd', amount: 0 } })).toBe('CEILING_BELOW_ESTIMATE')
    expect(await code({ ceiling: { unit: 'credits', amount: 5 } })).toBe('CEILING_BELOW_ESTIMATE')
    expect(await code({ ceiling: { unit: 'usd', amount: 0.9 } })).toBe('BUDGET_EXCEEDED')
    expect(ownerCalls(h)).toHaveLength(0)

    const h2 = await setup({ estimateUsd: null, settings: { paidEnabled: true } })
    const unk = await requestJob(h2)
    expect((await rpc(h2, 'job.approve', { jobId: unk.jobId, ceiling: { unit: 'usd', amount: 0 }, acceptUnknownCost: true })).ok).toBe(false)
    const r = await rpc(h2, 'job.approve', { jobId: unk.jobId, ceiling: { unit: 'usd', amount: 1 } })
    expect(r.ok ? 'ok' : r.error.code).toBe('UNKNOWN_COST_NOT_ACCEPTED')
    expect(ownerCalls(h2)).toHaveLength(0)
  })

  it('approves free unit:none tasks without paidEnabled and allows $0 ceiling for $0 estimates (S-06)', async () => {
    const h = await setup({
      // paidEnabled stays FALSE!
      customRunner: async (bin, args) => {
        if (bin === 'manju-hotlist' && args[0] === 'works') {
          return { exitCode: 0, stdout: JSON.stringify({ data: { works: [{ title: '都市逆袭', rank: 1 }] } }), stderr: '' }
        }
        return { exitCode: 1, stdout: '', stderr: '__FALLTHROUGH__' }
      },
    })
    const est = await rpc(h, 'capability.estimate', { capabilityId: 'manju-hotlist.research.query', input: { query: '都市逆袭' } })
    expect(est.ok).toBe(true)
    const estObj = (est as { data: { estimate: { estimateId: string; costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
    expect(estObj.costClass).toBe('free')
    expect(estObj.estimate).toEqual({ unit: 'none' })

    const req = await rpc(h, 'job.request', { estimateId: estObj.estimateId, idempotencyKey: 'free-1', requestedBy: 'ui' })
    const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId
    const ap = await rpc(h, 'job.approve', { jobId, ceiling: { unit: 'none' } })
    expect(ap.ok).toBe(true)
    await engineOf(h).tick()
    const got = (await rpc(h, 'job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]!.status).toBe('done')
    expect(got.data.job.slots[0]!.mime).toBe('application/json')

    // Also verify $0 priced estimate does not deadlock when ceiling is { unit: 'usd', amount: 0 }
    const hZero = await setup({ estimateUsd: 0, settings: { paidEnabled: true } })
    const zEst = await rpc(hZero, 'capability.estimate', { capabilityId: 'eikona.image.generate', input: { prompt: PROMPT }, slots: 1 })
    const zEstObj = (zEst as { data: { estimate: { estimateId: string; estimate: { unit: string } } } }).data.estimate
    expect(zEstObj.estimate.unit).toBe('none')
    const zReq = await rpc(hZero, 'job.request', { estimateId: zEstObj.estimateId, idempotencyKey: 'zero-1', requestedBy: 'ui' })
    const zJob = (zReq as { data: { job: JobRecordV1 } }).data.job
    // Simulate a legacy $0 usd estimate directly to verify approveLocked allows ceiling >= 0 when est.amount === 0
    zJob.estimate = { unit: 'usd', amount: 0 }
    const zAp = await rpc(hZero, 'job.approve', { jobId: zJob.jobId, ceiling: { unit: 'usd', amount: 0 } })
    expect(zAp.ok).toBe(true)
  })

  it('enforces UNKNOWN_COST_NOT_ACCEPTED on anatomia/auctra/sonora/scaena unknown estimates (S-06)', async () => {
    const h = await setup({
      settings: { paidEnabled: true },
      customRunner: async (bin, args) => {
        if (bin === 'anatomia' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'dry_run' }), stderr: '' }
        }
        if (bin === 'auctra' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'dry_run' } }), stderr: '' }
        }
        if (bin === 'sonora' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'dry_run' } }), stderr: '' }
        }
        if (bin === 'scaena' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ data: { cost_known: false } }), stderr: '' }
        }
        return { exitCode: 1, stdout: '', stderr: '__FALLTHROUGH__' }
      },
    })
    const cases = [
      { capabilityId: 'anatomia.reference.analyze', input: { source: 'clip.mp4', engine: 'model' } },
      { capabilityId: 'auctra.text.generate', input: { prompt: 'scene 1', driver: 'agy' } },
      { capabilityId: 'sonora.voice.tts', input: { text: 'hello', provider: 'elevenlabs' } },
      { capabilityId: 'sonora.music.generate', input: { prompt: 'cinematic strings', provider: 'suno-kie' } },
      { capabilityId: 'scaena.shot.video', input: { prompt: 'drone shot', model: 'seedance-1.5-pro' } },
    ]
    for (const [idx, c] of cases.entries()) {
      const est = await rpc(h, 'capability.estimate', c)
      expect(est.ok).toBe(true)
      const e = (est as { data: { estimate: { estimateId: string; costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
      expect(e.costClass).toBe('unknown')
      expect(e.estimate).toEqual({ unit: 'usd' })
      expect(e.estimate.amount).toBeUndefined()

      const req = await rpc(h, 'job.request', { estimateId: e.estimateId, idempotencyKey: `unk-${idx}`, requestedBy: 'ui' })
      const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId
      const blocked = await rpc(h, 'job.approve', { jobId, ceiling: { unit: 'usd', amount: 1 } })
      expect(blocked.ok ? 'ok' : blocked.error.code).toBe('UNKNOWN_COST_NOT_ACCEPTED')
    }
  })

  it('approves once with ceiling flag and idempotency-derived run id, then fills valid PNG slots into CAS', async () => {
    const h = await setup({ settings: { paidEnabled: true } })
    const job = await requestJob(h, 'k-approve', { shotRef: 'shot_1' })
    const ok = await rpc(h, 'job.approve', { jobId: job.jobId, ceiling: { unit: 'usd', amount: 0.5 } })
    expect(ok.ok).toBe(true)
    const sub = ownerCalls(h)
    expect(sub).toHaveLength(1)
    expect(sub[0]!.args).toContain('--max-cost-usd')
    expect(sub[0]!.args[sub[0]!.args.indexOf('--max-cost-usd') + 1]).toBe('0.5')
    expect(sub[0]!.args).toContain('--approve-cost')
    expect(sub[0]!.args).toContain('--run-id')
    expect(sub[0]!.args.join(' ')).not.toContain(PROMPT)
    expect(await readdir(path.join(h.data, 'tmp-requests'))).toEqual([])
    const again = await rpc(h, 'job.approve', { jobId: job.jobId, ceiling: { unit: 'usd', amount: 0.5 } })
    expect(again.ok ? 'ok' : again.error.code).toBe('APPROVAL_REQUIRED')
    expect(ownerCalls(h)).toHaveLength(1)

    h.setStatus('succeeded')
    await engineOf(h).tick()
    const got = await rpc(h, 'job.get', { jobId: job.jobId })
    const j = (got as { data: { job: JobRecordV1 } }).data.job
    expect(j.status).toBe('waiting_for_human')
    expect(j.slots[0]).toMatchObject({ status: 'done', sha256: IMG_SHA, mime: 'image/png' })
    expect(j.slots[1]!.status).toBe('skipped')
    expect(j.actualCost).toEqual({ unit: 'usd', amount: 0.35 })

    const rev = await rpc(h, 'job.slot.review', { jobId: job.jobId, slotId: 'slot_1', decision: 'accept', linkToShot: true })
    expect(rev.ok).toBe(true)
    expect((rev as { data: { job: JobRecordV1 } }).data.job.status).toBe('completed')
    const root = path.join(h.dir, '.muweave')
    let bindings = ''
    for (const f of await readdir(root)) if (f.endsWith('.json')) bindings += await readFile(path.join(root, f), 'utf8')
    expect(bindings).toContain('shot_1')
    const budget = await rpc(h, 'budget.status')
    expect((budget as { data: { lines: Array<{ spent: number }> } }).data.lines[0]!.spent).toBeCloseTo(0.35)
  })
})

describe('unified anti-hallucination media probe gate before CAS (H-05)', () => {
  it('rejects disguised JSON WAV, fake PNG, 0-byte files, header-only WAV, and ffprobe failures', async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), 'muweave-probe-'))
    dirs.push(tmp)

    // JSON serialized as WAV (Sonora H-01 hallucination scenario)
    const fakeWav = await probeMediaBeforeCas(Buffer.from('{"job_id":"tts_1","status":"ok"}'), 'audio/wav')
    expect(fakeWav.ok).toBe(false)
    if (!fakeWav.ok) expect(fakeWav.errorCode).toBe('MEDIA_PROBE_DISGUISED_TEXT')

    // Fake PNG text
    const fakePng = await probeMediaBeforeCas(Buffer.from('fake-png-bytes'), 'image/png')
    expect(fakePng.ok).toBe(false)
    if (!fakePng.ok) expect(fakePng.errorCode).toBe('MEDIA_PROBE_MAGIC_MISMATCH')

    // 0-byte empty file
    const empty = await probeMediaBeforeCas(Buffer.alloc(0), 'audio/wav')
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.errorCode).toBe('MEDIA_PROBE_EMPTY')

    // Header-only 44-byte WAV (0 audio samples)
    const headerOnlyWav = makeValidWav(0)
    const zeroDur = await probeMediaBeforeCas(headerOnlyWav, 'audio/wav')
    expect(zeroDur.ok).toBe(false)
    if (!zeroDur.ok) expect(zeroDur.errorCode).toBe('MEDIA_PROBE_ZERO_DURATION')

    // Truncated / non-MP4 bytes claiming video/mp4
    const fakeMp4 = await probeMediaBeforeCas(Buffer.from('<html>502 Bad Gateway</html>'), 'video/mp4')
    expect(fakeMp4.ok).toBe(false)
    if (!fakeMp4.ok) expect(fakeMp4.errorCode).toBe('MEDIA_PROBE_DISGUISED_TEXT')

    // Valid PNG, WAV, MP3, MP4 pass
    expect((await probeMediaBeforeCas(IMG, 'image/png')).ok).toBe(true)
    expect((await probeMediaBeforeCas(WAV, 'audio/x-wav'))).toMatchObject({ ok: true, mime: 'audio/wav' })
    expect((await probeMediaBeforeCas(MP3, 'audio/mpeg')).ok).toBe(true)
    expect((await probeMediaBeforeCas(MP4, 'video/mp4')).ok).toBe(true)

    // ffprobe catches missing stream or 0 duration
    const noAudioStream = await probeMediaBeforeCas(WAV, 'audio/wav', {
      tmpDir: tmp,
      ffprobe: async () => ({ available: true, ok: true, streams: [{ codecType: 'data' }], durationSec: 1.2 }),
    })
    expect(noAudioStream).toMatchObject({ ok: false, errorCode: 'MEDIA_PROBE_INVALID_STREAM' })

    const zeroFfprobeDur = await probeMediaBeforeCas(MP4, 'video/mp4', {
      tmpDir: tmp,
      ffprobe: async () => ({ available: true, ok: true, streams: [{ codecType: 'video' }], durationSec: 0 }),
    })
    expect(zeroFfprobeDur).toMatchObject({ ok: false, errorCode: 'MEDIA_PROBE_ZERO_DURATION' })

    const goodFfprobe = await probeMediaBeforeCas(MP4, 'video/mp4', {
      tmpDir: tmp,
      ffprobe: async () => ({ available: true, ok: true, streams: [{ codecType: 'video', durationSec: 5.0 }], durationSec: 5.0 }),
    })
    expect(goodFfprobe).toMatchObject({ ok: true, mime: 'video/mp4', durationMs: 5000 })
  })

  it('blocks disguised JSON WAV from entering CAS inside JobEngine.applyPoll', async () => {
    const fakeJsonWav = Buffer.from(JSON.stringify({ audio_asset_ref: 'asset_1' }))
    const fakeSha = `sha256:${createHash('sha256').update(fakeJsonWav).digest('hex')}`
    const h = await setup({
      settings: { paidEnabled: true },
      customRunner: async (bin, args) => {
        if (bin === 'sonora' && args[0] === 'tts' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ data: { estimated_cost_usd: 0.01 } }), stderr: '' }
        }
        if (bin === 'sonora' && args[0] === 'tts' && args[1] === 'generate') {
          const outFile = args[args.indexOf('--output-file') + 1]!
          await writeFile(outFile, fakeJsonWav)
          return { exitCode: 0, stdout: JSON.stringify({ data: { job_id: 'tts_fake_1', status: 'succeeded' } }), stderr: '' }
        }
        if (bin === 'sonora' && args[0] === 'tts' && args[1] === 'job') {
          return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'succeeded', sha256: fakeSha, mime_type: 'audio/wav' } }), stderr: '' }
        }
        return { exitCode: 1, stdout: '', stderr: '__FALLTHROUGH__' }
      },
    })
    const est = await rpc(h, 'capability.estimate', { capabilityId: 'sonora.voice.tts', input: { text: '你好', provider: 'minimax' } })
    const req = await rpc(h, 'job.request', { estimateId: (est as any).data.estimate.estimateId, idempotencyKey: 'fake-wav-1', requestedBy: 'ui' })
    const jobId = (req as any).data.job.jobId
    await rpc(h, 'job.approve', { jobId, ceiling: { unit: 'usd', amount: 0.1 } })
    await engineOf(h).tick()
    const got = (await rpc(h, 'job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('failed')
    expect(got.data.job.slots[0]!.status).toBe('failed')
    expect(got.data.job.slots[0]!.ownerErrorCode).toBe('MEDIA_PROBE_DISGUISED_TEXT')
    expect(got.data.job.slots[0]!.sha256).toBeUndefined()
  })
})

describe('sonora sfx / tts / music adapters (C-01, C-04, S-07, H-05, unlock)', () => {
  it('sonora.sfx.generate enforces --target, confines output reads, and never returns done without bytes', async () => {
    const { sonoraSfxGenerate } = await import('../packages/dsh-muweave-core/src/capabilities/sonora')
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-son-'))
    const outside = await mkdtemp(path.join(tmpdir(), 'muweave-son-out-'))
    dirs.push(dir, outside)
    await writeFile(path.join(dir, 'a.mp3'), MP3)
    await writeFile(path.join(outside, 'b.mp3'), MP3)

    const calls: string[][] = []
    const runner: CliRunner = async (_bin, args) => {
      const a = [...args]
      calls.push(a)
      if (a[0] === 'sfx' && a[1] === 'estimate') return { exitCode: 0, stdout: JSON.stringify({ data: { estimated_cost_usd: 0.02 } }), stderr: '' }
      if (a[0] === 'sfx' && a[1] === 'generate') return { exitCode: 0, stdout: JSON.stringify({ data: { job_id: 'sfx_1' } }), stderr: '' }
      if (a[0] === 'sfx' && a[1] === 'job') return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'done', path: 'a.mp3', mime_type: 'audio/mpeg' } }), stderr: '' }
      return { exitCode: 1, stdout: '', stderr: '' }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'tmp') }

    // Parameter injection on target is rejected
    const badTarget = await sonoraSfxGenerate.estimate(ctx, { target: '--evil', text: 'thunder' }, 1)
    expect(badTarget.ok).toBe(false)

    // Missing target is rejected
    const noTarget = await sonoraSfxGenerate.estimate(ctx, { text: 'thunder' }, 1)
    expect(noTarget.ok).toBe(false)

    const est = await sonoraSfxGenerate.estimate(ctx, { target: 'elevenlabs/sfx-v2', text: 'thunder', durationSeconds: 3 }, 1)
    expect(est.ok).toBe(true)
    expect(calls[0]).toContain('--target')
    expect(calls[0]![calls[0]!.indexOf('--target') + 1]).toBe('elevenlabs/sfx-v2')

    const sub = await sonoraSfxGenerate.submit(ctx, {
      jobId: 'j_sfx_1',
      idempotencyKey: 'idem-sfx-1',
      input: { target: 'elevenlabs/sfx-v2', text: 'thunder', durationSeconds: 3 },
      slots: 1,
      ceiling: { unit: 'usd', amount: 0.1 },
      acceptUnknownCost: false,
    })
    expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'sfx_1' })
    expect(calls[1]).toContain('--target')
    expect(calls[1]![calls[1]!.indexOf('--target') + 1]).toBe('elevenlabs/sfx-v2')

    const okPoll = await sonoraSfxGenerate.poll(ctx, 'sfx_1', 1, 'j_sfx_1')
    expect(okPoll.state).toBe('done')
    expect(okPoll.slots[0]!.bytes).toEqual(MP3)
    expect(calls[2]).toContain('--')

    // Path outside workspace rejected
    const outsideRunner: CliRunner = async () => ({ exitCode: 0, stdout: JSON.stringify({ data: { status: 'done', path: path.join(outside, 'b.mp3') } }), stderr: '' })
    const outRes = await sonoraSfxGenerate.poll({ runner: outsideRunner, cwd: dir, tmpDir: path.join(dir, 'tmp') }, 'job1', 1)
    expect(outRes.state).toBe('failed')
    expect(outRes.slots[0]!.status).toBe('failed')
    expect(outRes.slots[0]!.bytes).toBeUndefined()

    // Missing filePath NEVER silently returns done
    const missingRunner: CliRunner = async () => ({ exitCode: 0, stdout: JSON.stringify({ data: { status: 'done' } }), stderr: '' })
    const missRes = await sonoraSfxGenerate.poll({ runner: missingRunner, cwd: dir, tmpDir: path.join(dir, 'tmp') }, 'job1', 1)
    expect(missRes.state).toBe('failed')
    expect(missRes.slots[0]!.status).toBe('failed')
    expect(missRes.slots[0]!.ownerErrorCode).toBe('OUTPUT_MISSING')
  })

  it('sonora.voice.tts fixes maxSlots=1, uses --confirm-external-call, rejects flag injection, and reads owner-out/<jobId>', async () => {
    const { sonoraTtsGenerate } = await import('../packages/dsh-muweave-core/src/capabilities/sonora')
    expect(sonoraTtsGenerate.descriptor.maxSlots).toBe(1)
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-tts-'))
    dirs.push(dir)
    const calls: string[][] = []
    const runner: CliRunner = async (_bin, args) => {
      const a = [...args]
      calls.push(a)
      if (a[0] === 'tts' && a[1] === 'generate' && a.includes('--dry-run')) {
        return { exitCode: 0, stdout: JSON.stringify({ data: { estimated_cost_usd: 0.01 } }), stderr: '' }
      }
      if (a[0] === 'tts' && a[1] === 'generate') {
        const outFile = a[a.indexOf('--output-file') + 1]!
        await writeFile(outFile, WAV)
        return { exitCode: 0, stdout: JSON.stringify({ data: { job_id: 'tts_1', status: 'succeeded' } }), stderr: '' }
      }
      if (a[0] === 'tts' && a[1] === 'job' && a[2] === 'get') {
        return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'succeeded', sha256: WAV_SHA, mime_type: 'audio/wav', estimated_cost_usd: 0.01 } }), stderr: '' }
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'data', 'tmp-requests') }

    // Parameter injection rejected
    expect((await sonoraTtsGenerate.estimate(ctx, { text: 'hi', provider: '--evil' }, 1)).ok).toBe(false)
    expect((await sonoraTtsGenerate.estimate(ctx, { text: 'hi', voiceModel: '-bad' }, 1)).ok).toBe(false)

    const est = await sonoraTtsGenerate.estimate(ctx, { text: '你好，欢迎来到漫剧工作台。', provider: 'minimax', voiceModel: 'voice/hero' }, 1)
    expect(est.ok).toBe(true)

    const sub = await sonoraTtsGenerate.submit(ctx, {
      jobId: 'j_tts_1',
      idempotencyKey: 'idem-tts-1',
      input: { text: '你好，欢迎来到漫剧工作台。', provider: 'minimax', voiceModel: 'voice/hero' },
      slots: 1,
      ceiling: { unit: 'usd', amount: 0.1 },
      acceptUnknownCost: false,
    })
    expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'tts_1' })
    expect(calls[0]).toContain('--voice')
    expect(calls[0]).not.toContain('--voice-model')
    expect(calls[1]).toContain('--voice')
    expect(calls[1]).toContain('--overwrite')
    expect(calls[1]).toContain('--confirm-external-call')
    expect(calls[1]).not.toContain('--confirm-live')
    expect(calls[1]![calls[1]!.indexOf('--output-file') + 1]).toContain(path.join('owner-out', 'j_tts_1', 'output.wav'))

    const polled = await sonoraTtsGenerate.poll(ctx, 'tts_1', 1, 'j_tts_1')
    expect(polled.state).toBe('done')
    expect(polled.slots[0]!.sha256).toBe(WAV_SHA)
    expect(polled.slots[0]!.bytes).toEqual(WAV)

    // Unknown pricing with Go zero-value estimated_cost_usd: 0 MUST stay unknown (never free!)
    const unkEst = await sonoraTtsGenerate.estimate(
      {
        ...ctx,
        runner: async () => ({
          exitCode: 0,
          stdout: JSON.stringify({ data: { estimated_cost_usd: 0, price_status: 'unknown', budget_status: 'pricing_unverified' } }),
          stderr: '',
        }),
      },
      { text: 'hello', provider: 'elevenlabs' },
      1,
    )
    expect(unkEst.ok).toBe(true)
    if (unkEst.ok) {
      expect(unkEst.value.costClass).toBe('unknown')
      expect(unkEst.value.estimate).toEqual({ unit: 'usd' })
    }

    // Timeout reconcile uses full 64-hex `tts_<sha256(key)>` (real sonora tts job get contract)
    const expectedDerived = `tts_${createHash('sha256').update('idem-tts-timeout').digest('hex')}`
    const reconcileCalls: string[][] = []
    const recPoll = await sonoraTtsGenerate.poll(
      {
        ...ctx,
        runner: async (_b, a) => {
          reconcileCalls.push([...a])
          return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'succeeded', sha256: WAV_SHA, mime_type: 'audio/wav' } }), stderr: '' }
        },
      },
      'idem:idem-tts-timeout',
      1,
      'j_tts_1',
    )
    expect(recPoll.state).toBe('done')
    expect(reconcileCalls).toEqual([['tts', 'job', 'get', '--json', '--', expectedDerived]])
  })

  it('sonora.music.generate unlocks estimate/submit/poll/cancel with owner-out/<jobId>/output.wav and CAS probe', async () => {
    const { sonoraMusicGenerate } = await import('../packages/dsh-muweave-core/src/capabilities/sonora')
    const h = await setup({
      settings: { paidEnabled: true },
      customRunner: async (bin, args) => {
        if (bin !== 'sonora') return { exitCode: 1, stdout: '', stderr: '__FALLTHROUGH__' }
        if (args[0] === 'music' && args[1] === 'generate' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ data: { estimated_cost_usd: 0.12 } }), stderr: '' }
        }
        if (args[0] === 'music' && args[1] === 'generate') {
          const outFile = args[args.indexOf('--output-file') + 1]!
          await writeFile(outFile, WAV)
          return { exitCode: 0, stdout: JSON.stringify({ data: { music_job: { job_id: 'mus_1', state: 'handoff_ready', prompt_capture: { digest: `sha256:${'f'.repeat(64)}` } } } }), stderr: '' }
        }
        if (args[0] === 'music' && args[1] === 'job' && args[2] === 'status') {
          return {
            exitCode: 0,
            stdout: JSON.stringify({
              data: {
                music_job: {
                  job_id: 'mus_1',
                  state: 'handoff_ready',
                  actual_cost_usd: 0.11,
                  // Unrelated prompt_capture.digest MUST NOT be mistaken for audio artifact sha256
                  prompt_capture: { digest: `sha256:${'e'.repeat(64)}` },
                },
                artifact: { digest: WAV_SHA, mime_type: 'audio/wav' },
              },
            }),
            stderr: '',
          }
        }
        if (args[0] === 'music' && args[1] === 'job' && args[2] === 'cancel') {
          return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'cancelled' } }), stderr: '' }
        }
        return { exitCode: 1, stdout: '', stderr: 'unexpected' }
      },
    })
    const est = await rpc(h, 'capability.estimate', {
      capabilityId: 'sonora.music.generate',
      input: { prompt: 'suspenseful strings', provider: 'suno-kie', durationSec: 30 },
    })
    expect(est.ok).toBe(true)
    const req = await rpc(h, 'job.request', { estimateId: (est as any).data.estimate.estimateId, idempotencyKey: 'mus-k1', requestedBy: 'ui' })
    const jobId = (req as any).data.job.jobId
    const ap = await rpc(h, 'job.approve', { jobId, ceiling: { unit: 'usd', amount: 0.2 } })
    expect(ap.ok).toBe(true)

    const genCall = h.calls.find((c) => c.bin === 'sonora' && c.args[0] === 'music' && !c.args.includes('--dry-run'))!
    expect(genCall.args).toContain('--max-cost-usd')
    expect(genCall.args).toContain('--idempotency-key')
    expect(genCall.args).toContain('--confirm-external-call')
    expect(genCall.args).toContain('--output-format')
    expect(genCall.args[genCall.args.indexOf('--output-format') + 1]).toBe('wav')
    expect(genCall.args).toContain('--wait')
    expect(genCall.args).toContain('--overwrite')
    expect(genCall.args[genCall.args.indexOf('--output-file') + 1]).toContain(path.join('owner-out', jobId, 'output.wav'))

    await engineOf(h).tick()
    const got = (await rpc(h, 'job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]).toMatchObject({ status: 'done', sha256: WAV_SHA, mime: 'audio/wav' })
    expect(got.data.job.actualCost).toEqual({ unit: 'usd', amount: 0.11 })

    // Timeout reconcile uses `music job list --json` -> `music job status --json -- <job_id>`
    const musicRecCalls: string[][] = []
    const musicRec = await sonoraMusicGenerate.poll(
      {
        runner: async (_b, a) => {
          musicRecCalls.push([...a])
          if (a[2] === 'list') {
            return { exitCode: 0, stdout: JSON.stringify({ data: { music_jobs: [{ job_id: 'mus_1', idempotency_key: 'mus-k1' }] } }), stderr: '' }
          }
          return { exitCode: 0, stdout: JSON.stringify({ data: { music_job: { job_id: 'mus_1', state: 'handoff_ready' }, artifact: { digest: WAV_SHA } } }), stderr: '' }
        },
        cwd: h.dir,
        tmpDir: path.join(h.data, 'tmp-requests'),
      },
      'idem:mus-k1',
      1,
      jobId,
    )
    expect(musicRec.state).toBe('done')
    expect(musicRecCalls).toEqual([
      ['music', 'job', 'list', '--json'],
      ['music', 'job', 'status', '--json', '--', 'mus_1'],
    ])

    // Verify cancel contract directly
    const cancelled = await sonoraMusicGenerate.cancel!(
      {
        runner: async (_b, a) => ({ exitCode: a[2] === 'cancel' ? 0 : 1, stdout: '{}', stderr: '' }),
        cwd: h.dir,
        tmpDir: path.join(h.data, 'tmp-requests'),
      },
      'mus_1',
    )
    expect(cancelled).toBe(true)
  })
})

describe('scaena.shot.video and scaena.shot.draw unlocked adapters (T4-05/T4-06)', () => {
  it('scaena.shot.video runs estimate/submit/poll+download/cancel and admits verified MP4 into CAS', async () => {
    const { scaenaShotVideo } = await import('../packages/dsh-muweave-core/src/capabilities/scaena')
    let taskStatus = 'running'
    const h = await setup({
      settings: { paidEnabled: true },
      customRunner: async (bin, args, runOpts) => {
        if (bin !== 'scaena') return { exitCode: 1, stdout: '', stderr: '__FALLTHROUGH__' }
        if (args[0] === 'video' && args[1] === 'generate' && args.includes('--dry-run')) {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'ok', data: { cost_known: true, estimated_usd: 0.45 } }), stderr: '' }
        }
        if (args[0] === 'video' && args[1] === 'generate') {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'ok', facts: { task_id: 'vid_task_1' }, data: { status: 'queued' } }), stderr: '' }
        }
        if (args[0] === 'video' && args[1] === 'task' && args[2] === 'show') {
          return {
            exitCode: 0,
            stdout: JSON.stringify({
              status: 'ok',
              facts: { task_id: 'vid_task_1', task_status: taskStatus },
              data: { task_id: 'vid_task_1', actual_usd: 0.42, route_snapshot: { digest: `sha256:${'a'.repeat(64)}` } },
            }),
            stderr: '',
          }
        }
        if (args[0] === 'video' && args[1] === 'task' && args[2] === 'download') {
          const outFile = args[args.indexOf('--output') + 1]!
          const resolved = path.resolve(runOpts.cwd, outFile)
          await mkdir(path.dirname(resolved), { recursive: true })
          await writeFile(resolved, MP4)
          return {
            exitCode: 0,
            stdout: JSON.stringify({ status: 'ok', data: { output_sha256: MP4_SHA, mime_type: 'video/mp4', route_snapshot: { digest: `sha256:${'b'.repeat(64)}` } } }),
            stderr: '',
          }
        }
        if (args[0] === 'video' && args[1] === 'task' && args[2] === 'cancel') {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'ok', data: { status: 'cancelled' } }), stderr: '' }
        }
        return { exitCode: 1, stdout: '', stderr: 'unexpected' }
      },
    })

    // Flag injection rejected
    const badModel = await rpc(h, 'capability.estimate', { capabilityId: 'scaena.shot.video', input: { prompt: 'x', model: '--inject' } })
    expect(badModel.ok).toBe(false)

    // Legacy alias `text_to_video` normalizes to real Scaena value `text`, and `--no-remote` is always passed
    const est = await rpc(h, 'capability.estimate', {
      capabilityId: 'scaena.shot.video',
      input: { prompt: 'camera tracks across neon alley', model: 'grok-imagine-video', duration: '5', ratio: '9:16', taskMode: 'text_to_video' },
    })
    expect(est.ok).toBe(true)
    const dryCall = h.calls.find((c) => c.bin === 'scaena' && c.args.includes('--dry-run'))!
    expect(dryCall.args[dryCall.args.indexOf('--task-mode') + 1]).toBe('text')
    expect(dryCall.args).toContain('--no-remote')

    const req = await rpc(h, 'job.request', { estimateId: (est as any).data.estimate.estimateId, idempotencyKey: 'vid-k1', requestedBy: 'ui' })
    const jobId = (req as any).data.job.jobId
    const ap = await rpc(h, 'job.approve', { jobId, ceiling: { unit: 'usd', amount: 0.5 } })
    expect(ap.ok).toBe(true)

    // First tick: envelope status="ok" with facts.task_status="running" MUST stay running (not download/done!)
    await engineOf(h).tick()
    const mid = (await rpc(h, 'job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(mid.data.job.status).toBe('running')

    // Second tick: task_status="succeeded" stages download inside workspace, copies into owner-out, cleans up staging
    taskStatus = 'succeeded'
    await engineOf(h).tick()
    const got = (await rpc(h, 'job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]).toMatchObject({ status: 'done', sha256: MP4_SHA, mime: 'video/mp4' })
    expect(got.data.job.actualCost).toEqual({ unit: 'usd', amount: 0.42 })

    const dlCall = h.calls.find((c) => c.bin === 'scaena' && c.args[2] === 'download')!
    expect(dlCall.args).toContain('--max-download-bytes')
    expect(dlCall.args).toContain('--overwrite')
    expect(dlCall.args).toContain('--no-remote')
    expect(dlCall.args[dlCall.args.indexOf('--output') + 1]).toBe(path.join('.muweave', 'tmp-downloads', jobId, 'output.mp4'))
    // Staging dir removed after copying into managed owner-out/<jobId>/output.mp4
    await expect(readdir(path.join(h.dir, '.muweave', 'tmp-downloads', jobId))).rejects.toThrow()
    expect(await readFile(path.join(h.data, 'owner-out', jobId, 'output.mp4'))).toEqual(MP4)

    // Verify cancel passes --model, --task, and --no-remote
    const cancelArgs: string[] = []
    const okCancel = await scaenaShotVideo.cancel!(
      {
        runner: async (_b, a) => { cancelArgs.push(...a); return { exitCode: 0, stdout: '{}', stderr: '' } },
        cwd: h.dir,
        tmpDir: path.join(h.data, 'tmp-requests'),
      },
      'grok-imagine-video::vid_task_1',
    )
    expect(okCancel).toBe(true)
    expect(cancelArgs).toEqual(['video', 'task', 'cancel', '--model', 'grok-imagine-video', '--task', 'vid_task_1', '--no-remote', '--json'])
  })

  it('scaena.shot.draw operates as free local state machine (unit:none), passes --no-remote and optional shot ref', async () => {
    const h = await setup({
      // paidEnabled stays FALSE!
      customRunner: async (bin, args) => {
        if (bin !== 'scaena') return { exitCode: 1, stdout: '', stderr: '__FALLTHROUGH__' }
        if (args[0] === 'draw' && args[1] === 'plan') {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'ok', facts: { cost_class: 'free', cost_unit: 'none' }, data: { ref: 'plan_1' } }), stderr: '' }
        }
        if (args[0] === 'draw' && args[1] === 'run') {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'ok', facts: { cost_class: 'free', cost_unit: 'none' }, data: { ref: 'run_1' } }), stderr: '' }
        }
        if (args[0] === 'draw' && args[1] === 'status') {
          return { exitCode: 0, stdout: JSON.stringify({ status: 'ok', facts: { cost_class: 'free', cost_unit: 'none', shot_ref: 'shot:001' }, data: { slots: [{ slot_ref: 'slot:cover-001', status: 'ready' }] } }), stderr: '' }
        }
        return { exitCode: 1, stdout: '', stderr: 'unexpected' }
      },
    })
    const est = await rpc(h, 'capability.estimate', { capabilityId: 'scaena.shot.draw', input: { slot: 'slot:cover-001', shot: 'shot:001' }, slots: 2 })
    expect(est.ok).toBe(true)
    expect((est as any).data.estimate.costClass).toBe('free')
    expect((est as any).data.estimate.estimate).toEqual({ unit: 'none' })

    const req = await rpc(h, 'job.request', { estimateId: (est as any).data.estimate.estimateId, idempotencyKey: 'draw-k1', requestedBy: 'ui' })
    const jobId = (req as any).data.job.jobId
    const ap = await rpc(h, 'job.approve', { jobId, ceiling: { unit: 'none' } })
    expect(ap.ok).toBe(true)

    await engineOf(h).tick()
    const got = (await rpc(h, 'job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]!.status).toBe('done')
    expect(got.data.job.slots[0]!.mime).toBe('application/json')

    const drawCalls = h.calls.filter((c) => c.bin === 'scaena' && c.args[0] === 'draw')
    expect(drawCalls.every((c) => c.args.includes('--no-remote'))).toBe(true)
    const statusCall = drawCalls.find((c) => c.args[1] === 'status')!
    expect(statusCall.args[statusCall.args.indexOf('--shot') + 1]).toBe('shot:001')
  })
})

describe('anatomia & auctra unified owner-out/<jobId>, SHA-256, injection & timeout reconcile (B-05, H-05, S-07, A-06, C-04)', () => {
  it('anatomia writes and reads owner-out/<jobId>/output.json, guards -- <source>, rejects SHA mismatch/missing bytes, and reconciles timeout', async () => {
    const { anatomiaReferenceAnalyze } = await import('../packages/dsh-muweave-core/src/capabilities/anatomia')
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-ana-'))
    dirs.push(dir)
    const metaPayload = JSON.stringify({ framework: 'storyboard-spec', shots: [{ id: 's1' }] }, null, 2)
    const metaSha = `sha256:${createHash('sha256').update(metaPayload).digest('hex')}`
    const calls: string[][] = []
    let timeoutSubmit = false
    const runner: CliRunner = async (_bin, args) => {
      const a = [...args]
      calls.push(a)
      if (a[0] === 'decompile' && a.includes('--dry-run')) {
        return { exitCode: 0, stdout: JSON.stringify({ status: 'dry_run', estimated_cost_usd: 0.02 }), stderr: '' }
      }
      if (a[0] === 'decompile') {
        const outFile = a[a.indexOf('--output-file') + 1]!
        await writeFile(outFile, metaPayload)
        if (timeoutSubmit) return { exitCode: 124, stdout: '', stderr: 'ETIMEDOUT', timedOut: true }
        return { exitCode: 0, stdout: JSON.stringify({ job_id: 'owner_ana_99', status: 'succeeded' }), stderr: '' }
      }
      if (a[0] === 'jobs' && a[1] === 'get' && a.includes('--idempotency-key')) {
        return { exitCode: 0, stdout: JSON.stringify({ job: { job_id: 'owner_ana_99', status: 'succeeded', output_sha256: metaSha, estimated_cost_usd: 0.02 } }), stderr: '' }
      }
      if (a[0] === 'jobs' && a[1] === 'get') {
        return { exitCode: 0, stdout: JSON.stringify({ job: { job_id: 'owner_ana_99', status: 'succeeded', output_sha256: metaSha, estimated_cost_usd: 0.02 } }), stderr: '' }
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'data', 'tmp-requests') }

    // Leading '-' source is placed AFTER '--' so Cobra never treats it as a flag
    const est = await anatomiaReferenceAnalyze.estimate(ctx, { source: '--engine=model', framework: 'storyboard-spec', engine: 'model' }, 1)
    expect(est.ok).toBe(true)
    expect(calls[0]!.slice(-2)).toEqual(['--', '--engine=model'])

    // Invalid framework/engine rejected
    expect((await anatomiaReferenceAnalyze.estimate(ctx, { source: 'clip.mp4', framework: '--evil' }, 1)).ok).toBe(false)
    expect((await anatomiaReferenceAnalyze.estimate(ctx, { source: 'clip.mp4', engine: '--evil' }, 1)).ok).toBe(false)

    // Submit writes owner-out/j1/output.json and returns DIFFERENT ownerJobRef ('owner_ana_99')
    const sub = await anatomiaReferenceAnalyze.submit(ctx, {
      jobId: 'j1',
      idempotencyKey: 'idem-ana-1',
      input: { source: 'clip.mp4', framework: 'storyboard-spec', engine: 'model' },
      slots: 1,
      ceiling: { unit: 'usd', amount: 0.1 },
      acceptUnknownCost: false,
    })
    expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'owner_ana_99' })
    expect(calls[1]![calls[1]!.indexOf('--output-file') + 1]).toContain(path.join('owner-out', 'j1', 'output.json'))

    // Poll with jobId='j1' reads owner-out/j1/output.json even though ownerJobRef is 'owner_ana_99'!
    const polled = await anatomiaReferenceAnalyze.poll(ctx, 'owner_ana_99', 1, 'j1')
    expect(polled.state).toBe('done')
    expect(polled.slots[0]!.sha256).toBe(metaSha)
    expect(Buffer.from(polled.slots[0]!.bytes!).toString('utf8')).toBe(metaPayload)

    // Missing output file and no inline metadata MUST fail (never silently done!)
    const missingPoll = await anatomiaReferenceAnalyze.poll(ctx, 'owner_ana_99', 1, 'nonexistent_job')
    expect(missingPoll.state).toBe('failed')
    expect(missingPoll.slots[0]!.status).toBe('failed')
    expect(missingPoll.slots[0]!.ownerErrorCode).toBe('OUTPUT_MISSING')

    // Inline SHA-256 mismatch MUST fail (C-04)
    const badShaRunner: CliRunner = async () => ({
      exitCode: 0,
      stdout: JSON.stringify({
        job: { job_id: 'owner_ana_99', status: 'succeeded', output_sha256: `sha256:${'0'.repeat(64)}` },
        metadata: { framework: 'storyboard-spec', shots: [] },
      }),
      stderr: '',
    })
    const badShaPoll = await anatomiaReferenceAnalyze.poll({ ...ctx, runner: badShaRunner }, 'owner_ana_99', 1, 'no_file_job')
    expect(badShaPoll.state).toBe('failed')
    expect(badShaPoll.slots[0]!.ownerErrorCode).toBe('SHA256_MISMATCH')

    // Timeout on submit yields deterministic ownerJobRef (`idem:<key>`) that reconciles cleanly
    timeoutSubmit = true
    const amb = await anatomiaReferenceAnalyze.submit(ctx, {
      jobId: 'j2',
      idempotencyKey: 'idem-ana-timeout',
      input: { source: 'clip.mp4', framework: 'storyboard-spec', engine: 'model' },
      slots: 1,
      ceiling: { unit: 'usd', amount: 0.1 },
      acceptUnknownCost: false,
    })
    expect(amb).toMatchObject({ outcome: 'ambiguous', ownerJobRef: 'idem:idem-ana-timeout' })
    const rec = await anatomiaReferenceAnalyze.poll(ctx, amb.ownerJobRef!, 1, 'j2')
    expect(rec.state).toBe('done')
    expect(rec.slots[0]!.sha256).toBe(metaSha)

    // Real anatomia hashes compact JSON in SQLite while writing MarshalIndent JSON to --output-file (T5-03)
    const compactSha = `sha256:${createHash('sha256').update(JSON.stringify(JSON.parse(metaPayload))).digest('hex')}`
    expect(compactSha).not.toBe(metaSha)
    const compactRunner: CliRunner = async () => ({
      exitCode: 0,
      stdout: JSON.stringify({ data: { job: { job_id: 'owner_ana_99', status: 'succeeded', output_sha256: compactSha } } }),
      stderr: '',
    })
    const compactPoll = await anatomiaReferenceAnalyze.poll({ ...ctx, runner: compactRunner }, 'owner_ana_99', 1, 'j1')
    expect(compactPoll.state).toBe('done')
    expect(compactPoll.slots[0]!.sha256).toBe(compactSha)

    // Tampered pretty JSON still fails compact SHA check
    const badCompactRunner: CliRunner = async () => ({
      exitCode: 0,
      stdout: JSON.stringify({ data: { job: { job_id: 'owner_ana_99', status: 'succeeded', output_sha256: `sha256:${'1'.repeat(64)}` } } }),
      stderr: '',
    })
    const badCompactPoll = await anatomiaReferenceAnalyze.poll({ ...ctx, runner: badCompactRunner }, 'owner_ana_99', 1, 'j1')
    expect(badCompactPoll.state).toBe('failed')
    expect(badCompactPoll.slots[0]!.ownerErrorCode).toBe('SHA256_MISMATCH')
  })

  it('auctra writes and reads owner-out/<jobId>/output.md, verifies SHA-256 on inline content, and reconciles timeout', async () => {
    const { auctraTextGenerate } = await import('../packages/dsh-muweave-core/src/capabilities/auctra')
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-auc-'))
    dirs.push(dir)
    const mdText = '# Scene 1\nRain hits the neon rooftop.\n'
    const mdSha = `sha256:${createHash('sha256').update(mdText).digest('hex')}`
    const calls: string[][] = []
    const runner: CliRunner = async (_bin, args) => {
      const a = [...args]
      calls.push(a)
      if (a[0] === 'sidecar' && a[1] === 'generate' && a.includes('--dry-run')) {
        return { exitCode: 0, stdout: JSON.stringify({ data: { status: 'dry_run', estimated_cost_usd: 0.015 } }), stderr: '' }
      }
      if (a[0] === 'sidecar' && a[1] === 'generate') {
        const outFile = a[a.indexOf('--output-file') + 1]!
        await writeFile(outFile, mdText)
        return { exitCode: 0, stdout: JSON.stringify({ data: { job_id: 'auc_sc_owner_1', status: 'succeeded' } }), stderr: '' }
      }
      if (a[0] === 'sidecar' && a[1] === 'job' && a[2] === 'get') {
        return { exitCode: 0, stdout: JSON.stringify({ data: { job_id: 'auc_sc_owner_1', status: 'succeeded', estimated_cost_usd: 0.015, output_sha256: mdSha } }), stderr: '' }
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'data', 'tmp-requests') }

    expect((await auctraTextGenerate.estimate(ctx, { prompt: 'hi', driver: '--evil' }, 1)).ok).toBe(false)
    const est = await auctraTextGenerate.estimate(ctx, { prompt: 'Write episode 1 hook', driver: 'agy' }, 1)
    expect(est.ok).toBe(true)

    const sub = await auctraTextGenerate.submit(ctx, {
      jobId: 'j_auc_1',
      idempotencyKey: 'idem-auc-1',
      input: { prompt: 'Write episode 1 hook', driver: 'agy' },
      slots: 1,
      ceiling: { unit: 'usd', amount: 0.2 },
      acceptUnknownCost: false,
    })
    expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'auc_sc_owner_1' })
    // Verified against real cli/auctra cobra_sidecar.go: --confirm-external-call is not defined on sidecar generate
    expect(calls[1]).not.toContain('--confirm-external-call')
    expect(calls[1]![calls[1]!.indexOf('--output-file') + 1]).toContain(path.join('owner-out', 'j_auc_1', 'output.md'))

    const polled = await auctraTextGenerate.poll(ctx, 'auc_sc_owner_1', 1, 'j_auc_1')
    expect(polled.state).toBe('done')
    expect(polled.slots[0]!.sha256).toBe(mdSha)
    expect(Buffer.from(polled.slots[0]!.bytes!).toString('utf8')).toBe(mdText)

    // Missing file & no inline content -> MUST fail
    const missing = await auctraTextGenerate.poll(ctx, 'auc_sc_owner_1', 1, 'missing_job')
    expect(missing.state).toBe('failed')
    expect(missing.slots[0]!.ownerErrorCode).toBe('OUTPUT_MISSING')

    // Inline content SHA-256 mismatch -> MUST fail
    const badInline: CliRunner = async () => ({
      exitCode: 0,
      stdout: JSON.stringify({ data: { status: 'succeeded', content: '# Tampered', output_sha256: mdSha } }),
      stderr: '',
    })
    const tampered = await auctraTextGenerate.poll({ ...ctx, runner: badInline }, 'auc_sc_owner_1', 1, 'missing_job')
    expect(tampered.state).toBe('failed')
    expect(tampered.slots[0]!.ownerErrorCode).toBe('SHA256_MISMATCH')

    // Timeout on submit reconciles via deterministic `auc_sc_<sha256[:16]>` first (matching agentkit_sidecar.go)
    const derivedAuctraId = `auc_sc_${createHash('sha256').update('idem-auc-timeout').digest('hex').slice(0, 16)}`
    const recCalls: string[][] = []
    const timeoutRunner: CliRunner = async (_bin, args) => {
      recCalls.push([...args])
      if (args[1] === 'generate') {
        const outFile = args[args.indexOf('--output-file') + 1]!
        await writeFile(outFile, mdText)
        return { exitCode: 124, stdout: '', stderr: 'ETIMEDOUT', timedOut: true }
      }
      if (args[1] === 'job' && args[2] === 'get' && args[args.length - 1] === derivedAuctraId) {
        return { exitCode: 0, stdout: JSON.stringify({ data: { job_id: derivedAuctraId, status: 'succeeded', output_sha256: mdSha } }), stderr: '' }
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' }
    }
    const amb = await auctraTextGenerate.submit({ ...ctx, runner: timeoutRunner }, {
      jobId: 'j_auc_timeout',
      idempotencyKey: 'idem-auc-timeout',
      input: { prompt: 'Scene 2', driver: 'agy' },
      slots: 1,
      ceiling: { unit: 'usd', amount: 0.2 },
      acceptUnknownCost: false,
    })
    expect(amb).toMatchObject({ outcome: 'ambiguous', ownerJobRef: 'idem:idem-auc-timeout' })
    const rec = await auctraTextGenerate.poll({ ...ctx, runner: timeoutRunner }, amb.ownerJobRef!, 1, 'j_auc_timeout')
    expect(rec.state).toBe('done')
    expect(rec.slots[0]!.sha256).toBe(mdSha)
    expect(recCalls[1]).toEqual(['sidecar', 'job', 'get', '--json', '--', derivedAuctraId])
  })
})

describe('pinax & manju-hotlist real CLI contracts and stdin/stdout parsing (C-01, S-07)', () => {
  it('pinax.inbox.capture invokes pinax inbox capture --stdin --vault <v> --json -- <title> and parses stdout', async () => {
    const { pinaxInboxCapture } = await import('../packages/dsh-muweave-core/src/capabilities/inspiration')
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-pinax-'))
    dirs.push(dir)
    let capturedArgs: string[] = []
    let capturedStdin: string | undefined
    const runner: CliRunner = async (_bin, args, opts) => {
      capturedArgs = [...args]
      capturedStdin = opts.stdin
      return {
        exitCode: 0,
        stdout: JSON.stringify({ status: 'success', data: { note_ref: 'inbox/rain-hook.md', slug: 'rain-hook' } }),
        stderr: '',
      }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'data', 'tmp-requests') }

    expect((await pinaxInboxCapture.estimate(ctx, { text: 'idea', vault: '--evil' }, 1)).ok).toBe(false)

    const est = await pinaxInboxCapture.estimate(ctx, { text: '雨夜天台对峙钩子', title: '-leading-dash-title' }, 1)
    expect(est.ok).toBe(true)
    if (est.ok) expect(est.value.estimate).toEqual({ unit: 'none' })

    const sub = await pinaxInboxCapture.submit(ctx, {
      jobId: 'j_pin_1',
      idempotencyKey: 'idem-pin-1',
      input: { text: '雨夜天台对峙钩子', title: '-leading-dash-title' },
      slots: 1,
      ceiling: { unit: 'none' },
      acceptUnknownCost: false,
    })
    expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'pinax:j_pin_1' })
    expect(capturedArgs.slice(0, 6)).toEqual(['inbox', 'capture', '--stdin', '--vault', dir, '--json'])
    expect(capturedArgs.slice(6)).toEqual(['--', '-leading-dash-title'])
    expect(capturedStdin).toBe('雨夜天台对峙钩子')

    const polled = await pinaxInboxCapture.poll(ctx, 'pinax:j_pin_1', 1, 'j_pin_1')
    expect(polled.state).toBe('done')
    const payload = JSON.parse(Buffer.from(polled.slots[0]!.bytes!).toString('utf8'))
    expect(payload.ref).toBe('inbox/rain-hook.md')
    expect(payload.result.slug).toBe('rain-hook')
  })

  it('manju-hotlist.research.query prefers PostgreSQL research query CLI, rejects flag injection, and falls back to legacy works', async () => {
    const { manjuHotlistQuery } = await import('../packages/dsh-muweave-core/src/capabilities/inspiration')
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-manju-'))
    dirs.push(dir)
    const calls: string[][] = []
    const runner: CliRunner = async (_bin, args) => {
      calls.push([...args])
      if (args[0] === 'research') {
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            contract: 'manju.research.v1',
            status: 'success',
            command: 'query',
            data: { contract: 'manju.research.v1', status: 'success', view: 'works', rows: [{ id: 'w1', name: '重返九零', score: 0.91 }] },
          }),
          stderr: '',
        }
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({ data: { total: 1, works: [{ title: '重返九零', rank: 3 }] } }),
        stderr: '',
      }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'data', 'tmp-requests') }

    // Rejects leading '-' flag injection in query
    expect((await manjuHotlistQuery.estimate(ctx, { query: '--home=/etc' }, 1)).ok).toBe(false)

    const est = await manjuHotlistQuery.estimate(ctx, { query: '重返九零' }, 1)
    expect(est.ok).toBe(true)
    if (est.ok) expect(est.value.estimate).toEqual({ unit: 'none' })

    const prevEndpoint = process.env.MANJU_RESEARCH_ENDPOINT
    delete process.env.MANJU_RESEARCH_ENDPOINT
    try {
      const sub = await manjuHotlistQuery.submit(ctx, {
        jobId: 'j_man_1',
        idempotencyKey: 'idem-man-1',
        input: { query: '重返九零' },
        slots: 1,
        ceiling: { unit: 'none' },
        acceptUnknownCost: false,
      })
      expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'manju:j_man_1' })
      expect(calls).toEqual([['research', 'query', '--view', 'works', '--query', '重返九零', '--json']])

      const polled = await manjuHotlistQuery.poll(ctx, 'manju:j_man_1', 1, 'j_man_1')
      expect(polled.state).toBe('done')
      const payload = JSON.parse(Buffer.from(polled.slots[0]!.bytes!).toString('utf8'))
      expect(payload.command).toBe('research.query')
      expect(payload.transport).toBe('cli')
      expect(payload.result.rows[0].name).toBe('重返九零')

      // When research CLI is unavailable, gracefully falls back to legacy file-mode works.
      const fallbackCalls: string[][] = []
      const fallbackRunner: CliRunner = async (_bin, args) => {
        fallbackCalls.push([...args])
        if (args[0] === 'research') {
          return { exitCode: 1, stdout: '{"status":"failed","error":{"code":"request_failed"}}', stderr: 'profile missing' }
        }
        return {
          exitCode: 0,
          stdout: JSON.stringify({ data: { total: 1, works: [{ title: '重返九零', rank: 3 }] } }),
          stderr: '',
        }
      }
      const subFallback = await manjuHotlistQuery.submit({ ...ctx, runner: fallbackRunner }, {
        jobId: 'j_man_2',
        idempotencyKey: 'idem-man-2',
        input: { query: '重返九零' },
        slots: 1,
        ceiling: { unit: 'none' },
        acceptUnknownCost: false,
      })
      expect(subFallback).toEqual({ outcome: 'submitted', ownerJobRef: 'manju:j_man_2' })
      expect(fallbackCalls).toEqual([
        ['research', 'query', '--view', 'works', '--query', '重返九零', '--json'],
        ['works', '--query', '重返九零', '--json'],
      ])
      const polledFallback = await manjuHotlistQuery.poll(ctx, 'manju:j_man_2', 1, 'j_man_2')
      expect(polledFallback.state).toBe('done')
      const fallbackPayload = JSON.parse(Buffer.from(polledFallback.slots[0]!.bytes!).toString('utf8'))
      expect(fallbackPayload.command).toBe('works')
      expect(fallbackPayload.transport).toBe('legacy-cli')
      expect(fallbackPayload.result.works[0].title).toBe('重返九零')
    } finally {
      if (prevEndpoint !== undefined) process.env.MANJU_RESEARCH_ENDPOINT = prevEndpoint
    }
  })

  it('manju-hotlist.research.query prefers MANJU_RESEARCH_ENDPOINT HTTP contract before CLI and never leaks bearer token', async () => {
    const http = await import('node:http')
    const { manjuHotlistQuery } = await import('../packages/dsh-muweave-core/src/capabilities/inspiration')
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-manju-http-'))
    dirs.push(dir)

    const receivedRequests: Array<{ url: string; auth: string | undefined }> = []
    let failHttp = false
    const server = http.createServer((req, res) => {
      receivedRequests.push({ url: req.url ?? '', auth: req.headers.authorization })
      if (failHttp) {
        res.statusCode = 503
        res.end(JSON.stringify({ status: 'failed', error: { code: 'unavailable' } }))
        return
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          contract: 'manju.research.v1',
          status: 'success',
          data: { contract: 'manju.research.v1', status: 'success', view: 'works', rows: [{ id: 'w_http', name: '仙侠榜单', score: 0.95 }] },
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address() as { port: number }
    const endpoint = `http://127.0.0.1:${addr.port}`

    const cliCalls: string[][] = []
    const runner: CliRunner = async (_bin, args) => {
      cliCalls.push([...args])
      if (args[0] === 'research') {
        return {
          exitCode: 0,
          stdout: JSON.stringify({ status: 'success', data: { view: 'works', rows: [{ id: 'w_cli', name: '仙侠榜单' }] } }),
          stderr: '',
        }
      }
      return { exitCode: 1, stdout: '', stderr: 'unexpected' }
    }
    const ctx = { runner, cwd: dir, tmpDir: path.join(dir, 'data', 'tmp-requests') }

    const prevEndpoint = process.env.MANJU_RESEARCH_ENDPOINT
    const prevToken = process.env.MANJU_RESEARCH_TOKEN
    const testSecret = 'manju-test-token-do-not-persist-123456'
    process.env.MANJU_RESEARCH_ENDPOINT = endpoint
    process.env.MANJU_RESEARCH_TOKEN = testSecret
    try {
      const sub = await manjuHotlistQuery.submit(ctx, {
        jobId: 'j_man_http_1',
        idempotencyKey: 'idem-man-http-1',
        input: { query: '仙侠榜单' },
        slots: 1,
        ceiling: { unit: 'none' },
        acceptUnknownCost: false,
      })
      expect(sub).toEqual({ outcome: 'submitted', ownerJobRef: 'manju:j_man_http_1' })
      expect(cliCalls).toEqual([])
      expect(receivedRequests).toHaveLength(1)
      expect(receivedRequests[0]!.url).toBe(`/api/v1/research/query?view=works&query=${encodeURIComponent('仙侠榜单')}`)
      expect(receivedRequests[0]!.auth).toBe(`Bearer ${testSecret}`)

      const polled = await manjuHotlistQuery.poll(ctx, 'manju:j_man_http_1', 1, 'j_man_http_1')
      expect(polled.state).toBe('done')
      const rawJson = Buffer.from(polled.slots[0]!.bytes!).toString('utf8')
      expect(rawJson).not.toContain(testSecret)
      const parsed = JSON.parse(rawJson)
      expect(parsed.command).toBe('research.query')
      expect(parsed.transport).toBe('http')
      expect(parsed.result.rows[0].id).toBe('w_http')

      // If HTTP endpoint fails, falls back gracefully to CLI research query.
      failHttp = true
      const subFallback = await manjuHotlistQuery.submit(ctx, {
        jobId: 'j_man_http_2',
        idempotencyKey: 'idem-man-http-2',
        input: { query: '仙侠榜单' },
        slots: 1,
        ceiling: { unit: 'none' },
        acceptUnknownCost: false,
      })
      expect(subFallback).toEqual({ outcome: 'submitted', ownerJobRef: 'manju:j_man_http_2' })
      expect(cliCalls).toEqual([['research', 'query', '--view', 'works', '--query', '仙侠榜单', '--json']])
    } finally {
      if (prevEndpoint === undefined) delete process.env.MANJU_RESEARCH_ENDPOINT
      else process.env.MANJU_RESEARCH_ENDPOINT = prevEndpoint
      if (prevToken === undefined) delete process.env.MANJU_RESEARCH_TOKEN
      else process.env.MANJU_RESEARCH_TOKEN = prevToken
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})

describe('CLI runner hardening & JSON/error parsing (S-08, A-06, C-04)', () => {
  it('parseOwnerJson handles leading banners with braces and trailing log lines; extracts owner error codes', () => {
    const raw = 'WARN {banner}\n{"status":"ok","data":{"job_id":"j1","note":"brace } inside"}}\n[info] cleanup done\n'
    expect(parseOwnerJson(raw)).toEqual({ status: 'ok', data: { job_id: 'j1', note: 'brace } inside' } })
    expect(
      extractOwnerErrorCode({
        exitCode: 1,
        stdout: '{"status":"error","error":{"code":"INTERACTIVE_INPUT_REQUIRED","message":"--target required"}}\n[debug] end',
        stderr: '',
      }),
    ).toBe('INTERACTIVE_INPUT_REQUIRED')
  })

  it('buildSafeCliEnv isolates owner credentials and preserves XDG/proxy vars; redactCliStderr scrubs secrets', () => {
    const env = buildSafeCliEnv('sonora', {
      PATH: '/usr/bin',
      HOME: '/home/tester',
      XDG_CONFIG_HOME: '/home/tester/.config',
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      SONORA_API_KEY: 'sonora-secret',
      EIKONA_API_KEY: 'eikona-secret',
      AWS_SECRET_ACCESS_KEY: 'aws-secret',
    })
    expect(env.XDG_CONFIG_HOME).toBe('/home/tester/.config')
    expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7890')
    expect(env.SONORA_API_KEY).toBe('sonora-secret')
    expect(env.EIKONA_API_KEY).toBeUndefined()
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined()

    const redacted = redactCliStderr('Error: Bearer eyJhbGciOiJIUzI1NiJ9 failed with sk-proj-1234567890abcdef at https://api.example.com?key=AIzaSecret123')
    expect(redacted).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(redacted).not.toContain('sk-proj-1234567890abcdef')
    expect(redacted).not.toContain('AIzaSecret123')
    expect(redacted).toContain('[REDACTED]')
  })

  it('defaultCliRunner supports stdin piping and kills timed-out process groups cleanly', async () => {
    const stdinRes = await defaultCliRunner(process.execPath, ['-e', 'let d="";process.stdin.on("data",c=>d+=c);process.stdin.on("end",()=>console.log(JSON.stringify({echo:d})))'], {
      cwd: tmpdir(),
      timeoutMs: 5_000,
      stdin: 'hello-pinax-stdin',
    })
    expect(stdinRes.exitCode).toBe(0)
    expect(JSON.parse(stdinRes.stdout)).toEqual({ echo: 'hello-pinax-stdin' })

    const toRes = await defaultCliRunner(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], {
      cwd: tmpdir(),
      timeoutMs: 150,
    })
    expect(toRes.exitCode).toBe(124)
    expect(toRes.timedOut).toBe(true)
  })
})
