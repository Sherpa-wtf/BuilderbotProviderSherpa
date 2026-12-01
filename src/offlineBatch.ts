/**
 * Pide a WhatsApp los pendientes de una reconexion de a lotes hasta vaciarlos.
 *
 * Al conectar, WhatsApp avisa cuantos pendientes guardo (`<ib><offline_preview
 * count=N/>`) y los entrega de a lotes a pedido. Baileys (rc14 y 7.0.0) contesta
 * ese aviso con un unico `<offline_batch count="100"/>` y nunca pide otro: si
 * habia mas de 100, WhatsApp entrega el primer lote y se queda esperando. No
 * llega el `<ib><offline/>` de cierre y lo nuevo (mensajes de clientes y
 * receipts de lo que el bot envio) queda atras de la cola. El socket figura
 * `open` y envia, pero no recibe nada. Paso el 1-dic-2026 despues de 1-2 h de
 * 405: 49 de 67 reconexiones quedaron asi (en Baileys se ve como
 * "Buffer timeout reached, auto-flushing" ~30 s despues de conectar).
 *
 * Se pide el lote siguiente recien cuando llego el anterior (o cuando pasa
 * `idleMs` sin novedades), asi el ritmo lo marca lo que el bot procesa: un
 * numero que estuvo desconectado dias no recibe miles de mensajes de golpe.
 */

export const OFFLINE_BATCH_SIZE = 100
export const DEFAULT_OFFLINE_BATCH_IDLE_MS = 3_000
/** Tope de pedidos por reconexion (2.000 x 100 = 200.000 pendientes). */
export const DEFAULT_MAX_OFFLINE_BATCH_REQUESTS = 2_000

type Timer = ReturnType<typeof setTimeout>

/** Lo minimo de un BinaryNode de Baileys que se usa aca. */
export interface OfflineBatchNode {
    tag?: string
    attrs?: Record<string, string | undefined>
    content?: unknown
}

export interface OfflineBatchPullerOptions {
    /** Envia `<ib><offline_batch count=N/></ib>`. */
    requestBatch: (count: number) => Promise<unknown> | unknown
    /** Falso cuando el socket ya no es el actual (reconexion o stop). */
    isCurrent: () => boolean
    log: (line: string) => void
    idleMs?: number
    maxRequests?: number
}

const previewCount = (node: OfflineBatchNode): number | null => {
    const children = Array.isArray(node?.content) ? (node.content as OfflineBatchNode[]) : []
    const preview = children.find((child) => child?.tag === 'offline_preview')
    const count = Number(preview?.attrs?.count)
    return Number.isFinite(count) && count >= 0 ? count : null
}

export class OfflineBatchPuller {
    private active = false
    private requested = 0
    private received = 0
    private requests = 0
    private announced: number | null = null
    private idleTimer: Timer | null = null
    private readonly idleMs: number
    private readonly maxRequests: number

    constructor(private readonly options: OfflineBatchPullerOptions) {
        this.idleMs =
            Number.isFinite(options.idleMs) && Number(options.idleMs) > 0
                ? Number(options.idleMs)
                : DEFAULT_OFFLINE_BATCH_IDLE_MS
        this.maxRequests =
            Number.isFinite(options.maxRequests) && Number(options.maxRequests) > 0
                ? Number(options.maxRequests)
                : DEFAULT_MAX_OFFLINE_BATCH_REQUESTS
    }

    isActive(): boolean {
        return this.active
    }

    /** `<ib><offline_preview/>`: Baileys ya pidio el primer lote. */
    onPreview(node: OfflineBatchNode): void {
        this.clearIdle()
        this.active = true
        this.announced = previewCount(node)
        this.requested = OFFLINE_BATCH_SIZE
        this.received = 0
        this.requests = 1
        this.options.log(
            `[offline-batch] WhatsApp anuncia ${this.announced ?? '?'} pendientes; lote 1 pedido por Baileys`
        )
        this.armIdle()
    }

    /** Cada stanza recibido; solo cuentan los marcados `offline`. */
    onFrame(frame: unknown): void {
        if (!this.active) return
        const node = frame as OfflineBatchNode
        if (!node || typeof node !== 'object' || !node.attrs?.offline) return
        this.received += 1
        if (this.received >= this.requested) {
            this.requestNext('lote completo')
            return
        }
        this.armIdle()
    }

    /** `<ib><offline/>`: WhatsApp entrego todo lo pendiente. */
    onComplete(): void {
        if (this.active && this.requests > 1) {
            this.options.log(
                `[offline-batch] pendientes completos: ${this.received} recibidos en ${this.requests} lotes`
            )
        }
        this.stop()
    }

    stop(): void {
        this.active = false
        this.clearIdle()
    }

    private requestNext(reason: string): void {
        if (!this.active) return
        if (!this.options.isCurrent()) {
            this.stop()
            return
        }
        if (this.requests >= this.maxRequests) {
            this.options.log(
                `[offline-batch] tope de ${this.maxRequests} lotes alcanzado sin <offline>; se deja de pedir`
            )
            this.stop()
            return
        }
        this.requests += 1
        this.requested = this.received + OFFLINE_BATCH_SIZE
        this.options.log(
            `[offline-batch] pidiendo lote ${this.requests} (${reason}; recibidos ${this.received}/${this.announced ?? '?'})`
        )
        try {
            const sent = this.options.requestBatch(OFFLINE_BATCH_SIZE)
            if (sent && typeof (sent as Promise<unknown>).catch === 'function') {
                ;(sent as Promise<unknown>).catch((error) =>
                    this.options.log(`[offline-batch] no se pudo pedir el lote: ${(error as Error)?.message ?? error}`)
                )
            }
        } catch (error) {
            this.options.log(`[offline-batch] no se pudo pedir el lote: ${(error as Error)?.message ?? error}`)
        }
        this.armIdle()
    }

    private armIdle(): void {
        this.clearIdle()
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null
            this.requestNext('sin novedades')
        }, this.idleMs)
        // No mantener vivo el proceso solo por este timer.
        ;(this.idleTimer as { unref?: () => void }).unref?.()
    }

    private clearIdle(): void {
        if (this.idleTimer) clearTimeout(this.idleTimer)
        this.idleTimer = null
    }
}
