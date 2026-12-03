import { describe, expect, it } from 'vitest'
import { access, chmod, constants as fsConstants, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { containsHostPath } from '@yeisme/muweave-bundle/consumer'
import { runMuweaveCli } from '@yeisme/dsh-muweave-core'

async function execCli(
  argv: string[],
  envOverrides?: Record<string, string | undefined>,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const prevEnv = new Map<string, string | undefined>()
  if (envOverrides) {
    for (const [key, val] of Object.entries(envOverrides)) {
      prevEnv.set(key, process.env[key])
      if (val === undefined) delete process.env[key]
      else process.env[key] = val
    }
  }
  let stdout = ''
  let stderr = ''
  try {
    const code = await runMuweaveCli(argv, {
      stdout: (s) => { stdout += s },
      stderr: (s) => { stderr += s },
    })
    return { code, stdout, stderr }
  } finally {
    if (envOverrides) {
      for (const [key, val] of prevEnv.entries()) {
        if (val === undefined) delete process.env[key]
        else process.env[key] = val
      }
    }
  }
}

const DISABLE_GO_BIN = { MUWEAVE_BIN: '/nonexistent-muweave-go-bin-for-ts-fallback-test' }

async function hasDefaultGoBinary(): Promise<boolean> {
  try {
    await access(path.join(homedir(), '.yeisme', 'bin', 'muweave'), fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

describe('muweave intake CLI (M2 script preflight & M4 video breakdown)', () => {
  it('documents intake m2 and intake m4 in --help output', async () => {
    const helpRes = await execCli(['--help'])
    expect(helpRes.code).toBe(0)
    expect(helpRes.stdout).toContain('muweave intake m2 <script.txt|md> [--out <dir>] [--json]')
    expect(helpRes.stdout).toContain('muweave intake m4 <video.mp4> [--out <dir>] [--threshold 0.30] [--extract-audio] [--json]')
    expect(helpRes.stdout).toContain('muweave intake audit-check <consistency-audit.json> [--json]')

    const intakeHelpRes = await execCli(['intake', '--help'])
    expect(intakeHelpRes.code).toBe(0)
    expect(intakeHelpRes.stdout).toContain('muweave intake m2')
  })

  it('handles missing/unknown intake subcommands and missing input files cleanly in TS fallback mode', async () => {
    const missingSub = await execCli(['intake', '--json'], DISABLE_GO_BIN)
    expect(missingSub.code).toBe(1)
    expect(JSON.parse(missingSub.stdout)).toMatchObject({
      ok: false,
      command: 'intake',
      error: { code: 'muweave/missing_subcommand' },
    })

    const unknownSub = await execCli(['intake', 'm9', '--json'], DISABLE_GO_BIN)
    expect(unknownSub.code).toBe(1)
    expect(JSON.parse(unknownSub.stdout)).toMatchObject({
      ok: false,
      command: 'intake',
      error: { code: 'muweave/unknown_subcommand' },
    })

    const m2MissingArg = await execCli(['intake', 'm2', '--json'], DISABLE_GO_BIN)
    expect(m2MissingArg.code).toBe(1)
    expect(JSON.parse(m2MissingArg.stdout)).toMatchObject({
      ok: false,
      command: 'intake.m2',
      error: { code: 'muweave/missing_input' },
    })

    const m2NotFound = await execCli(['intake', 'm2', '/nonexistent-muweave-script-xyz.md', '--json'], DISABLE_GO_BIN)
    expect(m2NotFound.code).toBe(1)
    expect(JSON.parse(m2NotFound.stdout)).toMatchObject({
      ok: false,
      command: 'intake.m2',
      error: { code: 'muweave/input_not_found' },
    })

    const m4MissingArg = await execCli(['intake', 'm4', '--json'], DISABLE_GO_BIN)
    expect(m4MissingArg.code).toBe(1)
    expect(JSON.parse(m4MissingArg.stdout)).toMatchObject({
      ok: false,
      command: 'intake.m4',
      error: { code: 'muweave/missing_input' },
    })

    const m4NotFound = await execCli(['intake', 'm4', '/nonexistent-muweave-video-xyz.mp4', '--json'], DISABLE_GO_BIN)
    expect(m4NotFound.code).toBe(1)
    expect(JSON.parse(m4NotFound.stdout)).toMatchObject({
      ok: false,
      command: 'intake.m4',
      error: { code: 'muweave/input_not_found' },
    })
  })

  it('runs intake m2 preflight on a synthetic script (TS fallback), writes m2-intake-report.json, and avoids >95s warning under threshold', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-m2-'))
    const scriptPath = path.join(dir, 'ep01.md')
    const outDir = path.join(dir, 'out')
    try {
      const script = [
        '## 第1场 雨夜客厅',
        '时间：夜',
        '地点：老宅客厅',
        '林晚：你到底在隐瞒什么？',
        '沈墨（冷笑）：别多管闲事，这件事与你无关。',
        '',
        '第2场 地下暗格',
        '**林晚**：钥匙我早就拿到了。',
        '旁白：门外突然传来急促的脚步声。',
      ].join('\n')
      await writeFile(scriptPath, script, 'utf8')

      const res = await execCli(['intake', 'm2', scriptPath, '--out', outDir, '--json'], DISABLE_GO_BIN)
      expect(res.code).toBe(0)
      const json = JSON.parse(res.stdout) as {
        ok: boolean
        command: string
        schema: string
        sourceFilename: string
        sceneCount: number
        scenes: string[]
        speakerCount: number
        speakers: string[]
        dialogueLineCount: number
        dialogueCharCount: number
        charsPerSecond: number
        estimatedDurationSec: number
        exceeds95sWarning: boolean
        warnings: string[]
        reportFile: string
        written: boolean
      }
      expect(json.ok).toBe(true)
      expect(json.command).toBe('intake.m2')
      expect(json.schema).toBe('muweave.m2-intake-report.v1')
      expect(json.sourceFilename).toBe('ep01.md')
      expect(json.sceneCount).toBe(2)
      expect(json.scenes).toEqual(['第1场 雨夜客厅', '第2场 地下暗格'])
      expect(json.speakerCount).toBe(3)
      expect(json.speakers).toEqual(['林晚', '沈墨', '旁白'])
      expect(json.dialogueLineCount).toBe(4)
      expect(json.dialogueCharCount).toBe(45)
      expect(json.charsPerSecond).toBe(4.5)
      expect(json.estimatedDurationSec).toBe(10)
      expect(json.exceeds95sWarning).toBe(false)
      expect(json.warnings).toEqual([])
      expect(json.reportFile).toBe('m2-intake-report.json')
      expect(json.written).toBe(true)
      expect(containsHostPath(json)).toBe(false)

      const reportOnDisk = JSON.parse(await readFile(path.join(outDir, 'm2-intake-report.json'), 'utf8')) as Record<string, unknown>
      expect(reportOnDisk.schema).toBe('muweave.m2-intake-report.v1')
      expect(reportOnDisk.dialogueCharCount).toBe(45)
      expect(reportOnDisk.exceeds95sWarning).toBe(false)
      expect(containsHostPath(reportOnDisk)).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('flags >95s duration warning in intake m2 when estimated duration exceeds 95s', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-m2-long-'))
    const scriptPath = path.join(dir, 'ep02-long.txt')
    const outDir = path.join(dir, 'report-out')
    try {
      // 450 Chinese chars / 4.5 chars/s = 100.0s (> 95s threshold)
      const longLine = '这是一句用于测试超长对白时长的台词。'.repeat(25) // 18 * 25 = 450 chars
      const script = [
        '第1场 天台对峙',
        `林晚：${longLine}`,
      ].join('\n')
      await writeFile(scriptPath, script, 'utf8')

      const res = await execCli(['intake', 'm2', scriptPath, '--out', outDir], DISABLE_GO_BIN)
      expect(res.code).toBe(0)
      expect(res.stdout).toContain('~100s @ 4.5 chars/s')
      expect(res.stdout).toContain('[WARNING]')
      expect(res.stdout).toContain('exceeds 95s')

      const reportOnDisk = JSON.parse(await readFile(path.join(outDir, 'm2-intake-report.json'), 'utf8')) as {
        dialogueCharCount: number
        estimatedDurationSec: number
        exceeds95sWarning: boolean
        warnings: string[]
      }
      expect(reportOnDisk.dialogueCharCount).toBe(450)
      expect(reportOnDisk.estimatedDurationSec).toBe(100)
      expect(reportOnDisk.exceeds95sWarning).toBe(true)
      expect(reportOnDisk.warnings.length).toBe(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('delegates intake m4 to video-prep.mjs and emits manifest summary + beat-blueprint.json next step', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-m4-'))
    const fakeVideo = path.join(dir, 'sample.mp4')
    const outDir = path.join(dir, 'm4-out')
    const fakePrep = path.join(dir, 'mock-video-prep.mjs')
    const prevEnv = process.env.MUWEAVE_VIDEO_PREP_SCRIPT
    try {
      await writeFile(fakeVideo, 'fake-mp4-bytes', 'utf8')
      await writeFile(
        fakePrep,
        `import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const args = process.argv.slice(2)
const outIdx = args.indexOf('--out')
const outDir = outIdx !== -1 ? args[outIdx + 1] : process.cwd()
const extractAudio = args.includes('--extract-audio')
mkdirSync(outDir, { recursive: true })
const manifestPath = join(outDir, 'prep-manifest.json')
writeFileSync(manifestPath, JSON.stringify({
  schema_version: 1,
  source: { filename: 'sample.mp4', duration_ms: 12000, aspect_ratio: '9:16', has_audio: true },
  shot_count: 4,
  avg_shot_ms: 3000,
  audio_path: extractAudio ? 'audio.mp3' : null,
  shots: [],
}), 'utf8')
console.log(JSON.stringify({ ok: true, manifest_path: manifestPath, shot_count: 4, duration_ms: 12000 }))
`,
        'utf8',
      )
      process.env.MUWEAVE_VIDEO_PREP_SCRIPT = fakePrep

      const badThreshold = await execCli(['intake', 'm4', fakeVideo, '--threshold', '1.5', '--json'], DISABLE_GO_BIN)
      expect(badThreshold.code).toBe(1)
      expect(JSON.parse(badThreshold.stdout)).toMatchObject({
        ok: false,
        command: 'intake.m4',
        error: { code: 'muweave/invalid_threshold' },
      })

      const res = await execCli(['intake', 'm4', fakeVideo, '--out', outDir, '--threshold', '0.25', '--extract-audio', '--json'], DISABLE_GO_BIN)
      expect(res.code).toBe(0)
      const json = JSON.parse(res.stdout) as {
        ok: boolean
        command: string
        sourceFilename: string
        shotCount: number
        durationMs: number
        avgShotMs: number
        aspectRatio: string
        audioPath: string | null
        manifestFile: string
        threshold: number
        extractAudio: boolean
        nextStep: string
      }
      expect(json.ok).toBe(true)
      expect(json.command).toBe('intake.m4')
      expect(json.sourceFilename).toBe('sample.mp4')
      expect(json.shotCount).toBe(4)
      expect(json.durationMs).toBe(12000)
      expect(json.avgShotMs).toBe(3000)
      expect(json.aspectRatio).toBe('9:16')
      expect(json.audioPath).toBe('audio.mp3')
      expect(json.manifestFile).toBe('prep-manifest.json')
      expect(json.threshold).toBe(0.25)
      expect(json.extractAudio).toBe(true)
      expect(json.nextStep).toContain('beat-blueprint.json')
      expect(containsHostPath(json)).toBe(false)
    } finally {
      if (prevEnv === undefined) delete process.env.MUWEAVE_VIDEO_PREP_SCRIPT
      else process.env.MUWEAVE_VIDEO_PREP_SCRIPT = prevEnv
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('validates S2 consistency-audit JSON in intake audit-check (valid pass, low-score fail, and invalid schema)', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-audit-'))
    const passFile = path.join(dir, 'shot_01.audit.json')
    const failFile = path.join(dir, 'shot_02.audit.json')
    const invalidFile = path.join(dir, 'shot_03.invalid.json')
    try {
      // Missing input / missing file errors
      const missingArg = await execCli(['intake', 'audit-check', '--json'], DISABLE_GO_BIN)
      expect(missingArg.code).toBe(1)
      expect(JSON.parse(missingArg.stdout)).toMatchObject({
        ok: false,
        command: 'intake.audit-check',
        error: { code: 'muweave/missing_input' },
      })

      // 1. Valid pass case
      await writeFile(
        passFile,
        JSON.stringify({
          schema_version: 1,
          shot_id: 'shot_01',
          character_face_score: 94,
          costume_score: 91,
          prop_continuity_score: 90,
          overall_score: 92,
          pass: true,
          defects: [],
          retry_prompt_hints: [],
        }),
        'utf8',
      )
      const passRes = await execCli(['intake', 'audit-check', passFile, '--json'], DISABLE_GO_BIN)
      expect(passRes.code).toBe(0)
      const passJson = JSON.parse(passRes.stdout) as {
        ok: boolean
        command: string
        valid: boolean
        shotId: string
        overallScore: number
        pass: boolean
        blockerCount: number
        errors: string[]
      }
      expect(passJson).toMatchObject({
        ok: true,
        command: 'intake.audit-check',
        valid: true,
        shotId: 'shot_01',
        overallScore: 92,
        pass: true,
        blockerCount: 0,
        errors: [],
      })
      expect(containsHostPath(passJson)).toBe(false)

      // 2. Valid schema, low-score fail case
      await writeFile(
        failFile,
        JSON.stringify({
          schema_version: 1,
          shot_id: 'shot_02',
          character_face_score: 72,
          costume_score: 65,
          prop_continuity_score: 70,
          overall_score: 68,
          pass: false,
          defects: [
            { category: 'costume', severity: 'high', description: 'Trench coat collar color drifted from navy to tan.' },
          ],
          retry_prompt_hints: ['Keep navy trench coat collar matching Series Bible sheet; preserve camera framing.'],
        }),
        'utf8',
      )
      const failRes = await execCli(['intake', 'audit-check', failFile, '--json'], DISABLE_GO_BIN)
      expect(failRes.code).toBe(1)
      const failJson = JSON.parse(failRes.stdout) as {
        ok: boolean
        valid: boolean
        shotId: string
        overallScore: number
        pass: boolean
        defectCount: number
        retryHintCount: number
        errors: string[]
      }
      expect(failJson).toMatchObject({
        ok: false,
        valid: true,
        shotId: 'shot_02',
        overallScore: 68,
        pass: false,
        defectCount: 1,
        retryHintCount: 1,
        errors: [],
      })

      // 3. Invalid schema + broken pass invariant (overall_score < 80 + blocker defect with pass: true)
      await writeFile(
        invalidFile,
        JSON.stringify({
          schema_version: 2,
          shot_id: 'shot_03',
          character_face_score: 120,
          costume_score: 85,
          prop_continuity_score: 80,
          overall_score: 75,
          pass: true,
          defects: [
            { category: 'face', severity: 'blocker', description: 'Wrong protagonist face identity.' },
          ],
          retry_prompt_hints: [],
        }),
        'utf8',
      )
      const invRes = await execCli(['intake', 'audit-check', invalidFile, '--json'], DISABLE_GO_BIN)
      expect(invRes.code).toBe(1)
      const invJson = JSON.parse(invRes.stdout) as {
        ok: boolean
        valid: boolean
        blockerCount: number
        errors: string[]
      }
      expect(invJson.ok).toBe(false)
      expect(invJson.valid).toBe(false)
      expect(invJson.blockerCount).toBe(1)
      expect(invJson.errors.some((e) => e.includes('schema_version'))).toBe(true)
      expect(invJson.errors.some((e) => e.includes('character_face_score'))).toBe(true)
      expect(invJson.errors.some((e) => e.includes('pass must be false'))).toBe(true)
      expect(containsHostPath(invJson)).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('prefers local Go binary via MUWEAVE_BIN for intake m2, m4, and audit-check and forwards flags and exit codes', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-go-mock-'))
    const mockGoBin = path.join(dir, 'muweave-go-mock')
    const scriptPath = path.join(dir, 'ep01.md')
    try {
      await writeFile(scriptPath, '第1场 雨夜\n林晚：你好。\n', 'utf8')
      await writeFile(
        mockGoBin,
        `#!/usr/bin/env node
const args = process.argv.slice(2)
const sub = args[1]
if (sub === 'audit-check' && args.includes('fail.json')) {
  process.stdout.write(JSON.stringify({ engine: 'go-mock', sub, args, pass: false }) + '\\n')
  process.stderr.write('audit failed in go binary\\n')
  process.exit(1)
}
process.stdout.write(JSON.stringify({ engine: 'go-mock', sub, args }) + '\\n')
`,
        'utf8',
      )
      await chmod(mockGoBin, 0o755)

      const m2Res = await execCli(
        ['intake', 'm2', scriptPath, '--out', path.join(dir, 'out'), '--json'],
        { MUWEAVE_BIN: mockGoBin },
      )
      expect(m2Res.code).toBe(0)
      expect(JSON.parse(m2Res.stdout)).toEqual({
        engine: 'go-mock',
        sub: 'm2',
        args: ['intake', 'm2', scriptPath, '--out', path.join(dir, 'out'), '--json'],
      })

      const m4Res = await execCli(
        ['intake', 'm4', 'sample.mp4', '--out', path.join(dir, 'm4-out'), '--threshold', '0.25', '--extract-audio', '--json'],
        { MUWEAVE_BIN: mockGoBin },
      )
      expect(m4Res.code).toBe(0)
      expect(JSON.parse(m4Res.stdout)).toEqual({
        engine: 'go-mock',
        sub: 'm4',
        args: ['intake', 'm4', 'sample.mp4', '--out', path.join(dir, 'm4-out'), '--threshold', '0.25', '--extract-audio', '--json'],
      })

      const auditPassRes = await execCli(
        ['intake', 'audit-check', 'pass.json', '--json'],
        { MUWEAVE_BIN: mockGoBin },
      )
      expect(auditPassRes.code).toBe(0)
      expect(JSON.parse(auditPassRes.stdout)).toEqual({
        engine: 'go-mock',
        sub: 'audit-check',
        args: ['intake', 'audit-check', 'pass.json', '--json'],
      })

      const auditFailRes = await execCli(
        ['intake', 'audit-check', 'fail.json', '--json'],
        { MUWEAVE_BIN: mockGoBin },
      )
      expect(auditFailRes.code).toBe(1)
      expect(JSON.parse(auditFailRes.stdout)).toMatchObject({
        engine: 'go-mock',
        sub: 'audit-check',
        pass: false,
      })
      expect(auditFailRes.stderr).toContain('audit failed in go binary')

      // Explicit --ts-fallback bypasses the Go binary even when MUWEAVE_BIN is executable
      const fallbackRes = await execCli(
        ['intake', 'm2', '--ts-fallback', scriptPath, '--out', path.join(dir, 'ts-out'), '--json'],
        { MUWEAVE_BIN: mockGoBin },
      )
      expect(fallbackRes.code).toBe(0)
      const fallbackJson = JSON.parse(fallbackRes.stdout) as { ok: boolean; command: string; engine?: string; sceneCount: number }
      expect(fallbackJson.engine).toBeUndefined()
      expect(fallbackJson.ok).toBe(true)
      expect(fallbackJson.command).toBe('intake.m2')
      expect(fallbackJson.sceneCount).toBe(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('falls back to TS implementation when MUWEAVE_BIN is not executable', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-noexec-'))
    const nonExecBin = path.join(dir, 'muweave-nonexec')
    const scriptPath = path.join(dir, 'ep01.md')
    try {
      await writeFile(nonExecBin, '#!/bin/sh\necho should-not-run\n', 'utf8')
      await chmod(nonExecBin, 0o644)
      await writeFile(scriptPath, '第1场 实验室\n林晚：开始测试。\n', 'utf8')

      const res = await execCli(
        ['intake', 'm2', scriptPath, '--out', path.join(dir, 'out'), '--json'],
        { MUWEAVE_BIN: nonExecBin },
      )
      expect(res.code).toBe(0)
      const json = JSON.parse(res.stdout) as { ok: boolean; command: string; sceneCount: number; speakerCount: number }
      expect(json.ok).toBe(true)
      expect(json.command).toBe('intake.m2')
      expect(json.sceneCount).toBe(1)
      expect(json.speakerCount).toBe(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('executes real ~/.yeisme/bin/muweave Go binary when installed on host', async () => {
    if (!(await hasDefaultGoBinary())) return

    const dir = await mkdtemp(path.join(tmpdir(), 'muweave-intake-go-real-'))
    const scriptPath = path.join(dir, 'ep01.md')
    const outDir = path.join(dir, 'out')
    const passAudit = path.join(dir, 'pass.json')
    const failAudit = path.join(dir, 'fail.json')
    try {
      await writeFile(
        scriptPath,
        [
          '## 第1场 雨夜客厅',
          '林晚：你到底在隐瞒什么？',
          '沈墨：别多管闲事。',
        ].join('\n'),
        'utf8',
      )

      const m2Res = await execCli(['intake', 'm2', scriptPath, '--out', outDir, '--json'], { MUWEAVE_BIN: undefined })
      expect(m2Res.code).toBe(0)
      const m2Json = JSON.parse(m2Res.stdout) as {
        schema: string
        input_file: string
        scene_count: number
        speaker_count: number
        dialogue_line_count: number
      }
      expect(m2Json.schema).toBe('muweave.m2-intake-report.v1')
      expect(m2Json.input_file).toBe('ep01.md')
      expect(m2Json.scene_count).toBe(1)
      expect(m2Json.speaker_count).toBe(2)
      expect(m2Json.dialogue_line_count).toBe(2)

      await writeFile(
        passAudit,
        JSON.stringify({
          schema_version: 1,
          shot_id: 'shot_01',
          character_face_score: 94,
          costume_score: 91,
          prop_continuity_score: 90,
          overall_score: 92,
          pass: true,
          defects: [],
          retry_prompt_hints: [],
        }),
        'utf8',
      )
      const passRes = await execCli(['intake', 'audit-check', passAudit, '--json'], { MUWEAVE_BIN: undefined })
      expect(passRes.code).toBe(0)
      expect(JSON.parse(passRes.stdout)).toMatchObject({
        schema: 'muweave.consistency-audit-check.v1',
        valid: true,
        pass: true,
        shot_id: 'shot_01',
        overall_score: 92,
      })

      await writeFile(
        failAudit,
        JSON.stringify({
          schema_version: 1,
          shot_id: 'shot_02',
          character_face_score: 70,
          costume_score: 65,
          prop_continuity_score: 70,
          overall_score: 68,
          pass: false,
          defects: [{ category: 'costume', severity: 'high', description: 'drift' }],
          retry_prompt_hints: ['fix'],
        }),
        'utf8',
      )
      const failRes = await execCli(['intake', 'audit-check', failAudit, '--json'], { MUWEAVE_BIN: undefined })
      expect(failRes.code).toBe(1)
      expect(JSON.parse(failRes.stdout)).toMatchObject({
        schema: 'muweave.consistency-audit-check.v1',
        valid: true,
        pass: false,
        shot_id: 'shot_02',
        overall_score: 68,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
