import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { defaultCliRunner, type CliRunner } from '@yeisme/muweave-bundle'
import { CreatorHostService, type JobRecordV1 } from '@yeisme/dsh-muweave-core'
import { anatomiaReferenceAnalyze } from '../packages/dsh-muweave-core/src/capabilities/anatomia'

const REPO_ROOT = path.resolve(__dirname, '..')
const WORKPLACE_ROOT = path.resolve(REPO_ROOT, '..', '..')
const CACHE_BIN_DIR = path.join(REPO_ROOT, 'temp', 'real-cli-smoke-bins')

function resolveGoBinary(): string | undefined {
  const candidates = [
    process.env.GO_BIN,
    path.join(homedir(), '.local', 'bin', 'go'),
    '/usr/local/go/bin/go',
    '/usr/bin/go',
  ].filter((x): x is string => Boolean(x))
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  try {
    const found = execFileSync('which', ['go'], { encoding: 'utf8' }).trim()
    if (found && existsSync(found)) return found
  } catch {
    // Go toolchain not installed
  }
  return undefined
}

const GO_BIN = resolveGoBinary()

interface GoCliSpec {
  id: 'eikona' | 'sonora' | 'scaena' | 'anatomia' | 'pinax'
  repoDir: string
  pkgPath: string
  extraArgs?: string[]
  outName: string
}

const GO_CLIS: readonly GoCliSpec[] = [
  { id: 'eikona', repoDir: path.join(WORKPLACE_ROOT, 'cli', 'eikona'), pkgPath: './cmd/eikona', outName: 'eikona' },
  {
    id: 'sonora',
    repoDir: path.join(WORKPLACE_ROOT, 'cli', 'sonora'),
    pkgPath: './cmd/sonora',
    extraArgs: ['-tags', 'yeisme_fixture'],
    outName: 'sonora-fixture',
  },
  { id: 'scaena', repoDir: path.join(WORKPLACE_ROOT, 'agent', 'scaena'), pkgPath: './cmd/scaena', outName: 'scaena' },
  { id: 'anatomia', repoDir: path.join(WORKPLACE_ROOT, 'cli', 'anatomia'), pkgPath: './cmd/anatomia', outName: 'anatomia' },
  { id: 'pinax', repoDir: path.join(WORKPLACE_ROOT, 'cli', 'pinax'), pkgPath: './cmd/pinax', outName: 'pinax' },
]

const MANJU_DIST_BIN = path.join(WORKPLACE_ROOT, 'cli', 'manju-hotlist', 'dist', 'manju-hotlist')
const MANJU_SAMPLE_HOME = path.join(WORKPLACE_ROOT, 'cli', 'manju-hotlist', 'temp', 'live-acceptance-2026-10-31-hongguo')

const HAS_GO_REPOS = Boolean(GO_BIN) && GO_CLIS.every((spec) => existsSync(path.join(spec.repoDir, 'go.mod')))
const HAS_MANJU_BIN = existsSync(MANJU_DIST_BIN)

async function chmodWritableRecursive(target: string): Promise<void> {
  try {
    await chmod(target, 0o700)
    const entries = await readdir(target, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(target, entry.name)
      if (entry.isDirectory()) {
        await chmodWritableRecursive(full)
      } else {
        await chmod(full, 0o600).catch(() => undefined)
      }
    }
  } catch {
    // Ignore missing paths during teardown
  }
}

describe.runIf(HAS_GO_REPOS)('T5-03 real compiled owner CLI offline/dry-run smoke', () => {
  const binMap: Record<string, string> = {}
  let wsDir = ''
  let dataDir = ''
  let anaDataDir = ''
  let manjuHomeDir = ''
  let prevAnaEnv: string | undefined
  let prevManjuEnv: string | undefined
  let svc: CreatorHostService
  let fixtureWavPath = ''

  const rpc = (action: string, payload: Record<string, unknown> = {}) => svc.handleRpcAction(action, payload)
  const engineOf = () => (svc as unknown as { capabilities: { engine: { tick(): Promise<void> } } }).capabilities.engine

  beforeAll(async () => {
    await mkdir(CACHE_BIN_DIR, { recursive: true })
    const forceRebuild = process.env.MUWEAVE_REBUILD_REAL_CLIS === '1'
    for (const spec of GO_CLIS) {
      const outPath = path.join(CACHE_BIN_DIR, spec.outName)
      if (forceRebuild || !existsSync(outPath)) {
        execFileSync(GO_BIN!, ['build', ...(spec.extraArgs ?? []), '-o', outPath, spec.pkgPath], {
          cwd: spec.repoDir,
          stdio: 'pipe',
          timeout: 120_000,
        })
      }
      binMap[spec.id] = outPath
    }
    if (HAS_MANJU_BIN) {
      binMap['manju-hotlist'] = MANJU_DIST_BIN
    }

    wsDir = await mkdtemp(path.join(tmpdir(), 'muweave-real-cli-'))
    dataDir = path.join(wsDir, 'plugin-data')
    anaDataDir = path.join(wsDir, 'ana-data')
    manjuHomeDir = path.join(wsDir, 'manju-home')

    prevAnaEnv = process.env.ANATOMIA_DATA_DIR
    prevManjuEnv = process.env.MANJU_HOTLIST_HOME
    process.env.ANATOMIA_DATA_DIR = anaDataDir
    process.env.MANJU_HOTLIST_HOME = manjuHomeDir

    const runner: CliRunner = (bin, args, opts) => defaultCliRunner(binMap[bin] ?? bin, args, opts)
    svc = new CreatorHostService({ defaultWorkspaceDir: wsDir, pluginDataDir: dataDir, runner })
  }, 180_000)

  afterAll(async () => {
    svc?.dispose()
    if (prevAnaEnv === undefined) delete process.env.ANATOMIA_DATA_DIR
    else process.env.ANATOMIA_DATA_DIR = prevAnaEnv
    if (prevManjuEnv === undefined) delete process.env.MANJU_HOTLIST_HOME
    else process.env.MANJU_HOTLIST_HOME = prevManjuEnv
    if (wsDir) {
      await chmodWritableRecursive(wsDir)
      await rm(wsDir, { recursive: true, force: true })
    }
  })

  it('probes real binaries including --version -> version fallback for anatomia/pinax/manju-hotlist', async () => {
    const cat = await rpc('capability.catalog')
    expect(cat.ok).toBe(true)
    const caps = (cat as { data: { capabilities: Array<{ capabilityId: string; available: boolean }> } }).data.capabilities
    const byId = Object.fromEntries(caps.map((c) => [c.capabilityId, c]))

    expect(byId['eikona.image.generate']?.available).toBe(true)
    expect(byId['sonora.sfx.generate']?.available).toBe(true)
    expect(byId['sonora.voice.tts']?.available).toBe(true)
    expect(byId['sonora.music.generate']?.available).toBe(true)
    expect(byId['scaena.shot.video']?.available).toBe(true)
    expect(byId['scaena.shot.draw']?.available).toBe(true)
    expect(byId['anatomia.reference.analyze']?.available).toBe(true)
    expect(byId['pinax.inbox.capture']?.available).toBe(true)
    if (HAS_MANJU_BIN) {
      expect(byId['manju-hotlist.research.query']?.available).toBe(true)
    }
  })

  it('executes sonora.voice.tts offline fixture E2E into CAS and validates paid/unknown dry-run pricing', async () => {
    const est = await rpc('capability.estimate', {
      capabilityId: 'sonora.voice.tts',
      input: { text: '你好，幕织真实二进制离线验证。', provider: 'fixture' },
    })
    expect(est.ok).toBe(true)
    const estObj = (est as { data: { estimate: { estimateId: string; costClass: string; estimate: { unit: string } } } }).data.estimate
    expect(estObj.costClass).toBe('free')
    expect(estObj.estimate).toEqual({ unit: 'none' })

    const req = await rpc('job.request', { estimateId: estObj.estimateId, idempotencyKey: 'smoke-tts-1', requestedBy: 'ui' })
    expect(req.ok).toBe(true)
    const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId

    const ap = await rpc('job.approve', { jobId, ceiling: { unit: 'none' } })
    expect(ap.ok).toBe(true)
    await engineOf().tick()

    const got = (await rpc('job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]?.status).toBe('done')
    expect(got.data.job.slots[0]?.mime).toBe('audio/wav')
    expect(got.data.job.slots[0]?.sha256).toMatch(/^sha256:[a-f0-9]{64}$/)
    fixtureWavPath = path.join(dataDir, 'owner-out', jobId, 'output.wav')

    // Paid dry-run (zero network)
    const paidEst = await rpc('capability.estimate', {
      capabilityId: 'sonora.voice.tts',
      input: { text: 'Paid dry-run estimate check.', provider: 'openai-tts', voiceModel: 'alloy' },
    })
    expect(paidEst.ok).toBe(true)
    const paid = (paidEst as { data: { estimate: { costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
    expect(paid.costClass).toBe('paid')
    expect(paid.estimate.unit).toBe('usd')
    expect(paid.estimate.amount).toBeGreaterThan(0)

    // Unknown price dry-run (Go zero-value estimated_cost_usd=0 MUST remain unknown!)
    const unkEst = await rpc('capability.estimate', {
      capabilityId: 'sonora.voice.tts',
      input: { text: 'Unknown price estimate check.', provider: 'elevenlabs', voiceModel: 'rachel' },
    })
    expect(unkEst.ok).toBe(true)
    const unk = (unkEst as { data: { estimate: { costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
    expect(unk.costClass).toBe('unknown')
    expect(unk.estimate).toEqual({ unit: 'usd' })
  })

  it('executes sonora.music.generate offline fixture E2E into CAS without prompt_capture.digest collision', async () => {
    const est = await rpc('capability.estimate', {
      capabilityId: 'sonora.music.generate',
      input: { prompt: 'Gentle piano opening for anime drama', provider: 'fixture', durationSec: 12 },
    })
    expect(est.ok).toBe(true)
    const estObj = (est as { data: { estimate: { estimateId: string; costClass: string } } }).data.estimate
    expect(estObj.costClass).toBe('free')

    const req = await rpc('job.request', { estimateId: estObj.estimateId, idempotencyKey: 'smoke-music-1', requestedBy: 'ui' })
    const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId
    const ap = await rpc('job.approve', { jobId, ceiling: { unit: 'none' } })
    expect(ap.ok).toBe(true)
    await engineOf().tick()

    const got = (await rpc('job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]?.status).toBe('done')
    expect(got.data.job.slots[0]?.mime).toBe('audio/wav')
    expect(got.data.job.slots[0]?.sha256).toMatch(/^sha256:[a-f0-9]{64}$/)
  })

  it('validates scaena.shot.video offline dry-run pricing and executes scaena.shot.draw local state machine E2E', async () => {
    const grokEst = await rpc('capability.estimate', {
      capabilityId: 'scaena.shot.video',
      input: { prompt: 'neon rain rooftop shot', model: 'grok-imagine-video', duration: '5', ratio: '9:16', taskMode: 'text' },
    })
    expect(grokEst.ok).toBe(true)
    const grok = (grokEst as { data: { estimate: { costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
    expect(grok.costClass).toBe('paid')
    expect(grok.estimate.amount).toBeGreaterThan(0)

    const wanEst = await rpc('capability.estimate', {
      capabilityId: 'scaena.shot.video',
      input: { prompt: 'neon rain rooftop shot', model: 'wan3.0-video', duration: '5', ratio: '9:16', taskMode: 'text' },
    })
    expect(wanEst.ok).toBe(true)
    const wan = (wanEst as { data: { estimate: { costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
    expect(wan.costClass).toBe('unknown')
    expect(wan.estimate).toEqual({ unit: 'usd' })

    const drawEst = await rpc('capability.estimate', {
      capabilityId: 'scaena.shot.draw',
      input: { slot: 'slot:cover-001', shot: 'shot:001' },
    })
    expect(drawEst.ok).toBe(true)
    const drawEstObj = (drawEst as { data: { estimate: { estimateId: string; costClass: string; estimate: { unit: string } } } }).data.estimate
    expect(drawEstObj.costClass).toBe('free')
    expect(drawEstObj.estimate).toEqual({ unit: 'none' })

    const req = await rpc('job.request', { estimateId: drawEstObj.estimateId, idempotencyKey: 'smoke-draw-1', requestedBy: 'ui' })
    const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId
    const ap = await rpc('job.approve', { jobId, ceiling: { unit: 'none' } })
    expect(ap.ok).toBe(true)
    await engineOf().tick()

    const got = (await rpc('job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]?.status).toBe('done')
    expect(got.data.job.slots[0]?.mime).toBe('application/json')
  })

  it('executes anatomia.reference.analyze deterministic E2E and verifies real jobs get --idempotency-key', async () => {
    expect(fixtureWavPath).toBeTruthy()
    const idemKey = 'smoke-ana-idem-1'
    const est = await rpc('capability.estimate', {
      capabilityId: 'anatomia.reference.analyze',
      input: { source: fixtureWavPath, framework: 'storyboard-spec', engine: 'deterministic' },
    })
    expect(est.ok).toBe(true)
    const estObj = (est as { data: { estimate: { estimateId: string; costClass: string } } }).data.estimate
    expect(estObj.costClass).toBe('free')

    const req = await rpc('job.request', { estimateId: estObj.estimateId, idempotencyKey: idemKey, requestedBy: 'ui' })
    const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId
    const ap = await rpc('job.approve', { jobId, ceiling: { unit: 'none' } })
    expect(ap.ok).toBe(true)
    await engineOf().tick()

    const got = (await rpc('job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]?.status).toBe('done')
    expect(got.data.job.slots[0]?.mime).toBe('application/json')
    expect(got.data.job.slots[0]?.sha256).toMatch(/^sha256:[a-f0-9]{64}$/)

    // Verify real `anatomia jobs get --idempotency-key <key> --json` reconcile path
    const rec = await anatomiaReferenceAnalyze.poll(
      {
        runner: (bin, args, opts) => defaultCliRunner(binMap[bin] ?? bin, args, opts),
        cwd: wsDir,
        tmpDir: path.join(dataDir, 'tmp-requests'),
      },
      `idem:${idemKey}`,
      1,
      jobId,
    )
    expect(rec.state).toBe('done')
    expect(rec.slots[0]?.sha256).toBe(got.data.job.slots[0]?.sha256)
  })

  it('executes pinax.inbox.capture offline local vault E2E and eikona.image.generate dry-run', async () => {
    const vaultDir = path.join(wsDir, 'pinax-vault')
    const initRes = await defaultCliRunner(binMap.pinax!, ['init', '--vault', vaultDir, '--json'], { cwd: wsDir, timeoutMs: 15_000 })
    expect(initRes.exitCode).toBe(0)

    const pinEst = await rpc('capability.estimate', {
      capabilityId: 'pinax.inbox.capture',
      input: { text: '雨夜天台对峙钩子', title: 'T5-03 Real CLI Smoke', vault: vaultDir },
    })
    expect(pinEst.ok).toBe(true)
    const pinReq = await rpc('job.request', {
      estimateId: (pinEst as { data: { estimate: { estimateId: string } } }).data.estimate.estimateId,
      idempotencyKey: 'smoke-pinax-1',
      requestedBy: 'ui',
    })
    const pinJobId = (pinReq as { data: { job: JobRecordV1 } }).data.job.jobId
    expect((await rpc('job.approve', { jobId: pinJobId, ceiling: { unit: 'none' } })).ok).toBe(true)
    await engineOf().tick()
    const pinGot = (await rpc('job.get', { jobId: pinJobId })) as { data: { job: JobRecordV1 } }
    expect(pinGot.data.job.status).toBe('waiting_for_human')
    expect(pinGot.data.job.slots[0]?.status).toBe('done')
    expect(pinGot.data.job.slots[0]?.mime).toBe('application/json')

    const eikEst = await rpc('capability.estimate', {
      capabilityId: 'eikona.image.generate',
      input: { prompt: 'quiet rain street at midnight', aspect: '9:16', model: 'openai/gpt-image-2.5-sunburst' },
      slots: 1,
    })
    expect(eikEst.ok).toBe(true)
    const eik = (eikEst as { data: { estimate: { costClass: string; estimate: { unit: string; amount?: number } } } }).data.estimate
    expect(eik.costClass).toBe('paid')
    expect(eik.estimate.unit).toBe('usd')
    expect(eik.estimate.amount).toBeGreaterThan(0)
  })

  it.runIf(HAS_MANJU_BIN)('executes manju-hotlist.research.query offline against a local snapshot home', async () => {
    const snapDir = path.join(manjuHomeDir, 'snapshots')
    await mkdir(snapDir, { recursive: true })
    if (existsSync(path.join(MANJU_SAMPLE_HOME, 'snapshots'))) {
      const files = await readdir(path.join(MANJU_SAMPLE_HOME, 'snapshots'))
      for (const f of files) {
        if (f.endsWith('.json')) {
          await copyFile(path.join(MANJU_SAMPLE_HOME, 'snapshots', f), path.join(snapDir, f))
        }
      }
    } else {
      const csvPath = path.join(wsDir, 'manju-seed.csv')
      await writeFile(
        csvPath,
        'source_rank,title,url,format,format_evidence\n1,和离后我带女儿横扫魔域,https://hongguoduanju.com/detail?series_id=7698294694886788121,manju,https://hongguoduanju.com/rank/hot-comic-drama\n',
        'utf8',
      )
      const imp = await defaultCliRunner(
        binMap['manju-hotlist']!,
        ['import', '--home', manjuHomeDir, '--source', 'hongguo-public-rank', '--file', csvPath, '--observed-at', '2026-12-03T00:00:00Z', '--json'],
        { cwd: wsDir, timeoutMs: 15_000 },
      )
      expect(imp.exitCode).toBe(0)
      const files = await readdir(snapDir)
      for (const f of files) {
        if (f.endsWith('.json')) {
          const parsed = JSON.parse(await readFile(path.join(snapDir, f), 'utf8')) as Record<string, unknown>
          parsed.origin = 'live'
          await writeFile(path.join(snapDir, f), JSON.stringify(parsed, null, 2), 'utf8')
        }
      }
    }

    const est = await rpc('capability.estimate', {
      capabilityId: 'manju-hotlist.research.query',
      input: { query: '魔域' },
    })
    expect(est.ok).toBe(true)
    const req = await rpc('job.request', {
      estimateId: (est as { data: { estimate: { estimateId: string } } }).data.estimate.estimateId,
      idempotencyKey: 'smoke-manju-1',
      requestedBy: 'ui',
    })
    const jobId = (req as { data: { job: JobRecordV1 } }).data.job.jobId
    expect((await rpc('job.approve', { jobId, ceiling: { unit: 'none' } })).ok).toBe(true)
    await engineOf().tick()

    const got = (await rpc('job.get', { jobId })) as { data: { job: JobRecordV1 } }
    expect(got.data.job.status).toBe('waiting_for_human')
    expect(got.data.job.slots[0]?.status).toBe('done')
    expect(got.data.job.slots[0]?.mime).toBe('application/json')
  })
})
