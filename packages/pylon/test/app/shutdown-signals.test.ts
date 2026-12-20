/**
 * `useDatabase({nodeId: 'lease'})` and `useQueues()` clean up on a shutdown signal. Listening for
 * one replaces Node's default action, so they also have to end the process, unless the app (or
 * `pylon dev`) listens as well: then that listener decides about the exit.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {useDatabase} from '@/db/plugin'
import {useQueues} from '@/queues/plugin'

const release = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('@/db/node-lease', () => ({
  leaseNodeId: async () => ({nodeId: 1, release})
}))

const kill = vi.spyOn(process, 'kill')
const ended = () => kill.mock.calls
const settle = () => new Promise(r => setTimeout(r, 20))

beforeEach(() => {
  kill.mockReturnValue(true)
  release.mockResolvedValue()
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.removeAllListeners(signal)
})

const setupDatabase = () =>
  useDatabase({
    connectionString: 'postgres://u:p@localhost:5999/none', // never connected to
    nodeId: 'lease'
  }).setup!(undefined as never)

describe('shutdown signals', () => {
  it('useQueues() ends the process on the first signal', async () => {
    await useQueues().setup()

    process.emit('SIGTERM', 'SIGTERM')
    await settle()

    expect(ended()).toEqual([[process.pid, 'SIGTERM']])
  })

  it('useDatabase() ends the process once its slot is free', async () => {
    let free = () => {}
    release.mockReturnValue(new Promise(r => (free = r)))
    await setupDatabase()
    await useQueues().setup() // has nothing to wait for, must not be faster

    process.emit('SIGINT', 'SIGINT')
    await settle()
    expect(ended()).toEqual([])

    free()
    await settle()
    expect(ended()).toEqual([[process.pid, 'SIGINT']])
  })

  it('does not wait for a database that gives no answer', async () => {
    vi.useFakeTimers()
    release.mockReturnValue(new Promise(() => {}))
    await setupDatabase()

    process.emit('SIGTERM', 'SIGTERM')
    await vi.advanceTimersByTimeAsync(1000)

    expect(ended()).toEqual([[process.pid, 'SIGTERM']])
  })

  it('leaves the exit to another listener', async () => {
    const shutdown = vi.fn()
    process.once('SIGTERM', shutdown)
    await setupDatabase()
    await useQueues().setup()

    process.emit('SIGTERM', 'SIGTERM')
    await settle()

    expect(shutdown).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
    expect(ended()).toEqual([])
  })
})
