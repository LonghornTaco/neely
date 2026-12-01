import { useEffect, useRef, useState } from 'react'
import type { SessionInfo, Side } from '@shared/types'
import { formatAge } from '@shared/status'
import { innerSize, screenPad, type Placement } from '../geometry'
import { terminals } from '../terminal/registry'
import { ringFor, statusLook } from '../theme'
import { useStore } from '../store'

export function StatusDot({ color, pulse }: { color: string; pulse?: boolean }): React.JSX.Element {
  return <span className={pulse ? 'dot pulse' : 'dot'} style={{ background: color }} />
}

/** Time in the current status, re-rendered every second. */
function Age({ since }: { since: number }): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="tile-age">{formatAge(now - since)}</span>
}

const BOX_PROPS = new Set(['left', 'top', 'width', 'height'])

/** Resolves once the element's running box transitions finish (at once when none run). */
function boxSettled(el: HTMLElement): Promise<void> {
  const running = el
    .getAnimations()
    .filter((a) => a instanceof CSSTransition && BOX_PROPS.has(a.transitionProperty))
  return Promise.all(running.map((a) => a.finished)).then(() => undefined)
}

interface Props {
  info: SessionInfo
  placement: Placement
  /** Which split side this pane occupies; null outside split mode or when not a pane. */
  splitSide: Side | null
  /** The active pane in split mode (white outer outline). */
  active: boolean
  /** Vertical offset added to the rect (grid scroll position kept while in focus). */
  offsetY: number
  /** True while the window is being resized: no morph, no fit. */
  resizing: boolean
}

export function Tile({
  info,
  placement,
  splitSide,
  active,
  offsetY,
  resizing
}: Props): React.JSX.Element {
  const { id } = info
  const { rect, role, footer } = placement
  const boxRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const dispatchLayout = useStore((s) => s.dispatchLayout)
  const fitPane = useStore((s) => s.fitPane)
  const natural = useStore((s) => s.natural[id]) ?? terminals.naturalSize(id)

  useEffect(() => {
    if (hostRef.current) terminals.attach(id, hostRef.current)
  }, [id])

  const inner = innerSize(placement)
  const isPane = role === 'pane'

  // Once a pane's rectangle has settled, fit the terminal (and pty) to it. Tiles never fit.
  useEffect(() => {
    const el = boxRef.current
    if (!isPane || resizing || !el) return
    let cancelled = false
    boxSettled(el).then(
      () => {
        if (!cancelled) fitPane(id, inner.width, inner.height)
      },
      () => {} // interrupted by a newer change; that change's effect fits instead
    )
    return () => {
      cancelled = true
    }
  }, [id, isPane, resizing, inner.width, inner.height, fitPane])

  const look = statusLook(info)
  const pad = screenPad(role)
  const scale = isPane ? 1 : inner.width / natural.width
  const isStrip = role === 'strip'

  const onPaneMouseDown = (): void => {
    if (splitSide && !active) dispatchLayout({ type: 'activate', side: splitSide })
  }
  const onDragOver = (e: React.DragEvent): void => {
    if (!isPane) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (e: React.DragEvent): void => {
    if (!isPane) return
    e.preventDefault()
    terminals.dropFiles(id, Array.from(e.dataTransfer.files))
  }

  return (
    <div
      ref={boxRef}
      className={`tile role-${role}`}
      data-session={id}
      style={{
        left: rect.x,
        top: rect.y + offsetY,
        width: rect.w,
        height: rect.h,
        zIndex: isPane ? 2 : 1,
        boxShadow: ringFor(look, role, active)
      }}
      onMouseDownCapture={isPane ? onPaneMouseDown : undefined}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className="tile-clip">
        <div className="tile-screen">
          <div
            ref={hostRef}
            className="tile-term"
            style={{
              left: pad,
              bottom: pad,
              width: natural.width,
              height: natural.height,
              transform: `scale(${scale})`,
              pointerEvents: isPane ? 'auto' : 'none'
            }}
          />
        </div>
        <div
          className="tile-footer"
          style={{ height: footer, padding: `0 ${isStrip ? 10 : 14}px` }}
        >
          <div className="tile-row">
            <span className="tile-name">{info.dirName}</span>
            {!isStrip && <span className="tile-agent">{info.agentLabel}</span>}
          </div>
          <div className="tile-row tile-status">
            <StatusDot color={look.color} pulse={look.pulse} />
            <span className="tile-label" style={{ color: look.color }}>
              {look.label}
            </span>
            {!isStrip && <Age since={info.statusSince} />}
          </div>
        </div>
      </div>
      {!isPane && (
        <button
          type="button"
          className="tile-hit"
          aria-label={`${info.dirName}, ${look.label}`}
          onClick={() => dispatchLayout({ type: 'pick', id })}
        />
      )}
    </div>
  )
}
