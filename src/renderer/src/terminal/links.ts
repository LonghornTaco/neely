import type { ILinkHandler } from '@xterm/xterm'

/**
 * Handler for OSC 8 hyperlinks (Claude Code marks URLs this way). Without one, xterm asks with a
 * blocking window.confirm() and then calls window.open. Open through `open` instead, the same
 * path plain-text URLs take. Only http(s) links are offered; main checks the URL again.
 */
export function createLinkHandler(open: (url: string) => void): ILinkHandler {
  return {
    activate: (_event, uri) => open(uri),
    allowNonHttpProtocols: false
  }
}
