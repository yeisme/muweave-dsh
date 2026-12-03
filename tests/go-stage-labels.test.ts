import { describe, expect, it } from 'vitest'
import * as kernel from '@yeisme/dsh-muweave-core'
import {
  buildStudioDeepLink, formatLocalStageLabel, LOCAL_PRODUCTION_STEPS, LOCAL_STAGE_LABELS, LOCAL_STAGE_LABELS_EN,
  recommendedWorkshopRouteForStage, resolveProductionStepIndex, statusLabel, statusTone,
} from '@yeisme/dsh-muweave-core/client'

describe('local Go production stages', () => {
  it.each([
    ['intake', '立项拆解', 'Intake', 0, 'analysis'],
    ['script_breakdown', '剧本拆镜', 'Breakdown', 0, 'script'],
    ['breakdown', '剧本拆镜', 'Breakdown', 0, 'script'],
    ['bible_lock', '圣经锁定', 'Bible Lock', 0, 'storyboard'],
    ['waiting_bible_lock', '待圣经锁定', 'Needs Bible Lock', 0, 'storyboard'],
    ['spend_approval', '预算批复', 'Spend Approval', 1, 'storyboard'],
    ['waiting_spend_approval', '待预算批复', 'Needs Spend Approval', 1, 'storyboard'],
    ['camera_video', '分镜成片', 'Shot Generation', 2, 'storyboard'],
    ['generation', '分镜成片', 'Shot Generation', 2, 'storyboard'],
    ['frames_qa', '抽帧审计', 'Frame QA', 2, 'storyboard'],
    ['ready', '就绪', 'Ready', 2, 'storyboard'],
    ['review', '逐镜审片', 'Shot Review', 3, 'storyboard'],
    ['animatic', '动态预演', 'Animatic', 4, 'storyboard'],
    ['export', '交付导出', 'Export', 5, 'storyboard'],
    ['exported', '已导出', 'Exported', 6, 'storyboard'],
    ['completed', '已完成', 'Completed', 6, 'storyboard'],
  ] as const)('%s maps to localized labels, step and workshop', (key, zh, en, index, app) => {
    const stage = ' ' + key.toUpperCase() + ' '
    expect([LOCAL_STAGE_LABELS[key], LOCAL_STAGE_LABELS_EN[key]]).toEqual([zh, en])
    expect([formatLocalStageLabel(stage), formatLocalStageLabel(stage, 'fallback', 'en')]).toEqual([zh, en])
    expect(resolveProductionStepIndex(stage)).toBe(index)
    expect(recommendedWorkshopRouteForStage(stage)).toBe(app)
    if (key.startsWith('waiting_')) {
      expect([statusTone(key), statusLabel(key, 'zh'), statusLabel(key, 'en')]).toEqual(['bad', zh, en])
    }
  })

  it('shares all six steps and Studio destinations through both entry points', () => {
    expect(kernel.LOCAL_PRODUCTION_STEPS).toBe(LOCAL_PRODUCTION_STEPS)
    expect(LOCAL_PRODUCTION_STEPS.map((step) => step.id)).toEqual(['bible_lock', 'spend_approval', 'camera_video', 'review', 'animatic', 'export'])
    for (const step of LOCAL_PRODUCTION_STEPS) {
      expect(buildStudioDeepLink({ app: step.studioApp, view: step.studioView })).toBe(
        'http://127.0.0.1:4196/' + step.href + (step.id === 'spend_approval' ? '?view=cost' : ''),
      )
      expect([step.label, step.labelEn]).toEqual([LOCAL_STAGE_LABELS[step.id], LOCAL_STAGE_LABELS_EN[step.id]])
    }
  })

  it.each([null, undefined, '', 'new_stage_2', '__proto__', 'constructor'])('handles unknown or missing stages (%s)', (stage) => {
    expect(formatLocalStageLabel(stage, 'new_stage_2')).toBe('制作中')
    expect(formatLocalStageLabel(stage, undefined, 'en')).toBe('In production')
    expect(formatLocalStageLabel(stage, '等待同步')).toBe('等待同步')
    expect(resolveProductionStepIndex(stage)).toBe(2)
    expect(recommendedWorkshopRouteForStage(stage)).toBe('storyboard')
  })
})
