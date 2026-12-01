import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'

import { OFFLINE_BATCH_SIZE, OfflineBatchPuller } from '../src/offlineBatch'

const preview = (count: number | string) => ({
    tag: 'ib',
    attrs: {},
    content: [{ tag: 'offline_preview', attrs: { count: String(count) } }],
})
const offlineFrame = (id: number) => ({ tag: 'message', attrs: { id: `m${id}`, offline: '1' } })
const liveFrame = (id: number) => ({ tag: 'message', attrs: { id: `l${id}` } })

describe('OfflineBatchPuller', () => {
    let requestBatch: jest.Mock<(count: number) => Promise<unknown>>
    let current: boolean
    let lines: string[]
    let puller: OfflineBatchPuller

    beforeEach(() => {
        jest.useFakeTimers()
        requestBatch = jest.fn<(count: number) => Promise<unknown>>().mockResolvedValue(undefined)
        current = true
        lines = []
        puller = new OfflineBatchPuller({
            requestBatch,
            isCurrent: () => current,
            log: (line) => lines.push(line),
            idleMs: 3_000,
        })
    })

    afterEach(() => {
        puller.stop()
        jest.useRealTimers()
    })

    const receive = (from: number, count: number) => {
        for (let i = from; i < from + count; i++) puller.onFrame(offlineFrame(i))
    }

    test('no pide nada sin offline_preview (reconexion sin pendientes)', () => {
        receive(0, 300)
        jest.advanceTimersByTime(10_000)
        expect(requestBatch).not.toHaveBeenCalled()
    })

    test('no repite el primer lote: ese ya lo pide Baileys', () => {
        puller.onPreview(preview(250))
        receive(0, 99)
        expect(requestBatch).not.toHaveBeenCalled()
    })

    test('pide el lote siguiente apenas llega completo el anterior', () => {
        puller.onPreview(preview(250))
        receive(0, 100)
        expect(requestBatch).toHaveBeenCalledTimes(1)
        expect(requestBatch).toHaveBeenLastCalledWith(OFFLINE_BATCH_SIZE)
        receive(100, 100)
        expect(requestBatch).toHaveBeenCalledTimes(2)
    })

    test('no pide de mas mientras el lote pedido sigue llegando', () => {
        puller.onPreview(preview(1_000))
        receive(0, 100)
        receive(100, 50)
        jest.advanceTimersByTime(2_900)
        expect(requestBatch).toHaveBeenCalledTimes(1)
    })

    test('los stanzas en vivo no cuentan como pendientes', () => {
        puller.onPreview(preview(250))
        for (let i = 0; i < 300; i++) puller.onFrame(liveFrame(i))
        expect(requestBatch).not.toHaveBeenCalled()
    })

    test('vuelve a pedir si pasa idleMs sin pendientes nuevos (el lote vino corto)', () => {
        puller.onPreview(preview(250))
        receive(0, 80)
        jest.advanceTimersByTime(3_000)
        expect(requestBatch).toHaveBeenCalledTimes(1)
        expect(lines.some((line) => line.includes('sin novedades'))).toBe(true)
    })

    test('deja de pedir cuando llega <offline>', () => {
        puller.onPreview(preview(150))
        receive(0, 100)
        expect(requestBatch).toHaveBeenCalledTimes(1)
        receive(100, 50)
        puller.onComplete()
        jest.advanceTimersByTime(60_000)
        expect(requestBatch).toHaveBeenCalledTimes(1)
        expect(puller.isActive()).toBe(false)
        expect(lines.some((line) => line.includes('pendientes completos: 150 recibidos en 2 lotes'))).toBe(true)
    })

    test('vacia una cola grande lote por lote (una semana desconectado)', () => {
        puller.onPreview(preview(5_000))
        receive(0, 5_000)
        expect(requestBatch).toHaveBeenCalledTimes(50)
        puller.onComplete()
        jest.advanceTimersByTime(60_000)
        expect(requestBatch).toHaveBeenCalledTimes(50)
    })

    test('se corta si el socket dejo de ser el actual', () => {
        puller.onPreview(preview(500))
        current = false
        receive(0, 100)
        jest.advanceTimersByTime(60_000)
        expect(requestBatch).not.toHaveBeenCalled()
        expect(puller.isActive()).toBe(false)
    })

    test('respeta el tope de pedidos por reconexion', () => {
        puller = new OfflineBatchPuller({
            requestBatch,
            isCurrent: () => current,
            log: (line) => lines.push(line),
            idleMs: 1_000,
            maxRequests: 3,
        })
        puller.onPreview(preview(10_000))
        jest.advanceTimersByTime(60_000)
        expect(requestBatch).toHaveBeenCalledTimes(2)
        expect(lines.some((line) => line.includes('tope de 3 lotes'))).toBe(true)
        expect(puller.isActive()).toBe(false)
    })

    test('un fallo al pedir el lote no rompe y se reintenta por inactividad', async () => {
        requestBatch.mockRejectedValueOnce(new Error('socket cerrado'))
        puller.onPreview(preview(500))
        receive(0, 100)
        await Promise.resolve()
        expect(lines.some((line) => line.includes('no se pudo pedir el lote: socket cerrado'))).toBe(true)
        jest.advanceTimersByTime(3_000)
        expect(requestBatch).toHaveBeenCalledTimes(2)
    })

    test('un offline_preview sin count sigue funcionando', () => {
        puller.onPreview({ tag: 'ib', attrs: {}, content: [{ tag: 'offline_preview', attrs: {} }] })
        receive(0, 100)
        expect(requestBatch).toHaveBeenCalledTimes(1)
        expect(lines[0]).toContain('anuncia ? pendientes')
    })
})
