import { describe, it, expect } from 'vitest';
import {
  initialStatus, reduceStatus, formatAge, QUIET_MS, QUIET_IN_TOOL_MS,
  type StatusState, type StatusEvent,
} from './status';

const hook = (name: string, at: number, notificationType?: string): StatusEvent =>
  ({ type: 'hook', name, notificationType, at });
const out = (at: number): StatusEvent => ({ type: 'output', at });
const tick = (at: number): StatusEvent => ({ type: 'tick', at });
const focus = (at: number): StatusEvent => ({ type: 'focused', at });
const run = (s: StatusState, ...es: StatusEvent[]) => es.reduce(reduceStatus, s);
const base = () => initialStatus(0);

describe('constants and initial state', () => {
  it('has the expected values', () => {
    expect(QUIET_MS).toBe(4000);
    expect(QUIET_IN_TOOL_MS).toBe(30000);
    expect(initialStatus(5)).toEqual({
      status: 'idle', statusSince: 5, toolDepth: 0, lastOutputAt: 5, hooksSeen: false, quietWait: false,
    });
  });
});

describe('initialStatus hooksExpected', () => {
  it('starts with hooksSeen true when hooks are expected', () => {
    expect(initialStatus(5, true).hooksSeen).toBe(true);
    expect(initialStatus(5).hooksSeen).toBe(false);
  });
  it('startup output does not flip an expecting session to working', () => {
    expect(run(initialStatus(0, true), out(10)).status).toBe('idle');
  });
  it('SessionEnd resets hooksSeen even when expected', () => {
    expect(run(initialStatus(0, true), hook('SessionEnd', 1)).hooksSeen).toBe(false);
  });
});

describe('hooks', () => {
  it('SessionStart -> idle, depth 0', () => {
    const s = run(base(), hook('UserPromptSubmit', 1), hook('PreToolUse', 2), hook('SessionStart', 3));
    expect(s.status).toBe('idle');
    expect(s.toolDepth).toBe(0);
    expect(s.hooksSeen).toBe(true);
  });
  it('UserPromptSubmit -> working, depth 0', () => {
    const s = run(base(), hook('PreToolUse', 1), hook('UserPromptSubmit', 2));
    expect(s.status).toBe('working');
    expect(s.toolDepth).toBe(0);
    expect(s.hooksSeen).toBe(true);
  });
  it('PreToolUse -> working, depth + 1', () => {
    const s = run(base(), hook('PreToolUse', 1), hook('PreToolUse', 2));
    expect(s.status).toBe('working');
    expect(s.toolDepth).toBe(2);
  });
  it.each(['PostToolUse', 'PostToolUseFailure'])('%s -> working, depth - 1 floored at 0', (name) => {
    const s = run(base(), hook('PreToolUse', 1), hook('PreToolUse', 2), hook(name, 3));
    expect(s.status).toBe('working');
    expect(s.toolDepth).toBe(1);
    expect(run(s, hook(name, 4), hook(name, 5)).toolDepth).toBe(0);
  });
  it.each(['PermissionRequest', 'StopFailure'])('%s -> waiting', (name) => {
    expect(run(base(), hook('UserPromptSubmit', 1), hook(name, 2)).status).toBe('waiting');
  });
  it.each(['permission_prompt', 'elicitation_dialog', 'agent_needs_input'])(
    'Notification %s -> waiting', (t) => {
      expect(run(base(), hook('UserPromptSubmit', 1), hook('Notification', 2, t)).status).toBe('waiting');
    });
  it('Notification idle_prompt -> waiting only if working', () => {
    expect(run(base(), hook('UserPromptSubmit', 1), hook('Notification', 2, 'idle_prompt')).status).toBe('waiting');
    expect(run(base(), hook('Notification', 2, 'idle_prompt')).status).toBe('idle');
  });
  it('Notification other type -> unchanged', () => {
    const s = run(base(), hook('UserPromptSubmit', 1), hook('Notification', 2, 'something_else'));
    expect(s.status).toBe('working');
    expect(s.hooksSeen).toBe(true);
    expect(run(base(), hook('Notification', 2)).status).toBe('idle');
  });
  it('Stop -> finished, depth 0', () => {
    const s = run(base(), hook('PreToolUse', 1), hook('Stop', 2));
    expect(s.status).toBe('finished');
    expect(s.toolDepth).toBe(0);
  });
  it('SessionEnd -> idle, depth 0, hooksSeen false', () => {
    const s = run(base(), hook('PreToolUse', 1), hook('SessionEnd', 2));
    expect(s.status).toBe('idle');
    expect(s.toolDepth).toBe(0);
    expect(s.hooksSeen).toBe(false);
  });
  it('unknown hook changes nothing except hooksSeen', () => {
    const s = run(base(), hook('Whatever', 1));
    expect(s).toEqual({ ...base(), hooksSeen: true });
  });
});

describe('focused', () => {
  it('finished -> idle', () => {
    expect(run(base(), hook('Stop', 1), focus(2)).status).toBe('idle');
  });
  it('other statuses unchanged', () => {
    expect(run(base(), hook('UserPromptSubmit', 1), focus(2)).status).toBe('working');
    expect(run(base(), hook('PermissionRequest', 1), focus(2)).status).toBe('waiting');
    expect(run(base(), focus(2)).status).toBe('idle');
  });
});

describe('output and tick', () => {
  it('output updates lastOutputAt', () => {
    expect(run(base(), hook('Stop', 1), out(500)).lastOutputAt).toBe(500);
  });
  it('output with hooks seen does not change idle/finished', () => {
    expect(run(base(), hook('SessionStart', 1), out(2)).status).toBe('idle');
    expect(run(base(), hook('Stop', 1), out(2)).status).toBe('finished');
  });
  it('tick does nothing unless working', () => {
    const s = run(base(), hook('Stop', 0));
    expect(reduceStatus(s, tick(999999))).toEqual(s);
    expect(reduceStatus(base(), tick(999999))).toEqual(base());
  });
});

describe('sequences', () => {
  it.each(['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure'])(
    '%s hook counts as activity (lastOutputAt)', (name) => {
      expect(run(base(), hook(name, 700)).lastOutputAt).toBe(700);
    });
  it('hook activity keeps a session working through a tool gap', () => {
    let s = run(base(), hook('PreToolUse', 0), hook('PostToolUse', 60000));
    s = reduceStatus(s, tick(61000));
    expect(s.status).toBe('working');
    s = reduceStatus(s, tick(64000));
    expect(s.status).toBe('waiting');
  });
  it('escape interrupt: working with no tool goes waiting after 4s of silence', () => {
    let s = run(base(), hook('UserPromptSubmit', 0), out(1000));
    s = reduceStatus(s, tick(4999));
    expect(s.status).toBe('working');
    s = reduceStatus(s, tick(5000));
    expect(s.status).toBe('waiting');
    expect(s.quietWait).toBe(true);
  });
  it('long quiet tool stays working until 30s', () => {
    let s = run(base(), hook('PreToolUse', 0), out(0));
    s = reduceStatus(s, tick(29999));
    expect(s.status).toBe('working');
    s = reduceStatus(s, tick(30000));
    expect(s.status).toBe('waiting');
  });
  it('false quiet-wait recovers on output', () => {
    let s = run(base(), hook('UserPromptSubmit', 0), tick(4000));
    expect(s.status).toBe('waiting');
    expect(s.quietWait).toBe(true);
    s = reduceStatus(s, out(4100));
    expect(s.status).toBe('working');
    expect(s.quietWait).toBe(false);
  });
  it('real permission wait does not recover on output', () => {
    const s = run(base(), hook('UserPromptSubmit', 0), hook('PermissionRequest', 1), out(2));
    expect(s.status).toBe('waiting');
    expect(s.quietWait).toBe(false);
  });
  it('a hook leaving a quiet wait clears quietWait', () => {
    const s = run(base(), hook('UserPromptSubmit', 0), tick(4000), hook('PermissionRequest', 4001));
    expect(s.status).toBe('waiting');
    expect(s.quietWait).toBe(false);
  });
  it('finished stays finished through idle_prompt, becomes idle on focus', () => {
    let s = run(base(), hook('UserPromptSubmit', 0), hook('Stop', 1), hook('Notification', 2, 'idle_prompt'));
    expect(s.status).toBe('finished');
    s = reduceStatus(s, focus(3));
    expect(s.status).toBe('idle');
  });
  it('hookless session: output -> working, 4s quiet -> waiting', () => {
    let s = reduceStatus(base(), out(1000));
    expect(s.status).toBe('working');
    s = reduceStatus(s, tick(4999));
    expect(s.status).toBe('working');
    s = reduceStatus(s, tick(5000));
    expect(s.status).toBe('waiting');
    expect(s.quietWait).toBe(true);
  });
  it('statusSince only moves when status changes', () => {
    let s = run(base(), hook('UserPromptSubmit', 100));
    expect(s.statusSince).toBe(100);
    s = run(s, hook('PreToolUse', 200), out(300), hook('PostToolUse', 400));
    expect(s.statusSince).toBe(100);
    s = reduceStatus(s, hook('PermissionRequest', 500));
    expect(s.statusSince).toBe(500);
    s = reduceStatus(s, hook('PermissionRequest', 600));
    expect(s.statusSince).toBe(500);
  });
});

describe('formatAge', () => {
  it('formats', () => {
    expect(formatAge(14000)).toBe('14s');
    expect(formatAge(59999)).toBe('59s');
    expect(formatAge(120000)).toBe('2m');
    expect(formatAge(3600000)).toBe('1h');
    expect(formatAge(0)).toBe('0s');
    expect(formatAge(-5)).toBe('0s');
  });
});
