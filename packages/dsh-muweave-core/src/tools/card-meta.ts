import { z } from 'zod'
import { containsHostPath, findPlaintextCredential } from '@yeisme/muweave-bundle/consumer'

export const MuweaveToolCardMetaV1Schema = z.object({
  v: z.literal(1), card: z.enum(['estimate', 'job', 'qc', 'refs', 'shots', 'sync']),
  title: z.string().optional(), status: z.string().optional(), summary: z.string().optional(),
  counts: z.record(z.string(), z.number()).optional(), revision: z.string().optional(),
}).strict().superRefine((value, ctx) => { if (JSON.stringify(value).length > 8192) ctx.addIssue({ code: 'custom', message: 'card metadata exceeds 8 KiB' }) })
export type MuweaveToolCardMetaV1 = z.infer<typeof MuweaveToolCardMetaV1Schema>

export function sanitizeCardText(value: unknown): string {
  let text = typeof value === 'string' ? value : JSON.stringify(value)
  text = text.replace(/\"promptExcerpt\"\s*:\s*\"(?:\\.|[^\"])*\"/gi, '\"promptExcerpt\":\"〔已隐藏〕\"')
  text = text.replace(/promptExcerpt\s*[:=]\s*[^,}\n]+/gi, 'promptExcerpt=〔已隐藏〕')
  text = text.replace(/[?&]token=[^&\s]*/gi, '').replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '〔已隐藏〕').replace(/sk-[a-z0-9_-]+/gi, '〔已隐藏〕')
  if (findPlaintextCredential(text) || containsHostPath(text)) text = '〔已隐藏〕'
  return text.slice(0, 8192)
}
