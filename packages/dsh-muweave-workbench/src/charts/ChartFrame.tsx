import type { ReactNode } from 'react'
import { Icon, StatusTag } from '@yeisme/dsh-muweave-core/client'
import type { ChartAnomaly, ChartModel, GuidedCta } from '@yeisme/dsh-muweave-core/projections'

function statusBadgeLabel(status: ChartModel['status'], isEn: boolean): string {
  if (status === 'ready') return isEn ? 'Ready' : '就绪'
  if (status === 'partial') return isEn ? 'Partial' : '部分数据'
  return isEn ? 'Empty' : '待采集'
}

function statusBadgeTone(status: ChartModel['status']): 'ok' | 'warn' | 'na' {
  if (status === 'ready') return 'ok'
  if (status === 'partial') return 'warn'
  return 'na'
}

export interface ChartFrameProps {
  model: ChartModel<unknown>
  title: string
  subtitle?: string
  lang?: string
  headerExtra?: ReactNode
  notice?: ReactNode
  floatingBar?: ReactNode
  selectedAnomalyId?: string
  onLocateAnomaly?: (anomaly: ChartAnomaly) => void
  onStageAnomaly?: (anomaly: ChartAnomaly) => void
  onEmptyCta?: (cta: GuidedCta) => void
  emptyCtaLabel?: string
  children: ReactNode
}

export function ChartFrame({
  model,
  title,
  subtitle,
  lang = 'zh',
  headerExtra,
  notice,
  floatingBar,
  selectedAnomalyId,
  onLocateAnomaly,
  onStageAnomaly,
  onEmptyCta,
  emptyCtaLabel,
  children,
}: ChartFrameProps) {
  const isEn = lang === 'en'
  const blockingCount = model.anomalies.filter((a) => a.severity === 'blocking').length
  const warningCount = model.anomalies.filter((a) => a.severity === 'warning').length
  const gapTotal = model.gaps.reduce((acc, g) => acc + (Number.isFinite(g.count) ? g.count : 0), 0)

  return (
    <section
      className="mw-ch-card"
      data-chart-id={model.id}
      data-chart-status={model.status}
      aria-label={title}
    >
      <header className="mw-ch-head">
        <div className="mw-ch-title-group">
          <h3 className="mw-ch-title">{title}</h3>
          {subtitle ? <p className="mw-ch-subtitle">{subtitle}</p> : null}
        </div>
        <div className="mw-ch-badges">
          {headerExtra}
          <span className="mw-ch-badge" data-tone={statusBadgeTone(model.status)} data-chart-status-badge={model.id}>
            {statusBadgeLabel(model.status, isEn)}
          </span>
          {blockingCount > 0 ? (
            <span className="mw-ch-badge" data-tone="bad">
              {isEn ? `${blockingCount} blocking` : `${blockingCount} 阻塞`}
            </span>
          ) : null}
          {warningCount > 0 ? (
            <span className="mw-ch-badge" data-tone="warn">
              {isEn ? `${warningCount} warnings` : `${warningCount} 警告`}
            </span>
          ) : null}
          {gapTotal > 0 ? (
            <span className="mw-ch-badge" data-tone="na" data-measured="unknown">
              {isEn ? `${gapTotal} gaps` : `${gapTotal} 项缺口`}
            </span>
          ) : null}
        </div>
      </header>

      {notice}

      {model.status === 'empty' ? (
        <div className="mw-ch-empty" data-chart-empty={model.id} data-measured="unknown">
          <Icon name="inbox" />
          <p>{model.empty?.guidance ?? (isEn ? 'No data yet.' : '暂无数据。')}</p>
          {model.empty?.cta && onEmptyCta ? (
            <button
              type="button"
              className="mw-dsh-btn"
              data-variant="quiet"
              data-size="sm"
              data-chart-empty-cta={model.id}
              onClick={() => onEmptyCta(model.empty!.cta!)}
            >
              {emptyCtaLabel ?? (isEn ? 'Open' : '前往处理')}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="mw-ch-svg-wrap">{children}</div>
          {floatingBar}
        </>
      )}

      {model.anomalies.length > 0 ? (
        <ul className="mw-ch-anomalies" aria-label={isEn ? 'Anomalies' : '异常项'}>
          {model.anomalies.map((anomaly) => {
            const selected = selectedAnomalyId === anomaly.id
            return (
              <li
                key={anomaly.id}
                className="mw-ch-anomaly-row"
                data-chart-anomaly={anomaly.id}
                data-selected={selected ? 'true' : 'false'}
              >
                <StatusTag
                  status={anomaly.severity === 'blocking' ? 'blocked' : anomaly.severity === 'warning' ? 'warning' : 'info'}
                  lang={lang}
                  label={anomaly.severity === 'blocking' ? (isEn ? 'Block' : '阻塞') : anomaly.severity === 'warning' ? (isEn ? 'Warn' : '警告') : isEn ? 'Info' : '提示'}
                />
                <span className="mw-ch-anomaly-msg">{anomaly.message}</span>
                <div className="mw-ch-anomaly-actions">
                  {onLocateAnomaly ? (
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="ghost"
                      data-size="sm"
                      data-chart-anomaly-locate={anomaly.id}
                      onClick={() => onLocateAnomaly(anomaly)}
                    >
                      {isEn ? 'Locate' : '定位'}
                    </button>
                  ) : null}
                  {onStageAnomaly ? (
                    <button
                      type="button"
                      className="mw-dsh-btn"
                      data-variant="ghost"
                      data-size="sm"
                      data-icon="true"
                      data-chart-anomaly-stage={anomaly.id}
                      aria-label={isEn ? 'Stage to assistant (@)' : '@ 发给助手'}
                      title={isEn ? 'Stage to assistant (@)' : '@ 发给助手'}
                      onClick={() => onStageAnomaly(anomaly)}
                    >
                      <Icon name="at" />
                    </button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
