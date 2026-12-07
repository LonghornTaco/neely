import { useEffect, useRef, useState } from 'react'
import type { SessionId, SessionInfo, Side } from '@shared/types'
import { formatAge } from '@shared/status'
import { coverScale, innerSize, screenPad, type Placement, type Role } from '../geometry'
import { terminals } from '../terminal/registry'
import { ringFor, statusLook, type StatusLook } from '../theme'
import { useStore } from '../store'
import { AgentIcon } from './AgentIcon'
import { CloseButton } from './CloseButton'
import { ContextMeter } from './ContextMeter'
import { GitLine } from './GitLine'
import { kidsLabel } from '@shared/subagents'
import { KidsIcon } from './KidsIcon'

export function StatusDot({ color, pulse }: { color: string; pulse?: boolean }): React.JSX.Element {
  return <span className={pulse ? 'dot pulse' : 'dot'} style={{ background: color }} />
}

/** Time since `since`, re-rendered every second. */
export function Age({ since }: { since: number }): React.JSX.Element {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="tile-age">{formatAge(now - since)}</span>
}

const BOX_PROPS = new Set(['left', 'top', 'width', 'height'])
/** A strip tile narrower than this shows only the dot and name, not the status label. */
const STRIP_LABEL_MIN_W = 120

/** Resolves once the element's running box transitions finish (at once when none run). */
function boxSettled(el: HTMLElement): Promise<void> {
  const running = el
    .getAnimations()
    .filter((a) => a instanceof CSSTransition && BOX_PROPS.has(a.transitionProperty))
  return Promise.all(running.map((a) => a.finished)).then(() => undefined)
}

/** The info under a tile's terminal: name, status and (space allowing) git state and context. */
export function TileFooter({
  info,
  look,
  role,
  height,
  width
}: {
  info: SessionInfo
  look: StatusLook
  role: Role
  height: number
  /** The tile's width: a narrow strip tile drops the status label. */
  width: number
}): React.JSX.Element {
  const isStrip = role === 'strip'
  const showLabel = !isStrip || width >= STRIP_LABEL_MIN_W
  return (
    <div className="tile-footer" style={{ height, padding: `0 ${isStrip ? 10 : 14}px` }}>
      <div className="tile-row">
        <span className="tile-name">{info.dirName}</span>
      </div>
      {role === 'tile' && <GitLine git={info.git} />}
      <div className="tile-row tile-status">
        <StatusDot color={look.color} pulse={look.pulse} />
        {showLabel && (
          <span className="tile-label" style={{ color: look.color }}>
            {look.label}
          </span>
        )}
        {!isStrip && <Age since={info.statusSince} />}
        {(!isStrip || showLabel) && <ContextMeter usage={info.context} compact={isStrip} />}
      </div>
    </div>
  )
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
  /** Where the tile is held while the user drags it to a new place; null otherwise. */
  dragAt: { x: number; y: number } | null
  /** Pointer pressed on a grid or strip tile: the start of a click or of a drag. */
  onGrab(id: SessionId, e: React.PointerEvent): void
  /** Move the tile one place back or forward (keyboard). */
  onNudge(id: SessionId, by: -1 | 1): void
}

export function Tile({
  info,
  placement,
  splitSide,
  active,
  offsetY,
  resizing,
  dragAt,
  onGrab,
  onNudge
}: Props): React.JSX.Element {
  const { id } = info
  const { rect, role, footer } = placement
  const boxRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const dispatchLayout = useStore((s) => s.dispatchLayout)
  const activatePane = useStore((s) => s.activatePane)
  const fitPane = useStore((s) => s.fitPane)
  const toggleFamily = useStore((s) => s.toggleFamily)
  const familyOpen = useStore((s) => s.family?.parent === id)
  const kids = info.subagents ?? []
  const kidsRunning = kids.some((k) => k.status === 'working')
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
    // An interrupted transition rejects; a retarget may leave the inner size (our deps)
    // unchanged, so wait again for whatever now runs instead of relying on a new effect.
    const settle = (): void => {
      boxSettled(el).then(
        () => {
          if (!cancelled) fitPane(id, inner.width, inner.height)
        },
        () => {
          if (!cancelled) settle()
        }
      )
    }
    settle()
    return () => {
      cancelled = true
    }
  }, [id, isPane, resizing, inner.width, inner.height, fitPane])

  const look = statusLook(info)
  const pad = screenPad(role)
  const scale = isPane ? 1 : coverScale(natural, inner)
  const isStrip = role === 'strip'

  const onPaneMouseDown = (): void => {
    if (splitSide) activatePane(splitSide)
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
      className={`tile role-${role}${dragAt ? ' dragging' : ''}`}
      data-session={id}
      style={{
        left: dragAt ? dragAt.x : rect.x,
        top: dragAt ? dragAt.y : rect.y + offsetY,
        width: rect.w,
        height: rect.h,
        zIndex: dragAt ? 6 : isPane ? 2 : 1,
        boxShadow: ringFor(look, role, active),
        visibility: placement.hidden ? 'hidden' : undefined
      }}
      inert={placement.hidden}
      onMouseDownCapture={isPane ? onPaneMouseDown : undefined}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {role === 'tile' && kids.length > 1 && <div className="tile-stack back" />}
      {role === 'tile' && kids.length > 0 && <div className="tile-stack" />}
      <div className="tile-clip">
        <div className="tile-screen">
          <div
            ref={hostRef}
            className="tile-term"
            inert={!isPane}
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
        {/* split pane with subagents: their row is drawn over this space */}
        <div className="tile-reserved" style={{ height: placement.reserved ?? 0 }} />
        <TileFooter info={info} look={look} role={role} height={footer} width={rect.w} />
      </div>
      {!isPane && (
        <button
          type="button"
          className="tile-hit"
          aria-label={`${info.dirName}, ${info.agentLabel}, ${look.label}${kids.length > 0 ? `, ${kidsLabel(kids)}` : ''}`}
          title="Click to open, drag to reorder"
          onClick={() => dispatchLayout({ type: 'pick', id })}
          onPointerDown={(e) => onGrab(id, e)}
          onKeyDown={(e) => {
            if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
            e.preventDefault()
            onNudge(id, e.key === 'ArrowLeft' ? -1 : 1)
          }}
        />
      )}
      {!isPane && (
        <span className="tile-agent" title={info.agentLabel}>
          <AgentIcon agentId={info.agentId} size={isStrip ? 12 : 16} />
        </span>
      )}
      {!isPane && <CloseButton info={info} className="close-button tile-close" />}
      {role === 'tile' && kids.length > 0 && (
        <button
          type="button"
          className={familyOpen ? 'tile-kids on' : 'tile-kids'}
          style={{ bottom: footer + 8 }}
          aria-expanded={familyOpen}
          title={kidsLabel(kids)}
          aria-label={`${familyOpen ? 'Hide' : 'Show'} ${kidsLabel(kids)} of ${info.dirName}`}
          onClick={() => toggleFamily(id)}
        >
          <KidsIcon />
          {kids.length}
          {kidsRunning && <span className="kid-dot pulse" />}
        </button>
      )}
      {isStrip && kids.length > 0 && (
        <span className="strip-kids" aria-hidden="true">
          <KidsIcon size={10} />
          {kids.length}
        </span>
      )}
    </div>
  )
}
