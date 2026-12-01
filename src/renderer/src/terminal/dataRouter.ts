/** Routes pty data to per-id sinks, buffering data for ids that have no sink yet. */
export class DataRouter {
  private sinks = new Map<string, (data: string) => void>()
  private pending = new Map<string, string[]>()

  push(id: string, data: string): void {
    const sink = this.sinks.get(id)
    if (sink) {
      sink(data)
      return
    }
    const buf = this.pending.get(id)
    if (buf) buf.push(data)
    else this.pending.set(id, [data])
  }

  /** Register a sink and flush anything buffered for the id, in order. */
  register(id: string, sink: (data: string) => void): void {
    this.sinks.set(id, sink)
    const buf = this.pending.get(id)
    if (buf) {
      this.pending.delete(id)
      for (const d of buf) sink(d)
    }
  }

  has(id: string): boolean {
    return this.sinks.has(id)
  }

  /** Forget the sink and any buffered data for the id. */
  drop(id: string): void {
    this.sinks.delete(id)
    this.pending.delete(id)
  }
}
