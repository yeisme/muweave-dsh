import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { MAX_OUTPUT_BYTES } from './types'

const execFileAsync = promisify(execFile)

export type MediaProbeErrorCode =
  | 'MEDIA_PROBE_EMPTY'
  | 'MEDIA_PROBE_TOO_LARGE'
  | 'MEDIA_PROBE_UNSUPPORTED_MIME'
  | 'MEDIA_PROBE_DISGUISED_TEXT'
  | 'MEDIA_PROBE_MAGIC_MISMATCH'
  | 'MEDIA_PROBE_INVALID_CONTAINER'
  | 'MEDIA_PROBE_ZERO_DURATION'
  | 'MEDIA_PROBE_INVALID_JSON'
  | 'MEDIA_PROBE_INVALID_TEXT'
  | 'MEDIA_PROBE_FFPROBE_FAILED'
  | 'MEDIA_PROBE_INVALID_STREAM'

export type MediaProbeResult =
  | { ok: true; mime: string; byteLength: number; durationMs?: number }
  | { ok: false; errorCode: MediaProbeErrorCode; message: string }

export interface FfprobeInspectResult {
  available: boolean
  ok: boolean
  streams?: Array<{ codecType: string; durationSec?: number }>
  durationSec?: number
  error?: string
}

export type FfprobeInspector = (filePath: string, mime: string) => Promise<FfprobeInspectResult>

export interface MediaProbeOptions {
  tmpDir?: string
  ffprobe?: FfprobeInspector
  enableDefaultFfprobe?: boolean
}

const MIME_ALIASES: Readonly<Record<string, string>> = {
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/mp3': 'audio/mpeg',
  'image/jpg': 'image/jpeg',
}

export function normalizeMediaMime(raw: string | undefined): string {
  const base = (raw ?? '').split(';')[0]!.trim().toLowerCase()
  return MIME_ALIASES[base] ?? base
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.byteLength) return ''
  let out = ''
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(bytes[offset + i]!)
  return out
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) >>> 0) +
    ((bytes[offset + 1]! << 16) >>> 0) +
    ((bytes[offset + 2]! << 8) >>> 0) +
    (bytes[offset + 3]! >>> 0)
  )
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! >>> 0) +
    ((bytes[offset + 1]! << 8) >>> 0) +
    ((bytes[offset + 2]! << 16) >>> 0) +
    ((bytes[offset + 3]! << 24) >>> 0)
  )
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8)
}

function looksLikeDisguisedText(bytes: Uint8Array): boolean {
  let i = 0
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3
  const limit = Math.min(bytes.byteLength, i + 32)
  while (i < limit && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i += 1
  if (i >= bytes.byteLength) return false
  const ch = bytes[i]!
  return ch === 0x7b || ch === 0x5b || ch === 0x3c // '{', '[', '<'
}

function checkPng(bytes: Uint8Array): MediaProbeResult {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.byteLength < 24 || !sig.every((b, idx) => bytes[idx] === b)) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid PNG signature' }
  }
  if (asciiAt(bytes, 12, 4) !== 'IHDR') {
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: 'PNG missing IHDR header' }
  }
  const width = readU32BE(bytes, 16)
  const height = readU32BE(bytes, 20)
  if (width === 0 || height === 0) {
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: 'PNG has zero dimensions' }
  }
  return { ok: true, mime: 'image/png', byteLength: bytes.byteLength }
}

function checkJpeg(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid JPEG SOI header' }
  }
  return { ok: true, mime: 'image/jpeg', byteLength: bytes.byteLength }
}

function checkWebp(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 16 || asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WEBP') {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid WebP RIFF/WEBP header' }
  }
  return { ok: true, mime: 'image/webp', byteLength: bytes.byteLength }
}

function checkWav(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 44 || asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WAVE') {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid WAV RIFF/WAVE header' }
  }
  let offset = 12
  let byteRate = 0
  let hasFmt = false
  let dataBytes = 0
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = asciiAt(bytes, offset, 4)
    const chunkSize = readU32LE(bytes, offset + 4)
    const payloadStart = offset + 8
    const available = Math.max(0, bytes.byteLength - payloadStart)
    if (chunkId === 'fmt ' && chunkSize >= 16 && available >= 16) {
      const audioFormat = readU16LE(bytes, payloadStart)
      const channels = readU16LE(bytes, payloadStart + 2)
      const sampleRate = readU32LE(bytes, payloadStart + 4)
      const rate = readU32LE(bytes, payloadStart + 8)
      if (audioFormat > 0 && channels > 0 && sampleRate > 0 && rate > 0) {
        hasFmt = true
        byteRate = rate
      }
    } else if (chunkId === 'data') {
      dataBytes = Math.min(chunkSize, available)
    }
    const step = 8 + chunkSize + (chunkSize & 1)
    if (step <= 8) break
    offset += step
  }
  if (!hasFmt) {
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: 'WAV missing valid fmt chunk' }
  }
  if (dataBytes <= 0) {
    return { ok: false, errorCode: 'MEDIA_PROBE_ZERO_DURATION', message: 'WAV data chunk has zero audio bytes' }
  }
  const durationMs = Math.round((dataBytes / byteRate) * 1000)
  return { ok: true, mime: 'audio/wav', byteLength: bytes.byteLength, durationMs: Math.max(1, durationMs) }
}

function isValidMpegFrameHeader(bytes: Uint8Array, offset: number): boolean {
  if (offset + 4 > bytes.byteLength) return false
  const b0 = bytes[offset]!
  const b1 = bytes[offset + 1]!
  const b2 = bytes[offset + 2]!
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false
  const version = (b1 >> 3) & 0x03
  const layer = (b1 >> 1) & 0x03
  const bitrateIdx = (b2 >> 4) & 0x0f
  const sampleRateIdx = (b2 >> 2) & 0x03
  return version !== 1 && layer !== 0 && bitrateIdx !== 0 && bitrateIdx !== 0x0f && sampleRateIdx !== 0x03
}

function checkMp3(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 16) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'MP3 file is too small' }
  }
  if (asciiAt(bytes, 0, 3) === 'ID3') {
    if ((bytes[6]! & 0x80) !== 0 || (bytes[7]! & 0x80) !== 0 || (bytes[8]! & 0x80) !== 0 || (bytes[9]! & 0x80) !== 0) {
      return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: 'Malformed ID3 synchsafe tag size' }
    }
    const tagSize = ((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f)
    const audioStart = 10 + tagSize
    if (audioStart + 4 > bytes.byteLength) {
      return { ok: false, errorCode: 'MEDIA_PROBE_ZERO_DURATION', message: 'ID3 tag contains no MPEG audio frames' }
    }
    const scanEnd = Math.min(bytes.byteLength - 4, audioStart + 1024)
    for (let pos = audioStart; pos <= scanEnd; pos += 1) {
      if (isValidMpegFrameHeader(bytes, pos)) {
        return { ok: true, mime: 'audio/mpeg', byteLength: bytes.byteLength }
      }
    }
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: 'No valid MPEG audio frame sync after ID3 header' }
  }
  if (isValidMpegFrameHeader(bytes, 0)) {
    return { ok: true, mime: 'audio/mpeg', byteLength: bytes.byteLength }
  }
  return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid MP3 header' }
}

function checkOgg(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 28 || asciiAt(bytes, 0, 4) !== 'OggS' || bytes[4] !== 0) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid OggS capture pattern' }
  }
  return { ok: true, mime: 'audio/ogg', byteLength: bytes.byteLength }
}

function checkMp4(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 24) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'MP4 file is too small' }
  }
  let offset = 0
  let hasFtyp = false
  let hasMediaBox = false
  let boxes = 0
  while (offset + 8 <= bytes.byteLength && boxes < 256) {
    const rawSize = readU32BE(bytes, offset)
    const boxType = asciiAt(bytes, offset + 4, 4)
    if (!/^[\x20-\x7e]{4}$/.test(boxType)) break
    let boxSize = rawSize
    let headerLen = 8
    if (rawSize === 0) {
      boxSize = bytes.byteLength - offset
    } else if (rawSize === 1) {
      if (offset + 16 > bytes.byteLength) break
      const hi = readU32BE(bytes, offset + 8)
      const lo = readU32BE(bytes, offset + 12)
      boxSize = hi * 2 ** 32 + lo
      headerLen = 16
    }
    if (boxSize < headerLen || offset + boxSize > bytes.byteLength) {
      return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: `Truncated MP4 box (${boxType})` }
    }
    if (offset === 0 && boxType === 'ftyp' && boxSize >= 12) hasFtyp = true
    if ((boxType === 'moov' || boxType === 'mdat') && boxSize > headerLen) hasMediaBox = true
    offset += boxSize
    boxes += 1
  }
  if (!hasFtyp) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'MP4 missing ftyp box' }
  }
  if (!hasMediaBox) {
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_CONTAINER', message: 'MP4 missing non-empty moov/mdat box' }
  }
  return { ok: true, mime: 'video/mp4', byteLength: bytes.byteLength }
}

function checkWebm(bytes: Uint8Array): MediaProbeResult {
  if (bytes.byteLength < 16 || bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) {
    return { ok: false, errorCode: 'MEDIA_PROBE_MAGIC_MISMATCH', message: 'Invalid WebM EBML header' }
  }
  return { ok: true, mime: 'video/webm', byteLength: bytes.byteLength }
}

function checkJson(bytes: Uint8Array): MediaProbeResult {
  try {
    const text = Buffer.from(bytes).toString('utf8')
    const parsed = JSON.parse(text) as unknown
    if (typeof parsed !== 'object' || parsed === null) {
      return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_JSON', message: 'JSON output must be an object or array' }
    }
    return { ok: true, mime: 'application/json', byteLength: bytes.byteLength }
  } catch {
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_JSON', message: 'Output is not valid JSON' }
  }
}

function checkMarkdown(bytes: Uint8Array): MediaProbeResult {
  if (bytes.includes(0x00)) {
    return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_TEXT', message: 'Markdown output contains NUL bytes' }
  }
  const text = Buffer.from(bytes).toString('utf8').trim()
  if (!text) {
    return { ok: false, errorCode: 'MEDIA_PROBE_EMPTY', message: 'Markdown output is blank' }
  }
  return { ok: true, mime: 'text/markdown', byteLength: bytes.byteLength }
}

export const defaultFfprobeInspector: FfprobeInspector = async (filePath) => {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,duration', '-of', 'json', '--', filePath],
      { timeout: 10_000, maxBuffer: 1024 * 1024 },
    )
    const parsed = JSON.parse(String(stdout)) as {
      streams?: Array<{ codec_type?: unknown; duration?: unknown }>
      format?: { duration?: unknown }
    }
    const streams = (parsed.streams ?? [])
      .filter((s): s is { codec_type: string; duration?: unknown } => typeof s.codec_type === 'string')
      .map((s) => {
        const d = Number(s.duration)
        return { codecType: s.codec_type, ...(Number.isFinite(d) && d > 0 ? { durationSec: d } : {}) }
      })
    const formatDuration = Number(parsed.format?.duration)
    const streamDuration = streams.reduce((max, s) => Math.max(max, s.durationSec ?? 0), 0)
    const durationSec = Number.isFinite(formatDuration) && formatDuration > 0 ? formatDuration : streamDuration
    return { available: true, ok: true, streams, durationSec }
  } catch (err: unknown) {
    const e = err as { code?: string | number; stderr?: string; message?: string }
    if (e.code === 'ENOENT') return { available: false, ok: true }
    return { available: true, ok: false, error: (e.stderr || e.message || 'ffprobe failed').trim().slice(0, 200) }
  }
}

/**
 * Unified anti-hallucination media probe gate executed before any slot output is admitted to CAS.
 * Rejects 0-byte payloads, disguised JSON/HTML pretending to be binary media, magic/container mismatches,
 * and (when ffprobe is enabled/available) audio/video blobs lacking streams or positive duration.
 */
export async function probeMediaBeforeCas(
  bytes: Uint8Array,
  declaredMime: string | undefined,
  options: MediaProbeOptions = {},
): Promise<MediaProbeResult> {
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, errorCode: 'MEDIA_PROBE_EMPTY', message: 'Output is empty (0 bytes)' }
  }
  if (bytes.byteLength > MAX_OUTPUT_BYTES) {
    return { ok: false, errorCode: 'MEDIA_PROBE_TOO_LARGE', message: `Output exceeds ${MAX_OUTPUT_BYTES} bytes` }
  }

  const mime = normalizeMediaMime(declaredMime)
  const isBinaryMedia = mime.startsWith('image/') || mime.startsWith('audio/') || mime.startsWith('video/')
  if (isBinaryMedia && looksLikeDisguisedText(bytes)) {
    return { ok: false, errorCode: 'MEDIA_PROBE_DISGUISED_TEXT', message: `Disguised JSON/HTML payload rejected for ${mime}` }
  }

  let base: MediaProbeResult
  switch (mime) {
    case 'image/png':
      base = checkPng(bytes)
      break
    case 'image/jpeg':
      base = checkJpeg(bytes)
      break
    case 'image/webp':
      base = checkWebp(bytes)
      break
    case 'audio/wav':
      base = checkWav(bytes)
      break
    case 'audio/mpeg':
      base = checkMp3(bytes)
      break
    case 'audio/ogg':
      base = checkOgg(bytes)
      break
    case 'video/mp4':
      base = checkMp4(bytes)
      break
    case 'video/webm':
      base = checkWebm(bytes)
      break
    case 'application/json':
      base = checkJson(bytes)
      break
    case 'text/markdown':
      base = checkMarkdown(bytes)
      break
    default:
      return { ok: false, errorCode: 'MEDIA_PROBE_UNSUPPORTED_MIME', message: `Unsupported MIME type: ${mime || 'empty'}` }
  }

  if (!base.ok) return base

  const isAv = mime.startsWith('audio/') || mime.startsWith('video/')
  const inspector = options.ffprobe ?? (options.enableDefaultFfprobe ? defaultFfprobeInspector : undefined)
  if (!isAv || !inspector || !options.tmpDir) return base

  await mkdir(options.tmpDir, { recursive: true, mode: 0o700 })
  const ext = mime === 'audio/wav' ? '.wav' : mime === 'audio/mpeg' ? '.mp3' : mime === 'audio/ogg' ? '.ogg' : mime === 'video/mp4' ? '.mp4' : '.webm'
  const probeFile = path.join(options.tmpDir, `probe-${randomBytes(8).toString('hex')}${ext}`)
  await writeFile(probeFile, bytes, { mode: 0o600 })
  try {
    const inspected = await inspector(probeFile, mime)
    if (!inspected.available) return base
    if (!inspected.ok) {
      return { ok: false, errorCode: 'MEDIA_PROBE_FFPROBE_FAILED', message: inspected.error ?? 'ffprobe rejected media file' }
    }
    const expectedCodec = mime.startsWith('video/') ? 'video' : 'audio'
    const hasExpected = (inspected.streams ?? []).some((s) => s.codecType === expectedCodec)
    if (!hasExpected) {
      return { ok: false, errorCode: 'MEDIA_PROBE_INVALID_STREAM', message: `ffprobe found no ${expectedCodec} stream for ${mime}` }
    }
    if (inspected.durationSec === undefined || !Number.isFinite(inspected.durationSec) || inspected.durationSec <= 0) {
      return { ok: false, errorCode: 'MEDIA_PROBE_ZERO_DURATION', message: `ffprobe reported zero/missing duration for ${mime}` }
    }
    return { ok: true, mime: base.mime, byteLength: base.byteLength, durationMs: Math.round(inspected.durationSec * 1000) }
  } finally {
    await unlink(probeFile).catch(() => undefined)
  }
}
