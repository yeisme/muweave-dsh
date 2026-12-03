import { AGENT_CSS } from './agent.css'
import { BASE_CSS } from './base.css'
import { CANVAS_CSS } from './canvas.css'
import { CHARTS_CSS } from './charts.css'
import { DRAMA_CSS } from './drama.css'
import { GUIDED_CSS } from './guided.css'
import { KIT_CSS } from './kit.css'
import { SCHEDULE_CSS } from './schedule.css'
import { SHELL_CSS } from './shell.css'
import { SPATIAL_CSS } from './spatial.css'
import { THEATER_CSS } from './theater.css'
import { TOKENS_CSS } from './tokens.css'
import { TOOLVIEW_CSS } from './toolview.css'
import { VAULT_CSS } from './vault.css'
import { WORKBENCH_CSS } from './workbench.css'
import { mountMuweaveStyleChunks, type MuweaveStyleChunk } from './mount'
export { MUWEAVE_STYLE_ATTR } from './mount'

export type { MuweaveStyleChunk }
export { mountMuweaveStyleChunks }

export const STYLE_CHUNKS = {
  tokens: TOKENS_CSS,
  base: BASE_CSS,
  shell: SHELL_CSS,
  theater: THEATER_CSS,
  agent: AGENT_CSS,
  spatial: SPATIAL_CSS,
  guided: GUIDED_CSS,
  charts: CHARTS_CSS,
  toolview: TOOLVIEW_CSS,
  vault: VAULT_CSS,
  drama: DRAMA_CSS,
  workbench: WORKBENCH_CSS,
  schedule: SCHEDULE_CSS,
  kit: KIT_CSS,
  canvas: CANVAS_CSS,
} as const

export const MUWEAVE_CORE_CSS = Object.values(STYLE_CHUNKS).join('\n')

export function mountMuweaveCoreStyles(): () => void {
  return mountMuweaveStyleChunks(Object.entries(STYLE_CHUNKS).map(([id, css]) => ({ id, css })))
}
