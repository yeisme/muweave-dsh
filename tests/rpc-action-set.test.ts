import { describe, expect, it } from 'vitest'
import { RPC_ACTIONS, RETIRED_RPC_ACTIONS, isMuweaveRpcAction } from '@yeisme/dsh-muweave-core'
import { CAPABILITY_RPC_ACTIONS } from '../packages/dsh-muweave-core/src/capability-protocol'
import { BOT_TASK_RPC_ACTIONS } from '../packages/dsh-muweave-core/src/bot-task/protocol'
describe('RPC action set', () => { it('matches protocol plus capability and bot actions without retired entries', () => { const all = [...RPC_ACTIONS, ...CAPABILITY_RPC_ACTIONS, ...BOT_TASK_RPC_ACTIONS]; expect(new Set(all).size).toBe(all.length); expect(RPC_ACTIONS).toContain('host.info'); for (const action of RETIRED_RPC_ACTIONS) expect(isMuweaveRpcAction(action)).toBe(false) }) })
