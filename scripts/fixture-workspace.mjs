/**
 * Demo workspace fixture (docs/design/desk-v4.md + v10 spatial-reference-canvas):
 * materializes a `.muweave/` bundle with 320+ synthetic Eikona visual candidates across
 * multiple aspect ratios, Auctra scenes, a Scaena storyboard & 4-axis asset table, and Pi
 * artifacts, using injected upstream payloads so no owner CLI ever runs.
 * Shared by the e2e runner and `scripts/make-demo-workspace.mjs`.
 */

import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { bindBundleRef, initBundle, putCasBlob, syncBundle } from '../packages/muweave-bundle/lib/index.js'

const ASPECT_PRESETS = [
  { label: '9:16', pngW: 144, pngH: 256, declW: 1152, declH: 2048 },
  { label: '3:4', pngW: 192, pngH: 256, declW: 1200, declH: 1600 },
  { label: '1:1', pngW: 224, pngH: 224, declW: 1024, declH: 1024 },
  { label: '4:3', pngW: 256, pngH: 192, declW: 1600, declH: 1200 },
  { label: '16:9', pngW: 256, pngH: 144, declW: 1920, declH: 1080 },
]

// Cinematic cool/neutral palettes (deliberately avoiding flat white or garish orange blocks)
const CINEMA_PALETTES = [
  { top: [26, 38, 62], bot: [46, 78, 108], accent: [120, 184, 214] },
  { top: [30, 52, 66], bot: [58, 102, 114], accent: [152, 212, 206] },
  { top: [44, 34, 68], bot: [84, 64, 116], accent: [176, 152, 214] },
  { top: [34, 48, 44], bot: [68, 98, 86], accent: [156, 198, 174] },
  { top: [48, 38, 52], bot: [96, 68, 88], accent: [198, 154, 178] },
  { top: [32, 36, 46], bot: [72, 80, 96], accent: [174, 184, 202] },
  { top: [22, 46, 58], bot: [40, 88, 110], accent: [110, 196, 224] },
  { top: [42, 42, 60], bot: [82, 86, 122], accent: [164, 172, 220] },
]

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length, false)
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false)
  return out
}

/**
 * Deterministic zero-network synthetic PNG generator.
 * Produces crisp gradient + subject-band RGBA PNGs whose IHDR aspect ratio matches declared WxH.
 */
export function makeSyntheticPng(width, height, seedIndex) {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width, false)
  ihdrView.setUint32(4, height, false)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const palette = CINEMA_PALETTES[seedIndex % CINEMA_PALETTES.length]
  const shift = ((seedIndex * 17) % 29) - 14
  const bandCenter = 0.25 + ((seedIndex * 37) % 50) / 100
  const stride = 1 + width * 4
  const raw = new Uint8Array(height * stride)

  const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0)

  for (let y = 0; y < height; y += 1) {
    const ty = height > 1 ? y / (height - 1) : 0
    const rowBase = y * stride
    raw[rowBase] = 0
    for (let x = 0; x < width; x += 1) {
      const tx = width > 1 ? x / (width - 1) : 0
      const mix = ty * 0.72 + tx * 0.28
      let r = palette.top[0] + (palette.bot[0] - palette.top[0]) * mix + shift
      let g = palette.top[1] + (palette.bot[1] - palette.top[1]) * mix + (shift >> 1)
      let b = palette.top[2] + (palette.bot[2] - palette.top[2]) * mix - (shift >> 1)

      // Subtle cinematic subject band so each frame is visually distinct in gallery and overview LOD
      const dx = tx - bandCenter
      const dy = ty - 0.48
      const dist = Math.hypot(dx * 1.4, dy)
      if (dist < 0.24) {
        const glow = (0.24 - dist) / 0.24
        r += (palette.accent[0] - r) * glow * 0.55
        g += (palette.accent[1] - g) * glow * 0.55
        b += (palette.accent[2] - b) * glow * 0.55
      }

      const px = rowBase + 1 + x * 4
      raw[px] = clampByte(r)
      raw[px + 1] = clampByte(g)
      raw[px + 2] = clampByte(b)
      raw[px + 3] = 255
    }
  }

  const idat = deflateSync(raw, { level: 1 })
  const chunks = [
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', new Uint8Array(0)),
  ]
  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const png = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    png.set(c, offset)
    offset += c.length
  }
  return png
}

export const DEFAULT_CONTINUITY_BIBLE = {
  projectTitle: '雨夜重逢 · 第一集',
  visualGrammar: {
    aspectRatio: '9:16',
    lensStyle: '35mm 电影感近景与 85mm 眼神特写交替',
    lightingRule: '雨夜冷靛环境光配合霓虹青色轮廓光',
    styleDirective: '写实国漫悬疑质感，人物服装褶皱与道具材质跨镜连贯',
  },
  colorPalette: [
    { name: '雨夜深靛', hex: '#1a263e' },
    { name: '霓虹冷青', hex: '#3a6672' },
    { name: '雾银高光', hex: '#aeb8ca' },
  ],
  characterAnchors: [
    {
      name: '林雾',
      roleRef: 'char:linwu',
      wardrobe: '炭灰长款双排扣风衣、微湿短发、领口银色暗扣',
      immutableTraits: '左耳小银钉、眼神克制警觉',
      negativeNotes: '禁止改变风衣颜色或丢失耳钉特征',
    },
    {
      name: '沈舟',
      roleRef: 'char:shenzhou',
      wardrobe: '深藏青高领针织衫、黑伞、左手旧铜壳怀表',
      immutableTraits: '右眉尾浅疤、修长骨节手指',
      negativeNotes: '禁止将铜壳怀表替换为现代腕表',
    },
    {
      name: '顾岚',
      roleRef: 'char:gulan',
      wardrobe: '深灰蓝工装围裙、金属细框放大镜、卷袖白衬衫',
      immutableTraits: '齐肩微卷发、指尖薄茧',
    },
  ],
  negativeGuardrails: ['禁止多指畸形', '禁止画面出现乱码文字或水印', '禁止跨镜画风漂移'],
  complianceDisclosure: '本片视觉与分镜素材由 MuWeave DSH 离线合成用于演示与验收。',
}

const CENSUS_GROUP_SPECS = [
  // Keep run_linwu_01 alphabetically first so art_linwu_front lands at index 0 in waterfall & radial center.
  { runId: 'run_linwu_01', role: 'character', label: '林雾定妆' },
  { runId: 'run_s02_shenzhou', role: 'character', label: '沈舟雨夜造型' },
  { runId: 'run_s03_crossroad', role: 'scene', label: '霓虹十字路口' },
  { runId: 'run_s04_clockshop', role: 'scene', label: '旧城钟表铺内景' },
  { runId: 'run_s05_watch', role: 'prop', label: '旧铜壳怀表特写' },
  { runId: 'run_s06_keyframe', role: 'keyframe', label: '第一场分镜氛围' },
  { runId: 'run_s07_palette', role: 'reference', label: '冷暖雨雾色板' },
  { runId: 'run_s08_gulan', role: 'character', label: '顾岚修表室定妆' },
]

const SCAENA_ASSETS = [
  { asset_ref: 'asset:char:linwu', kind: 'image', role: 'character', status: 'accepted', version_ref: 'asset:char:linwu:v1', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:char:shenzhou', kind: 'image', role: 'character', status: 'accepted', version_ref: 'asset:char:shenzhou:v2', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:char:gulan', kind: 'image', role: 'character', status: 'pending', version_ref: 'asset:char:gulan:v1', scaena_admission: 'admitted', subject_freeze: 'unfrozen', production_acceptance: 'pending', current_usability: 'blocked' },
  { asset_ref: 'asset:scene:neon_crossroad', kind: 'image', role: 'scene', status: 'accepted', version_ref: 'asset:scene:neon_crossroad:v3', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:scene:clockshop_interior', kind: 'image', role: 'scene', status: 'accepted', version_ref: 'asset:scene:clockshop_interior:v2', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:scene:clockshop_darkroom', kind: 'image', role: 'scene', status: 'pending', version_ref: 'asset:scene:clockshop_darkroom:v1', scaena_admission: 'pending', subject_freeze: 'unfrozen', production_acceptance: 'pending', current_usability: 'blocked' },
  { asset_ref: 'asset:prop:pocket_watch', kind: 'image', role: 'prop', status: 'accepted', version_ref: 'asset:prop:pocket_watch:v3', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:prop:black_umbrella', kind: 'image', role: 'prop', status: 'accepted', version_ref: 'asset:prop:black_umbrella:v1', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:prop:patrol_drone', kind: 'image', role: 'prop', status: 'pending', version_ref: 'asset:prop:patrol_drone:v1', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'pending', current_usability: 'blocked' },
  { asset_ref: 'asset:prop:brass_key', kind: 'image', role: 'prop', status: 'pending', version_ref: 'asset:prop:brass_key:v1', scaena_admission: 'pending', subject_freeze: 'unfrozen', production_acceptance: 'pending', current_usability: 'blocked' },
  { asset_ref: 'asset:scene:rain_alley', kind: 'image', role: 'scene', status: 'accepted', version_ref: 'asset:scene:rain_alley:v2', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:scene:subway_platform', kind: 'image', role: 'scene', status: 'pending', version_ref: 'asset:scene:subway_platform:v1', scaena_admission: 'admitted', subject_freeze: 'unfrozen', production_acceptance: 'pending', current_usability: 'blocked' },
  { asset_ref: 'asset:char:messenger', kind: 'image', role: 'character', status: 'pending', version_ref: 'asset:char:messenger:v1', scaena_admission: 'pending', subject_freeze: 'unfrozen', production_acceptance: 'pending', current_usability: 'blocked' },
  { asset_ref: 'asset:prop:old_ticket', kind: 'image', role: 'prop', status: 'accepted', version_ref: 'asset:prop:old_ticket:v2', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:scene:rooftop_tower', kind: 'image', role: 'scene', status: 'accepted', version_ref: 'asset:scene:rooftop_tower:v1', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'accepted', current_usability: 'ready' },
  { asset_ref: 'asset:prop:cipher_chip', kind: 'image', role: 'prop', status: 'pending', version_ref: 'asset:prop:cipher_chip:v1', scaena_admission: 'admitted', subject_freeze: 'frozen', production_acceptance: 'pending', current_usability: 'blocked' },
]

export async function prepareFixtureWorkspace({ dir, candidateCount = 320 } = {}) {
  const ws = dir ?? (await mkdtemp(path.join(os.tmpdir(), 'muweave-e2e-ws-')))
  if (dir) await mkdir(dir, { recursive: true })
  await mkdir(path.join(ws, '.auctra'), { recursive: true })
  await mkdir(path.join(ws, '.scaena'), { recursive: true })
  await writeFile(path.join(ws, '.scaena', 'project.json'), '{"id":"proj_rain_ep01"}\n')
  await mkdir(path.join(ws, '.pi', 'goals'), { recursive: true })
  await writeFile(
    path.join(ws, '.pi', 'goals', 'active_goal_ep01.md'),
    '# 第一集《雨夜街口》成片闭环\n- [x] 角色林雾三视图定妆\n- [ ] 第 1 场分镜拆解审阅\n',
  )
  await writeFile(path.join(ws, 'PLAN.md'), '# 连载拍摄计划\n- [x] 母版入库\n- [ ] 首集粗剪\n')

  await initBundle(ws, { projectId: 'proj_rain_ep01', title: '雨夜重逢 · 第一集' })
  // Bound so the host re-sync (after a shot-media link) recollects the storyboard through the fake scaena owner.
  await bindBundleRef(ws, 'scaena-breakdown', 'breakdown:ep01')

  // Materialize deterministic multi-aspect synthetic PNGs into CAS so putCasBlob populates
  // width, height, aspectRatio, and dominantTone across 320+ Eikona spatial census candidates.
  const totalCandidates = Math.max(2, Math.floor(candidateCount))
  const perGroup = Math.ceil(totalCandidates / CENSUS_GROUP_SPECS.length)

  const casBlobs = []
  for (let i = 0; i < totalCandidates; i += 1) {
    // Keep candidate #0 and #1 strictly 9:16 (1152x2048) to preserve existing Linwu fixtures.
    const preset = i < 2 ? ASPECT_PRESETS[0] : ASPECT_PRESETS[i % ASPECT_PRESETS.length]
    const pngBytes = makeSyntheticPng(preset.pngW, preset.pngH, i)
    const blobRef = await putCasBlob(ws, pngBytes, 'image/png', i === 0 ? 'primary' : 'candidate')
    casBlobs.push({ blobRef, preset })
  }

  const eikonaGroups = []
  let globalIdx = 0
  for (let g = 0; g < CENSUS_GROUP_SPECS.length && globalIdx < totalCandidates; g += 1) {
    const spec = CENSUS_GROUP_SPECS[g]
    const candidates = []
    for (let j = 0; j < perGroup && globalIdx < totalCandidates; j += 1) {
      const idx = globalIdx
      globalIdx += 1
      const { blobRef, preset } = casBlobs[idx]
      if (idx === 0) {
        candidates.push({
          artifact_id: 'art_linwu_front',
          handle: 'linwu-front-v1',
          uri: 'eikona://artifact/linwu-front-v1',
          role: 'primary',
          prompt_excerpt: '林雾霓虹雨夜正面定妆 1152x2048',
          overall_score: 0.94,
          width: 1152,
          height: 2048,
          model_ref: 'openai/gpt-image-2.5-sunburst',
          sha256: blobRef.blobDigest,
          mime_type: 'image/png',
        })
      } else if (idx === 1) {
        candidates.push({
          artifact_id: 'art_linwu_side',
          handle: 'linwu-side-v1',
          uri: 'eikona://artifact/linwu-side-v1',
          role: 'variant',
          prompt_excerpt: '林雾侧面轮廓光定妆 1152x2048',
          overall_score: 0.91,
          width: 1152,
          height: 2048,
          model_ref: 'openai/gpt-image-2.5-sunburst',
          sha256: blobRef.blobDigest,
          mime_type: 'image/png',
        })
      } else {
        const serial = String(idx + 1).padStart(3, '0')
        const artifactId = `art_${spec.runId.replace(/^run_/, '')}_${serial}`
        const handle = `h_${spec.runId.replace(/^run_/, '')}_${serial}`
        const score = Number((0.74 + ((idx * 13) % 23) * 0.01).toFixed(2))
        candidates.push({
          artifact_id: artifactId,
          handle,
          uri: `eikona://artifact/${handle}`,
          role: spec.role,
          prompt_excerpt: `${spec.label} 候选 #${serial} (${preset.label})`,
          overall_score: score,
          width: preset.declW,
          height: preset.declH,
          model_ref: 'openai/gpt-image-2.5-sunburst',
          sha256: blobRef.blobDigest,
          mime_type: 'image/png',
        })
      }
    }
    eikonaGroups.push({
      ok: true,
      schema_version: 'eikona.review_packet.v1',
      run_id: spec.runId,
      review_state: g % 3 === 0 ? 'waiting_review' : 'ready',
      candidates,
    })
  }

  await syncBundle({
    workspaceDir: ws,
    runner: async () => ({ exitCode: 0, stdout: '{}', stderr: '' }),
    upstreamPayloads: {
      eikona: [
        ...eikonaGroups,
        {
          spec_version: '1.0',
          command: 'eikona.library.handoff',
          status: 'ready',
          facts: {
            collection_uri: 'eikona://asset-collections/project/proj_rain_ep01/linwu/v1',
            collection_digest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            binding_snapshot_id: 'bind_linwu_v1',
            binding_snapshot_digest: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            representation_count: 3,
          },
        },
      ],
      auctra: [
        {
          kind: 'auctra.screenplay.room.v1',
          project_ref: 'owner:auctra:rain_ep01',
          title: '雨夜重逢 · 双时间轴',
          revision: '4',
          scenes: [
            { scene_ref: 'scene:ep01:s01', order: 1, title: '霓虹街口重逢' },
            { scene_ref: 'scene:ep01:s02', order: 2, title: '午夜旧城钟表铺' },
          ],
          story_time_anchors: [
            { scene_ref: 'scene:ep01:s01', label: '第 1 夜 23:15' },
            { scene_ref: 'scene:ep01:s02', label: '第 1 夜 23:32' },
          ],
        },
        {
          kind: 'auctra.scene_card.v1',
          scene_ref: 'scene:ep01:s01',
          heading: '外景 霓虹街口 - 夜',
          revision: '2',
          goal: '林雾试探沈舟手中的旧怀表来源',
          obstacle: '巡逻无人机扫街逼近',
          stakes: '地下联络点暴露',
          turn: '沈舟翻转怀表露出暗格芯片',
          characters: ['char:linwu', 'char:shenzhou'],
        },
        {
          kind: 'auctra.candidate_diff.v1',
          candidate_id: 'cand_ep01_s01',
          scene_ref: 'scene:ep01:s01',
          base_revision: 1,
          canonical_revision: 2,
          stale: true,
          canonical_excerpt: '沈舟沉默地收起雨伞。',
          candidate_excerpt: '沈舟压低伞沿，将旧怀表推过积水反光的桌面。',
        },
      ],
      scaena: [
        {
          schema_version: 'scaena.storyboard_table_view.v1alpha1',
          breakdown_ref: 'breakdown:ep01',
          episode_ref: 'episode:01',
          rows: [
            {
              scene_ref: 'scene:ep01:s01',
              shot_ref: 'shot:ep01:s01:01',
              order: 1,
              planned_duration_micros: 3500000,
              cells: { camera: '9:16 竖屏特写推镜', focus: '旧怀表反光', asset: 'asset:char:linwu' },
              restricted_fields: ['dialogue_raw'],
            },
            {
              scene_ref: 'scene:ep01:s01',
              shot_ref: 'shot:ep01:s01:02',
              order: 2,
              planned_duration_micros: 3000000,
              cells: { camera: '9:16 中景跟拍', focus: '黑伞人群穿梭', asset: 'asset:char:shenzhou' },
              restricted_fields: ['dialogue_raw'],
            },
            {
              scene_ref: 'scene:ep01:s02',
              shot_ref: 'shot:ep01:s02:01',
              order: 3,
              planned_duration_micros: 4000000,
              cells: { camera: '9:16 过肩构图', focus: '钟表铺暗室门缝', asset: 'asset:scene:clockshop_darkroom' },
              restricted_fields: ['dialogue_raw'],
            },
          ],
        },
        {
          schema_version: 'scaena.asset.list_page.v0.1',
          total_count: SCAENA_ASSETS.length,
          assets: SCAENA_ASSETS,
        },
      ],
      dshArtifacts: [
        {
          artifactId: 'ptc_hook_01',
          toolName: 'muweave_bundle_overview',
          title: '首集前三秒钩子与母版核对',
          status: 'completed',
          sceneRef: 'scene:ep01:s01',
          summary: { checkedAssets: SCAENA_ASSETS.length, candidateCount: totalCandidates, ready: true },
        },
      ],
    },
  })

  return ws
}
