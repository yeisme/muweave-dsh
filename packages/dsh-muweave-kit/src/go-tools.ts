import { GO_KERNEL_MCP_TOOLS, type CreatorHostService } from '@yeisme/dsh-muweave-core'
import { MUWEAVE_TOOL_NAMES, TOOL_DEFINITION_MAP } from '@yeisme/dsh-muweave-core/tools'

const GATE_NOTICE = ' Cannot bypass Dual Hard Gates (waiting_bible_lock / waiting_spend_approval); approval requires human UI action.'

export function registerGoKernelTools(
  toolsSvc: { register(def: Record<string, unknown>): () => void },
  service: CreatorHostService,
  effect?: (fn: () => () => void, label?: string) => void,
): void {
  const mount = (label: string, def: Record<string, unknown>) => {
    if (effect) effect(() => toolsSvc.register(def), label)
    else toolsSvc.register(def)
  }

  for (const tool of GO_KERNEL_MCP_TOOLS) {
    const shared = TOOL_DEFINITION_MAP.get(tool.name)
    mount(`muweave-kit: go-tool ${tool.name}`, {
      name: tool.name,
      description: `${tool.description}${GATE_NOTICE}`,
      parameters: tool.inputSchema,
      output: {
        schema: { type: 'object' },
        render: (v: unknown) => JSON.stringify(v),
        ...(shared ? { presentationMeta: shared.output.presentationMeta } : {}),
      },
      async execute(args: Record<string, unknown> = {}) {
        const res = await service.handleRpcAction('go.mcp.call', {
          name: tool.name,
          arguments: args ?? {},
        })
        if (!res.ok) {
          return { ok: false, code: res.error.code, message: res.error.message, details: res.error.details }
        }
        const data = res.data as { data?: unknown; isError?: boolean; studioDeepLink?: string }
        const body = typeof data.data === 'object' && data.data !== null && !Array.isArray(data.data)
          ? { ok: !data.isError, ...(data.data as Record<string, unknown>), ...(data.studioDeepLink ? { studioDeepLink: data.studioDeepLink } : {}) }
          : { ok: !data.isError, result: data.data, ...(data.studioDeepLink ? { studioDeepLink: data.studioDeepLink } : {}) }
        return body
      },
    })
  }

  const producerShared = TOOL_DEFINITION_MAP.get(MUWEAVE_TOOL_NAMES.producerAsk)
  mount(`muweave-kit: go-tool ${MUWEAVE_TOOL_NAMES.producerAsk}`, {
    name: MUWEAVE_TOOL_NAMES.producerAsk,
    description:
      'Delegate a question or workflow turn to the local Go hybrid Producer Agent (/api/v1/assistant/sessions/*/turns) and return sanitized internal trace steps and Studio pending actions.' +
      GATE_NOTICE,
    parameters: producerShared?.parameters ?? {
      type: 'object',
      properties: {
        message: { type: 'string' },
        sessionId: { type: 'string' },
        route: { type: 'string' },
        selectedRefs: { type: 'array', items: { type: 'string' } },
        idempotencyKey: { type: 'string' },
      },
      required: ['message'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (v: unknown) => JSON.stringify(v),
      ...(producerShared ? { presentationMeta: producerShared.output.presentationMeta } : {}),
    },
    async execute(args: { message: string; sessionId?: string; route?: string; selectedRefs?: string[]; idempotencyKey?: string }) {
      const res = await service.handleRpcAction('closure.assistant.turn', {
        message: args?.message,
        ...(args?.sessionId ? { sessionId: args.sessionId } : {}),
        ...(args?.route ? { route: args.route } : {}),
        ...(Array.isArray(args?.selectedRefs) ? { selectedRefs: args.selectedRefs } : {}),
        ...(args?.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
      })
      if (!res.ok) {
        return {
          ok: false,
          code: res.error.code,
          message: res.error.message,
          ...(res.error.details ? { details: res.error.details } : {}),
        }
      }
      const data = res.data as {
        sessionId?: string
        studioBaseUrl?: string
        turn?: {
          id?: string
          content?: string
          status?: string
          trace?: unknown[]
          pending_actions?: unknown[]
          safe_refs?: string[]
        }
      }
      return {
        ok: true,
        sessionId: data.sessionId,
        turnId: data.turn?.id,
        reply: data.turn?.content ?? '',
        status: data.turn?.status ?? 'done',
        internal_trace: data.turn?.trace ?? [],
        pending_actions: data.turn?.pending_actions ?? [],
        safe_refs: data.turn?.safe_refs ?? [],
        studioBaseUrl: data.studioBaseUrl,
      }
    },
  })
}
