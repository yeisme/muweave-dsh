import { z } from 'zod'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'

export interface MuweaveToolCardMetaV1 { v: 1; card: 'estimate' | 'job' | 'qc' | 'refs' | 'shots' | 'sync' | 'trace' | 'gate' | 'taste'; title?: string; status?: string; summary?: string; counts?: Record<string, number>; revision?: string }
type MetaSchema = { safeParse(value: unknown): { success: true; data: MuweaveToolCardMetaV1 } | { success: false } }
const CARD_KINDS = ['estimate', 'job', 'qc', 'refs', 'shots', 'sync', 'trace', 'gate', 'taste'] as const
const fallbackMetaSchema: MetaSchema = { safeParse(value) { if (typeof value !== 'object' || value === null) return { success: false }; const candidate = value as Record<string, unknown>; if (candidate.v !== 1 || !(CARD_KINDS as readonly string[]).includes(String(candidate.card)) || JSON.stringify(value).length > 8192) return { success: false }; return { success: true, data: value as MuweaveToolCardMetaV1 } } }
export const MuweaveToolCardMetaV1Schema: MetaSchema = typeof z?.object === 'function'
  ? { safeParse(value) { return z.object({ v: z.literal(1), card: z.enum(CARD_KINDS), title: z.string().optional(), status: z.string().optional(), summary: z.string().optional(), counts: z.record(z.string(), z.number()).optional(), revision: z.string().optional() }).strict().superRefine((item, ctx) => { if (JSON.stringify(item).length > 8192) ctx.addIssue({ code: 'custom', message: 'card metadata exceeds 8 KiB' }) }).safeParse(value) as { success: true; data: MuweaveToolCardMetaV1 } | { success: false } } }
  : fallbackMetaSchema

export function sanitizeCardText(value: unknown): string {
  let text = typeof value === 'string' ? value : JSON.stringify(value)
  text = text.replace(/\"promptExcerpt\"\s*:\s*\"(?:\\.|[^\"])*\"/gi, '\"promptExcerpt\":\"〔已隐藏〕\"')
  text = text.replace(/promptExcerpt\s*[:=]\s*[^,}\n]+/gi, 'promptExcerpt=〔已隐藏〕')
  text = text.replace(/[?&]token=[^&\s]*/gi, '').replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '〔已隐藏〕').replace(/sk-[a-z0-9_-]+/gi, '〔已隐藏〕')
  if (findPlaintextCredential(text) || containsHostPath(text)) text = '〔已隐藏〕'
  return text.slice(0, 8192)
}
