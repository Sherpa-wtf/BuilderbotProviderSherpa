import { describe, expect, jest, test, beforeEach } from '@jest/globals'
import { FALLBACK_WA_VERSION, resetWaVersionCache, resolveWaVersion } from '../src/waVersion'

type Latest = { version: [number, number, number]; isLatest: boolean; error?: unknown }

const noopLog = () => undefined

describe('resolveWaVersion', () => {
    beforeEach(() => resetWaVersionCache())

    test('la versión de respaldo es más nueva que la que WhatsApp rechaza con 405', () => {
        expect(FALLBACK_WA_VERSION[2]).toBeGreaterThan(1043857760)
    })

    test('usa la versión configurada sin consultar a WhatsApp', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>()
        const version = await resolveWaVersion({ configured: [2, 3000, 1], fetchLatest, log: noopLog })
        expect(version).toEqual([2, 3000, 1])
        expect(fetchLatest).not.toHaveBeenCalled()
    })

    test('usa la versión viva cuando WhatsApp la confirma', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>().mockResolvedValue({
            version: [2, 3000, 1056670190],
            isLatest: true,
        })
        expect(await resolveWaVersion({ fetchLatest, log: noopLog })).toEqual([2, 3000, 1056670190])
    })

    test('cae al respaldo cuando la consulta devuelve la constante vieja (isLatest=false)', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>().mockResolvedValue({
            version: [2, 3000, 1043857760],
            isLatest: false,
        })
        expect(await resolveWaVersion({ fetchLatest, log: noopLog })).toEqual(FALLBACK_WA_VERSION)
    })

    test('cae al respaldo si la versión viva es más vieja que el respaldo', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>().mockResolvedValue({
            version: [2, 3000, 1000],
            isLatest: true,
        })
        expect(await resolveWaVersion({ fetchLatest, log: noopLog })).toEqual(FALLBACK_WA_VERSION)
    })

    test('cae al respaldo si la consulta falla', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>().mockRejectedValue(new Error('red caída'))
        expect(await resolveWaVersion({ fetchLatest, log: noopLog })).toEqual(FALLBACK_WA_VERSION)
    })

    test('cae al respaldo si la consulta tarda más que el timeout', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>(() => new Promise(() => undefined))
        const version = await resolveWaVersion({ fetchLatest, timeoutMs: 20, log: noopLog })
        expect(version).toEqual(FALLBACK_WA_VERSION)
    })

    test('reutiliza la versión viva en reconexiones sin volver a consultar', async () => {
        const fetchLatest = jest.fn<() => Promise<Latest>>().mockResolvedValue({
            version: [2, 3000, 1056670190],
            isLatest: true,
        })
        await resolveWaVersion({ fetchLatest, log: noopLog })
        await resolveWaVersion({ fetchLatest, log: noopLog })
        expect(fetchLatest).toHaveBeenCalledTimes(1)
    })

    test('vuelve a consultar en la próxima conexión si la anterior cayó al respaldo', async () => {
        const fetchLatest = jest
            .fn<() => Promise<Latest>>()
            .mockRejectedValueOnce(new Error('red caída'))
            .mockResolvedValueOnce({ version: [2, 3000, 1056670190], isLatest: true })
        expect(await resolveWaVersion({ fetchLatest, log: noopLog })).toEqual(FALLBACK_WA_VERSION)
        expect(await resolveWaVersion({ fetchLatest, log: noopLog })).toEqual([2, 3000, 1056670190])
    })
})
