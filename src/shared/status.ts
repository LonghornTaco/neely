import type { Status } from './types';

export interface StatusState {
  status: Status;
  statusSince: number;
  toolDepth: number;
  lastOutputAt: number;
  hooksSeen: boolean;
  /** waiting was inferred from silence, not from a hook */
  quietWait: boolean;
}

export type StatusEvent =
  | { type: 'hook'; name: string; notificationType?: string; at: number }
  | { type: 'output'; at: number }
  | { type: 'tick'; at: number }
  | { type: 'focused'; at: number };

export const QUIET_MS = 4000;
export const QUIET_IN_TOOL_MS = 30000;

const WAITING_NOTIFICATIONS = new Set(['permission_prompt', 'elicitation_dialog', 'agent_needs_input']);

export function initialStatus(at: number, hooksExpected = false): StatusState {
  return { status: 'idle', statusSince: at, toolDepth: 0, lastOutputAt: at, hooksSeen: hooksExpected, quietWait: false };
}

/** Move to `status`; statusSince changes only on a real change. quietWait is true only for inferred waits. */
function setStatus(s: StatusState, status: Status, at: number, quietWait = false): StatusState {
  if (status === s.status) return { ...s, quietWait };
  return { ...s, status, statusSince: at, quietWait };
}

function reduceHook(s: StatusState, name: string, notificationType: string | undefined, at: number): StatusState {
  const seen = { ...s, hooksSeen: true };
  /** a hook that makes the session working is activity, same as output */
  const active = { ...seen, lastOutputAt: at };
  switch (name) {
    case 'SessionStart':
      return { ...setStatus(seen, 'idle', at), toolDepth: 0 };
    case 'UserPromptSubmit':
      return { ...setStatus(active, 'working', at), toolDepth: 0 };
    case 'PreToolUse':
      return { ...setStatus(active, 'working', at), toolDepth: s.toolDepth + 1 };
    case 'PostToolUse':
    case 'PostToolUseFailure':
      return { ...setStatus(active, 'working', at), toolDepth: Math.max(0, s.toolDepth - 1) };
    case 'PermissionRequest':
    case 'StopFailure':
      return setStatus(seen, 'waiting', at);
    case 'Notification':
      if (notificationType && WAITING_NOTIFICATIONS.has(notificationType)) return setStatus(seen, 'waiting', at);
      if (notificationType === 'idle_prompt' && s.status === 'working') return setStatus(seen, 'waiting', at);
      return seen;
    case 'Stop':
      return { ...setStatus(seen, 'finished', at), toolDepth: 0 };
    case 'SessionEnd':
      return { ...setStatus(seen, 'idle', at), toolDepth: 0, hooksSeen: false };
    default:
      return seen;
  }
}

export function reduceStatus(s: StatusState, e: StatusEvent): StatusState {
  switch (e.type) {
    case 'hook':
      return reduceHook(s, e.name, e.notificationType, e.at);
    case 'focused':
      return s.status === 'finished' ? setStatus(s, 'idle', e.at) : s;
    case 'output': {
      const next = { ...s, lastOutputAt: e.at };
      if (!s.hooksSeen) return setStatus(next, 'working', e.at);
      if (s.status === 'waiting' && s.quietWait) return setStatus(next, 'working', e.at);
      return next;
    }
    case 'tick': {
      if (s.status !== 'working') return s;
      const limit = s.toolDepth > 0 && s.hooksSeen ? QUIET_IN_TOOL_MS : QUIET_MS;
      return e.at - s.lastOutputAt >= limit ? setStatus(s, 'waiting', e.at, true) : s;
    }
  }
}

/** Compact age: "14s", "2m", "1h". Floors; negative input is 0. */
export function formatAge(ms: number): string {
  const secs = Math.floor(Math.max(0, ms) / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}
