// @ts-nocheck
export { createHostInfoResult } from './host-info'

export const HOST_HANDLER_PREFIXES = {
  bundle: ['workspace.', 'bundle.', 'media.'],
  project: ['project.'],
  eikona: ['eikona.'],
  script: ['auctra.'],
  drama: ['drama.', 'project.bible.'],
  jobs: ['cli.', 'timing.', 'operation.'],
  schedule: ['schedule.'],
  canvas: ['canvas.'],
  tabs: ['workspace.tabs.'],
  bot: ['bot.', 'bot.session.', 'task.', 'event.'],
  vault: ['vault.'],
  charts: ['charts.'],
  agentContext: ['agent.', 'memory.', 'learnings.'],
  closure: ['closure.', 'go.mcp.'],
  hostInfo: ['host.info'],
} as const
