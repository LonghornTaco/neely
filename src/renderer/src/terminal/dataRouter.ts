/** Routes pty data to per-id sinks, buffering data for ids that have no sink yet. */
export class DataRouter {
  private sinks = new Map<string, (data: string) => void>()
  private pending = new Map<string, string[]>()

  private disposed = new Set<string>()

  push(id: string, data: string): void {
    if (this.disposed.has(id)) return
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
    this.disposed.delete(id)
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

  /** Forget the sink, any buffered data and any disposed mark for the id (used on removal). */
  drop(id: string): void {
    this.sinks.delete(id)
    this.pending.delete(id)
    this.disposed.delete(id)
  }

  /** Like drop, but later data for the id is discarded until register or drop is called. */
  dispose(id: string): void {
    this.drop(id)
    this.disposed.add(id)
  }
}
