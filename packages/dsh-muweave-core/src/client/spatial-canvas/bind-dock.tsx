import { useState } from 'react'
import type { MuweaveTranslator } from '../i18n'
import { Icon, IconButton } from '../ui'
import type { SpatialBindDropTarget } from './types'

export interface BindTargetDockProps {
  visible: boolean
  dragCount: number
  targets: readonly SpatialBindDropTarget[]
  hoveredTargetId: string | null
  t: MuweaveTranslator
  onSelectTarget: (target: SpatialBindDropTarget, role?: string) => void
}

function groupLabel(group: SpatialBindDropTarget['group'], isEn: boolean): string {
  switch (group) {
    case 'character':
      return isEn ? 'Character' : '角色母版'
    case 'scene':
      return isEn ? 'Scene' : '场次'
    case 'shot':
      return isEn ? 'Shot' : '镜头'
    case 'compare':
      return isEn ? 'Compare' : '对比台'
    case 'agent':
      return isEn ? 'Agent' : '@ 助手'
  }
}

/**
 * Floating Bind Target Dock revealed above the Floating Agent safe zone whenever 1+ selected
 * cards are dragged (>6px). Drop slots expose `data-bind-target-id` for pointer hit-testing and
 * are also keyboard-activatable buttons.
 */
export function BindTargetDock({
  visible,
  dragCount,
  targets,
  hoveredTargetId,
  t,
  onSelectTarget,
}: BindTargetDockProps) {
  if (!visible || targets.length === 0) return null
  const isEn = t('langCode') === 'en'

  return (
    <div
      className="mw-sc-bind-dock"
      data-spatial-bind-dock="true"
      data-drag-count={dragCount}
      role="region"
      aria-label={isEn ? 'Bind target dock' : '拖拽绑定目标栏'}
    >
      <span className="mw-sc-dock-hint">
        {isEn ? `Drop ${dragCount} selected onto:` : `拖入以绑定已选 ${dragCount} 项：`}
      </span>
      <div className="mw-sc-dock-slots">
        {targets.map((target) => {
          const disabled = target.maxItems !== undefined && dragCount > target.maxItems
          const hovered = hoveredTargetId === target.id && !disabled
          const defaultRole = target.acceptRoles?.[0]
          return (
            <button
              key={target.id}
              type="button"
              className="mw-sc-dock-slot"
              data-bind-target-id={target.id}
              data-bind-group={target.group}
              data-drop-hover={hovered ? 'true' : undefined}
              disabled={disabled}
              onClick={() => onSelectTarget(target, defaultRole)}
            >
              <span className="mw-sc-dock-group">{groupLabel(target.group, isEn)}</span>
              <span className="mw-sc-dock-label">{target.label}</span>
              {target.subtitle ? <span className="mw-sc-dock-sub">{target.subtitle}</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export interface SpatialSelectionBarProps {
  selectedCount: number
  targets: readonly SpatialBindDropTarget[]
  canCompare: boolean
  t: MuweaveTranslator
  onCopyAgentLinks: (mode: 'structured' | 'uri_only') => void
  onStageToAgent: () => void
  onOpenCompare?: () => void
  onBatchEstimate?: () => void
  onBindTarget: (target: SpatialBindDropTarget, role?: string) => void
  onFocusSelection: () => void
  onClearSelection: () => void
}

/**
 * Multi-select floating action bar providing full keyboard & click parity for Copy Agent Links
 * (`structured` + `uri_only`), `@` staging, 2-up/4-up compare, batch estimate, `mod+0` fly-to, and Bind Targets.
 */
export function SpatialSelectionBar({
  selectedCount,
  targets,
  canCompare,
  t,
  onCopyAgentLinks,
  onStageToAgent,
  onOpenCompare,
  onBatchEstimate,
  onBindTarget,
  onFocusSelection,
  onClearSelection,
}: SpatialSelectionBarProps) {
  const [bindMenuOpen, setBindMenuOpen] = useState(false)
  if (selectedCount === 0) return null
  const isEn = t('langCode') === 'en'

  return (
    <div
      className="mw-sc-selection-bar"
      data-spatial-selection-bar="true"
      role="toolbar"
      aria-label={isEn ? 'Selection actions' : '多选操作栏'}
    >
      <span className="mw-sc-sel-count" data-selected-count={selectedCount}>
        {isEn ? `${selectedCount} selected` : `已选 ${selectedCount} 项`}
      </span>

      <button
        type="button"
        className="mw-dsh-btn"
        data-size="sm"
        data-spatial-action="copy-agent-links"
        onClick={() => onCopyAgentLinks('structured')}
      >
        <Icon name="copy" />
        <span>{isEn ? 'Copy link for agents' : '复制 Agent 链接'}</span>
      </button>

      <button
        type="button"
        className="mw-dsh-btn"
        data-variant="ghost"
        data-size="sm"
        data-spatial-action="copy-agent-uris"
        onClick={() => onCopyAgentLinks('uri_only')}
      >
        <Icon name="link" />
        <span>{isEn ? 'URI only' : '仅 URI'}</span>
      </button>

      <button
        type="button"
        className="mw-dsh-btn"
        data-variant="ghost"
        data-size="sm"
        data-spatial-action="stage-agent"
        onClick={onStageToAgent}
      >
        <Icon name="at" />
        <span>{isEn ? '@ Stage' : '@ 注入助手'}</span>
      </button>

      {canCompare && onOpenCompare ? (
        <button
          type="button"
          className="mw-dsh-btn"
          data-variant="ghost"
          data-size="sm"
          data-spatial-action="open-compare"
          onClick={onOpenCompare}
        >
          <Icon name="splitH" />
          <span>{selectedCount <= 2 ? (isEn ? '2-up Compare' : '2-up 对比') : (isEn ? '4-up Compare' : '4-up 对比')}</span>
        </button>
      ) : null}

      {onBatchEstimate ? (
        <button
          type="button"
          className="mw-dsh-btn"
          data-variant="ghost"
          data-size="sm"
          data-spatial-action="batch-estimate"
          onClick={onBatchEstimate}
        >
          <Icon name="spark" />
          <span>{isEn ? 'Batch estimate' : '批量重绘估价'}</span>
        </button>
      ) : null}

      {targets.length > 0 ? (
        <div className="mw-sc-bind-pop">
          <button
            type="button"
            className="mw-dsh-btn"
            data-variant="ghost"
            data-size="sm"
            data-spatial-action="toggle-bind-menu"
            aria-expanded={bindMenuOpen}
            aria-haspopup="menu"
            onClick={() => setBindMenuOpen((v) => !v)}
          >
            <Icon name="pin" />
            <span>{isEn ? 'Bind to…' : '绑定到…'}</span>
          </button>
          {bindMenuOpen ? (
            <div className="mw-sc-bind-menu" role="menu" data-spatial-bind-menu="true">
              {targets.map((target) => {
                const disabled = target.maxItems !== undefined && selectedCount > target.maxItems
                return (
                  <button
                    key={target.id}
                    type="button"
                    role="menuitem"
                    className="mw-sc-bind-menu-item"
                    data-bind-menu-target={target.id}
                    disabled={disabled}
                    onClick={() => {
                      setBindMenuOpen(false)
                      onBindTarget(target, target.acceptRoles?.[0])
                    }}
                  >
                    <span className="mw-sc-dock-group">{groupLabel(target.group, isEn)}</span>
                    <span>{target.label}</span>
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      <IconButton
        icon="search"
        size="sm"
        label={isEn ? 'Focus selection (⌘0)' : '聚焦选中项 (⌘0)'}
        onClick={onFocusSelection}
        data-spatial-action="focus-selection"
      />

      <IconButton
        icon="close"
        size="sm"
        label={isEn ? 'Clear selection' : '取消选择'}
        onClick={onClearSelection}
        data-spatial-action="clear-selection"
      />
    </div>
  )
}
