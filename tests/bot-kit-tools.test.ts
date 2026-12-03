import { describe, expect, it } from 'vitest'
import { createBotToolDefinitions, registerBotTools } from '../packages/dsh-muweave-kit/src/bot-tools'

type Tool = ReturnType<typeof createBotToolDefinitions>[number]

function toolsByName(): Map<string, Tool> {
  const registered = new Map<string, Tool>()
  registerBotTools({
    register(def) {
      const tool = def as Tool
      registered.set(tool.name, tool)
      return () => registered.delete(tool.name)
    },
  })
  return registered
}

function response(data: unknown): Response {
  return new Response(JSON.stringify({ ok: true, generation: 0, data }), {
    headers: { 'content-type': 'application/json' },
  })
}

describe('MuWeave kit bot tools', () => {
  it('registers the eight narrow bot tools by their public names', () => {
    expect([...toolsByName().keys()]).toEqual([
      'muweave_bot_roster',
      'muweave_task_delegate',
      'muweave_task_status',
      'muweave_task_trace',
      'muweave_workspace_snapshot',
      'muweave_batch_query',
      'muweave_task_handoff',
      'muweave_memory_read',
    ])
  })

  it('rejects missing required input fields through every zod schema', () => {
    for (const tool of toolsByName().values()) {
      expect((tool as Tool & { inputSchema: { safeParse(value: unknown): { success: boolean } } }).inputSchema.safeParse({}).success).toBe(false)
    }
  })

  it('returns BOT_DELEGATION_FORBIDDEN when a worker session tries to delegate', async () => {
    const tool = toolsByName().get('muweave_task_delegate')!
    const calls: string[] = []
    const result = await tool.execute({
      workspaceId: 'ws_test', goal: 'make a shot', assignedToBotId: 'worker', idempotencyKey: 'delegate-1',
    }, {
      sessionRef: 'session-worker',
      fetch: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { action: string }
        calls.push(body.action)
        return response({ bot: { botId: 'worker', role: 'worker', state: 'active' } })
      },
    })
    expect(result).toMatchObject({ ok: false, code: 'BOT_DELEGATION_FORBIDDEN' })
    expect(calls).toEqual(['bot.session.get'])
  })

  it('looks up a manager session before sending task.delegate over RPC', async () => {
    const tool = toolsByName().get('muweave_task_delegate')!
    const calls: string[] = []
    const result = await tool.execute({
      workspaceId: 'ws_test', goal: 'make a shot', assignedToBotId: 'worker', idempotencyKey: 'delegate-2',
    }, {
      sessionRef: 'session-manager',
      fetch: async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { action: string; payload: Record<string, unknown> }
        calls.push(body.action)
        if (body.action === 'bot.session.get') return response({ bot: { botId: 'manager', role: 'manager', state: 'active' } })
        return response({ task: { taskId: 'task_1', status: 'assigned', attention: 'needs_assignment' } })
      },
    })
    expect(result).toMatchObject({ ok: true, taskRef: 'task_1', status: 'assigned' })
    expect(calls).toEqual(['bot.session.get', 'task.delegate'])
  })

  it('redacts absolute paths from task and trace projections', async () => {
    const tools = toolsByName()
    const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { action: string }
      if (body.action === 'task.get') return response({ task: { taskId: 'task_1', status: 'running', summary: '/home/alice/private/prompt.txt' } })
      return response({ task: { taskId: 'task_1', status: 'running', summary: 'ok' }, jobs: [{ jobId: 'job_1' }], events: [{ summary: '/tmp/raw-event.txt' }] })
    }
    const status = await tools.get('muweave_task_status')!.execute({ taskId: 'task_1' }, { fetch })
    const trace = await tools.get('muweave_task_trace')!.execute({ taskId: 'task_1' }, { fetch })
    expect(JSON.stringify(status)).not.toContain('/home/alice')
    expect(JSON.stringify(trace)).not.toContain('/tmp/raw-event')
  })

  it('supports snapshot, batch_query, task_handoff, and memory_read with strict redaction and allowlist checks', async () => {
    const tools = toolsByName()
    const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { action: string }
      if (body.action === 'agent.snapshot') {
        return response({
          view: 'production',
          outline: '@1 scene /Users/alice/secret.txt sk-1234567890abcdef',
          refs: { '@1': { ref: '@1', kind: 'scene', label: 'scene /home/bob/x' } },
          counts: { scenes: 1 },
          truncated: false,
        })
      }
      if (body.action === 'agent.batch_query') {
        return response({
          results: [{ index: 0, action: 'bot.roster', ok: true, data: { note: 'Bearer abcdef12345678' } }],
          succeededCount: 1,
          failedCount: 0,
        })
      }
      if (body.action === 'task.handoff') {
        return response({
          task: { taskId: 'task_9', status: 'assigned', summary: 'handed off' },
          handoffBrief: {
            schema: 'muweave.handoff-brief.v1',
            taskId: 'task_9',
            fromBotId: 'worker-a',
            toBotId: 'worker-b',
            summary: 'ok /tmp/secret.json',
            promptExcerpt: 'must-strip',
          },
        })
      }
      if (body.action === 'memory.list') {
        return response({ entries: [{ memoryId: 'mem_1', content: 'pref /Users/alice/path sk-secretkeyvalue' }] })
      }
      if (body.action === 'learnings.list') {
        return response({ learnings: [{ learningId: 'learn_1', title: 'recipe', promptExcerpt: 'drop' }] })
      }
      return response({})
    }

    const snap = await tools.get('muweave_workspace_snapshot')!.execute({ view: 'production' }, { fetch })
    expect(snap).toMatchObject({ ok: true, view: 'production' })
    expect(JSON.stringify(snap)).not.toContain('/Users/alice')
    expect(JSON.stringify(snap)).not.toContain('sk-1234567890')

    const batchOver = await tools.get('muweave_batch_query')!.execute({
      calls: Array.from({ length: 9 }, () => ({ action: 'bot.roster' })),
    }, { fetch })
    expect(batchOver).toMatchObject({ ok: false, code: 'muweave/batch_limit_exceeded' })

    const batchBlocked = await tools.get('muweave_batch_query')!.execute({
      calls: [{ action: 'job.approve' }],
    }, { fetch })
    expect(batchBlocked).toMatchObject({ ok: false, code: 'muweave/batch_action_not_allowlisted' })

    const batchOk = await tools.get('muweave_batch_query')!.execute({
      calls: [{ action: 'bot.roster' }],
    }, { fetch })
    expect(batchOk).toMatchObject({ ok: true, counts: { succeeded: 1, failed: 0 } })
    expect(JSON.stringify(batchOk)).not.toContain('Bearer abcdef12345678')

    const handoff = await tools.get('muweave_task_handoff')!.execute({
      taskId: 'task_9', toBotId: 'worker-b', summary: 'next step',
    }, { fetch })
    expect(handoff).toMatchObject({ ok: true, taskRef: 'task_9' })
    expect(JSON.stringify(handoff)).not.toContain('/tmp/secret.json')
    expect(JSON.stringify(handoff)).not.toContain('promptExcerpt')

    const mem = await tools.get('muweave_memory_read')!.execute({ scope: 'both' }, { fetch })
    expect(mem).toMatchObject({ ok: true, counts: { entries: 1, learnings: 1 } })
    expect(JSON.stringify(mem)).not.toContain('/Users/alice')
    expect(JSON.stringify(mem)).not.toContain('sk-secretkeyvalue')
    expect(JSON.stringify(mem)).not.toContain('promptExcerpt')
  })
})
