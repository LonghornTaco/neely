/* eslint-disable no-control-regex */

/**
 * The answers a terminal gives by itself when the program in it asks a question: where the
 * cursor is, what kind of terminal this is, whether a mode is on, what a color is, how big the
 * window is. xterm sends them through the same callback as typing, so they are told apart by
 * their form. Keys, mouse reports, focus reports and pasted text are none of these.
 */
const REPLIES = [
  /\x1b\[\??\d+(?:;\d+)*R/, // cursor position
  /\x1b\[[?>=]?[\d;]*c/, // device attributes
  /\x1b\[\??\d+(?:;\d+)*n/, // device status
  /\x1b\[\??\d+;\d+\$y/, // mode report
  /\x1b\[\?\d+u/, // keyboard protocol flags
  /\x1b\[\d+(?:;\d+)*t/, // window size
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/, // color and other OSC answers
  /\x1bP[^\x1b]*\x1b\\/ // DCS answers (settings, version)
]

const ONLY_REPLIES = new RegExp(`^(?:${REPLIES.map((r) => r.source).join('|')})+$`)

/** True when `data` consists only of answers the terminal gave by itself. */
export function isTerminalReply(data: string): boolean {
  return ONLY_REPLIES.test(data)
}
