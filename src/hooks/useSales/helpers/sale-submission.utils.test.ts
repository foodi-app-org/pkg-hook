import { isSaleOutcomeUnknown, unknownSaleOutcomeNotice, alreadyRegisteredSaleNotice, buildSaleVariables, createSaleAttemptTracker, hashSaleIntent, isAlreadyRegisteredSale, type SaleAttemptStorage, SALE_ALREADY_REGISTERED_MESSAGE, resolveSaleAttemptKeys, SALE_INTENT_PLACEHOLDER, saleAmountsIssue, saleCartBlock, saleCheckoutBlock, saleIntentFingerprint, salePreflightBlock, type SaleAttemptKeys, type SaleCartInput, type SaleCheckoutInput, type SalePreflightInput } from './sale-submission.utils'

const preflight = (over: Partial<SalePreflightInput> = {}): SalePreflightInput => ({
  busy: false,
  cashManaged: true,
  cash: { known: true, enabled: true, problem: '', paymentConfirmed: true, confirmationIssue: '' },
  delivery: { enabled: true, ready: true, blockingMessage: '' },
  ...over
})

describe('creación del pedido: compuerta previa (envío, caja, domicilio)', () => {
  it('todo listo: deja continuar', () => {
    expect(salePreflightBlock(preflight())).toBeNull()
  })

  it('doble envío o caja bloqueada por un intento previo: bloquea sin aviso', () => {
    expect(salePreflightBlock(preflight({ busy: true, cash: { known: false, enabled: true, problem: 'x', paymentConfirmed: false, confirmationIssue: '' } }))).toBe('BUSY')
  })

  it('caja aún sin consultar: pide consultar la sesión', () => {
    expect(salePreflightBlock(preflight({ cash: { known: false, enabled: false, problem: '', paymentConfirmed: false, confirmationIssue: '' } })))
      .toEqual({ title: 'Verifica la caja', backgroundColor: 'warning', description: 'Consulta la sesión de caja' })
  })

  it('problema de caja (cobro pendiente, sin sesión, medio no habilitado): muestra el problema', () => {
    expect(salePreflightBlock(preflight({ cash: { known: true, enabled: true, problem: 'Verifica el cobro T-1 antes de continuar.', paymentConfirmed: true, confirmationIssue: 'otro' } })))
      .toMatchObject({ title: 'Verifica la caja', description: 'Verifica el cobro T-1 antes de continuar.' })
  })

  it('caja activa sin confirmar el pago: muestra qué falta confirmar', () => {
    expect(salePreflightBlock(preflight({ cash: { known: true, enabled: true, problem: '', paymentConfirmed: false, confirmationIssue: 'Confirma el pago recibido' } })))
      .toMatchObject({ title: 'Verifica la caja', description: 'Confirma el pago recibido' })
  })

  it('caja conocida pero sin control (no habilitada): no exige confirmación', () => {
    expect(salePreflightBlock(preflight({ cash: { known: true, enabled: false, problem: '', paymentConfirmed: false, confirmationIssue: '' } }))).toBeNull()
  })

  it('sin gestión de caja: ignora el estado de la caja', () => {
    expect(salePreflightBlock(preflight({ cashManaged: false, cash: { known: false, enabled: false, problem: 'x', paymentConfirmed: false, confirmationIssue: '' } }))).toBeNull()
  })

  it('domicilio sin cotizar o sin modalidad: bloquea con el motivo', () => {
    expect(salePreflightBlock(preflight({ delivery: { enabled: true, ready: false, blockingMessage: 'Cotizando domicilio…' } })))
      .toEqual({ title: 'Verifica el domicilio', backgroundColor: 'warning', description: 'Cotizando domicilio…' })
  })

  it('checkout de domicilio apagado: no lo exige', () => {
    expect(salePreflightBlock(preflight({ delivery: { enabled: false, ready: false, blockingMessage: 'x' } }))).toBeNull()
  })

  it('la caja se evalúa antes que el domicilio', () => {
    expect(salePreflightBlock(preflight({
      cash: { known: true, enabled: true, problem: 'Caja cerrada', paymentConfirmed: true, confirmationIssue: '' },
      delivery: { enabled: true, ready: false, blockingMessage: 'Cotizando domicilio…' }
    }))).toMatchObject({ title: 'Verifica la caja' })
  })
})

const cart = (over: Partial<SaleCartInput> = {}): SaleCartInput => ({
  liveTaxIssue: '', exactIssue: null, auditValid: true, auditIssue: undefined,
  discountPayloadIssue: '', legacyCartIssue: '', payloadSubtotalMatches: true, ...over
})

describe('creación del pedido: compuerta del carrito', () => {
  it('carrito íntegro: deja continuar', () => {
    expect(saleCartBlock(cart())).toBeNull()
  })

  it('impuestos sin configurar o cargando: primero se resuelven', () => {
    expect(saleCartBlock(cart({ liveTaxIssue: 'Consultando la configuración de impuestos…', exactIssue: 'x', auditValid: false })))
      .toEqual({ title: 'Verifica los impuestos', backgroundColor: 'warning', description: 'Consultando la configuración de impuestos…' })
  })

  it('carrito exacto con problema (precio no representable, domicilio): lo informa', () => {
    expect(saleCartBlock(cart({ exactIssue: 'Precio no representable', auditValid: false }))).toMatchObject({ title: 'Verifica el carrito', description: 'Precio no representable' })
  })

  it('auditoría inválida: muestra el primer problema', () => {
    expect(saleCartBlock(cart({ auditValid: false, auditIssue: 'Cantidad inválida' }))).toMatchObject({ title: 'Verifica el cobro', description: 'Cantidad inválida' })
  })

  it('descuento inválido: prioriza el mensaje del descuento sobre la auditoría', () => {
    expect(saleCartBlock(cart({ auditValid: false, auditIssue: 'a', discountPayloadIssue: 'El descuento supera el subtotal' })))
      .toMatchObject({ description: 'El descuento supera el subtotal' })
  })

  it('carrito heredado inconsistente: su mensaje va primero', () => {
    expect(saleCartBlock(cart({ discountPayloadIssue: 'd', legacyCartIssue: 'Carrito desactualizado' }))).toMatchObject({ description: 'Carrito desactualizado' })
  })

  it('subtotal del payload distinto al auditado: mensaje genérico', () => {
    expect(saleCartBlock(cart({ payloadSubtotalMatches: false }))).toMatchObject({ title: 'Verifica el cobro', description: 'El subtotal del carrito no coincide.' })
  })
})

const figures = { subtotal: 36035.56, tip: 5000, total: 41035.56, payable: 41000, change: 0, canSubmit: true, message: '' }
const checkout = (over: Partial<SaleCheckoutInput> = {}): SaleCheckoutInput => ({
  automatic: true, quotedIssue: '', payloadSubtotalMatches: true, checkout: figures, fresh: { ...figures },
  unresolvedChange: false, manualCashChangeError: false, deliveryValueError: false, ...over
})

describe('creación del pedido: compuerta del cobro', () => {
  it('efectivo automático igual al que vio el cajero (propina y redondeo incluidos): deja continuar', () => {
    expect(saleCheckoutBlock(checkout())).toBeNull()
  })

  it.each([
    ['subtotal', { subtotal: 36000 }],
    ['propina', { tip: 0 }],
    ['total', { total: 41000 }],
    ['a pagar (redondeo retirado)', { payable: 41035.56 }],
    ['vuelto', { change: 50 }]
  ])('el %s cambió entre lo visto y el envío: pide revisar', (_label, change) => {
    expect(saleCheckoutBlock(checkout({ fresh: { ...figures, ...change } })))
      .toEqual({ title: 'Verifica el cobro', backgroundColor: 'warning', description: 'Los importes del carrito o de la venta cambiaron. Revisa antes de confirmar.' })
  })

  it('recálculo no enviable (efectivo insuficiente): muestra su motivo', () => {
    expect(saleCheckoutBlock(checkout({ fresh: { ...figures, canSubmit: false, message: 'Falta efectivo: $1.000' } })))
      .toMatchObject({ description: 'Falta efectivo: $1.000' })
  })

  it('cotización del servidor distinta o subtotal del payload distinto: bloquea', () => {
    expect(saleCheckoutBlock(checkout({ quotedIssue: 'La cotización no coincide' }))).toMatchObject({ title: 'Verifica el cobro' })
    expect(saleCheckoutBlock(checkout({ payloadSubtotalMatches: false }))).toMatchObject({ title: 'Verifica el cobro' })
  })

  it('sin recálculo en modo automático: nunca envía', () => {
    expect(saleCheckoutBlock(checkout({ fresh: null }))).toMatchObject({ title: 'Verifica el cobro' })
  })

  it('cobro visto no enviable (falta referencia de tarjeta): muestra su motivo', () => {
    expect(saleCheckoutBlock(checkout({ checkout: { ...figures, canSubmit: false, message: 'Ingresa la referencia del voucher' }, fresh: { ...figures, canSubmit: true } })))
      .toMatchObject({ description: 'Ingresa la referencia del voucher' })
  })

  it('modo manual: espera el método de pago antes de usar el vuelto', () => {
    expect(saleCheckoutBlock(checkout({ automatic: false, fresh: null, unresolvedChange: true })))
      .toEqual({ title: 'Método de pago pendiente', backgroundColor: 'warning', description: 'Espera a que cargue el método de pago antes de confirmar el cambio.' })
  })

  it('modo manual: vuelto o domicilio con error de formulario', () => {
    expect(saleCheckoutBlock(checkout({ automatic: false, fresh: null, manualCashChangeError: true }))).toMatchObject({ description: 'Completa los campos requeridos' })
    expect(saleCheckoutBlock(checkout({ automatic: false, fresh: null, deliveryValueError: true }))).toMatchObject({ description: 'Completa los campos requeridos' })
  })

  it('modo manual completo: deja continuar sin recálculo', () => {
    expect(saleCheckoutBlock(checkout({ automatic: false, fresh: null }))).toBeNull()
  })

  it('modo automático con domicilio manual inválido: también lo exige', () => {
    expect(saleCheckoutBlock(checkout({ deliveryValueError: true }))).toMatchObject({ description: 'Completa los campos requeridos' })
  })
})

describe('creación del pedido: importes y variables enviadas', () => {
  it('vuelto o domicilio no finitos: no se envía', () => {
    expect(saleAmountsIssue(0, 0)).toBeNull()
    expect(saleAmountsIssue(Number.NaN, 0)).toMatchObject({ description: 'Importe de domicilio o vuelto inválido.' })
    expect(saleAmountsIssue(0, Number.POSITIVE_INFINITY)).toMatchObject({ title: 'Verifica el cobro' })
  })

  const base = {
    input: [{ pId: 'p1', cantProducts: 1 }], cliId: 'c1', code: 'T-1', tableId: null,
    pendingOrderId: null, change: 0, delivery: 0, tip: 5000, deliveryCheckout: null, payId: 'cash',
    shoppingCartRefCode: 'REF-1', discountType: 'PERCENT', discountValue: 0, totalProductsPrice: 36035.56
  }

  it('venta de mostrador: sin mesa, sin pedido en espera ni domicilio; propina aparte del total de productos', () => {
    expect(buildSaleVariables(base)).toEqual({
      input: base.input, id: 'c1', pCodeRef: 'T-1', tableId: null, change: 0, valueDelivery: 0, tip: 5000,
      payId: 'cash', pickUp: 1, shoppingCartRefCode: 'REF-1', discount: { type: 'PERCENT', value: 0 }, totalProductsPrice: 36035.56
    })
  })

  it('cobro de mesa abierta: envía la sesión y su versión (o null) para cerrarla en la misma transacción', () => {
    expect(buildSaleVariables({ ...base, tableId: 't1', tableSessionId: 'ts1', expectedTableSessionVersion: 3 }))
      .toMatchObject({ tableId: 't1', tableSessionId: 'ts1', expectedTableSessionVersion: 3 })
    expect(buildSaleVariables({ ...base, tableSessionId: 'ts1' })).toMatchObject({ expectedTableSessionVersion: null })
  })

  it('pedido en espera: envía pendingSaleId', () => {
    expect(buildSaleVariables({ ...base, pendingOrderId: 'po1' })).toMatchObject({ pendingSaleId: 'po1' })
    expect(buildSaleVariables(base)).not.toHaveProperty('pendingSaleId')
  })

  it('checkout de domicilio: envía la modalidad y el total esperado', () => {
    const v = buildSaleVariables({ ...base, delivery: 4000, deliveryCheckout: { input: { methodId: 'm1' }, checkoutTotal: '4503556' } })
    expect(v).toMatchObject({ valueDelivery: 4000, delivery: { methodId: 'm1' }, expectedCheckoutTotal: '4503556' })
  })

  it('descuento por valor: conserva el tipo (nunca lo convierte a porcentaje)', () => {
    expect(buildSaleVariables({ ...base, discountType: 'AMOUNT', discountValue: 2000 })).toMatchObject({ discount: { type: 'AMOUNT', value: 2000 } })
  })

  it('sin campos de mesa cuando no hay sesión de mesa', () => {
    const v = buildSaleVariables(base)
    expect(v).not.toHaveProperty('tableSessionId')
    expect(v).not.toHaveProperty('expectedTableSessionVersion')
    expect(v).not.toHaveProperty('delivery')
  })
})

describe('F-01: claves estables por intención de venta (sin caja activa)', () => {
  const base = {
    cliId: 'c1', tableId: null, pendingOrderId: null, change: 0, delivery: 0, tip: 0,
    deliveryCheckout: null, payId: 'pay-cash', discountType: 'PERCENT', discountValue: 0, totalProductsPrice: 10000
  }
  const variablesFor = (keys: SaleAttemptKeys, overrides: Partial<typeof base> & { qty?: number } = {}) => {
    const { qty = 1, ...rest } = overrides
    return buildSaleVariables({
      ...base,
      ...rest,
      input: [{ pId: 'p1', ProQuantity: qty, shoppingCartRefCode: keys.cartRef }],
      code: keys.code,
      shoppingCartRefCode: keys.cartRef
    })
  }
  const first: SaleAttemptKeys = { code: 'T-1', cartRef: 'REF-1' }
  const second: SaleAttemptKeys = { code: 'T-2', cartRef: 'REF-2' }

  it('la huella ignora las claves: misma venta, misma huella', () => {
    const a = saleIntentFingerprint(variablesFor(SALE_INTENT_PLACEHOLDER))
    expect(saleIntentFingerprint(variablesFor(SALE_INTENT_PLACEHOLDER))).toBe(a)
    expect(a).not.toContain('T-1')
  })

  it('reintento idéntico tras una respuesta perdida: reutiliza código y referencia del carrito', () => {
    const fp = saleIntentFingerprint(variablesFor(SALE_INTENT_PLACEHOLDER))
    const result = resolveSaleAttemptKeys({ fingerprint: fp, keys: first }, fp, second)
    expect(result).toEqual({ keys: first, reused: true })
    // Las variables enviadas llevan la referencia original en cabecera y en cada línea.
    const sent = variablesFor(result.keys)
    expect(sent.pCodeRef).toBe('T-1')
    expect(sent.shoppingCartRefCode).toBe('REF-1')
    expect(sent.input[0].shoppingCartRefCode).toBe('REF-1')
  })

  it.each([
    ['cantidad', { qty: 2 }],
    ['cliente', { cliId: 'c2' }],
    ['medio de pago', { payId: 'pay-card' }],
    ['descuento', { discountValue: 10 }],
    ['propina', { tip: 500 }],
    ['vuelto', { change: 1000 }],
    ['pedido en espera', { pendingOrderId: 'po-1' }]
  ])('cambio de %s: es otra venta, claves nuevas', (_label, overrides) => {
    const previous = saleIntentFingerprint(variablesFor(SALE_INTENT_PLACEHOLDER))
    const current = saleIntentFingerprint(variablesFor(SALE_INTENT_PLACEHOLDER, overrides as Partial<typeof base> & { qty?: number }))
    expect(current).not.toBe(previous)
    expect(resolveSaleAttemptKeys({ fingerprint: previous, keys: first }, current, second)).toEqual({ keys: second, reused: false })
  })

  it('sin intento previo: claves nuevas', () => {
    expect(resolveSaleAttemptKeys(null, 'x', second)).toEqual({ keys: second, reused: false })
  })
})

describe('F-01: ciclo de vida de las claves (createSaleAttemptTracker)', () => {
  const first: SaleAttemptKeys = { code: 'A1', cartRef: 'CART-A1' }
  const second: SaleAttemptKeys = { code: 'B2', cartRef: 'CART-B2' }

  it('reintento tras error (sin confirmar) reutiliza las claves del intento anterior', () => {
    const t = createSaleAttemptTracker()
    expect(t.begin('intent', first)).toEqual({ keys: first, reused: false })
    expect(t.begin('intent', second)).toEqual({ keys: first, reused: true })
  })

  it('tras éxito confirmado, la misma intención usa claves nuevas', () => {
    const t = createSaleAttemptTracker()
    t.begin('intent', first)
    t.confirm(false, 'ok')
    expect(t.begin('intent', second)).toEqual({ keys: second, reused: false })
  })

  it('carrito vaciado: la misma intención usa claves nuevas', () => {
    const t = createSaleAttemptTracker()
    t.begin('intent', first)
    t.reset()
    expect(t.begin('intent', second)).toEqual({ keys: second, reused: false })
  })

  it('el texto coincide con el del back (register-sale.usecase existingSale)', () => {
    expect(SALE_ALREADY_REGISTERED_MESSAGE).toBe('Sale already registered')
  })

  it('avisa venta ya registrada solo si se reutilizaron claves y el back respondió la venta existente', () => {
    const t = createSaleAttemptTracker()
    const retry = (() => { t.begin('intent', first); return t.begin('intent', second) })()
    expect(retry.reused).toBe(true)
    expect(t.confirm(retry.reused, SALE_ALREADY_REGISTERED_MESSAGE)).toBe(true)
  })

  it('no avisa con claves nuevas aunque el back responda venta existente, ni con reutilizadas y venta nueva', () => {
    const t = createSaleAttemptTracker()
    const fresh = t.begin('intent', first)
    expect(t.confirm(fresh.reused, SALE_ALREADY_REGISTERED_MESSAGE)).toBe(false)
    expect(t.confirm(true, 'Sale registered')).toBe(false)
    expect(t.confirm(true, undefined)).toBe(false)
  })
})

describe('F-01/R1: la huella ignora refCodePid (id aleatorio por línea)', () => {
  const vars = (refCodePid: string, cantProducts = 2) => ({ input: [{ pId: 'p1', cantProducts, refCodePid, dataExtra: [{ exPid: 'e1', refCodePid: `${refCodePid}-x` }] }], pCodeRef: SALE_INTENT_PLACEHOLDER.code })

  it('misma venta con refCodePid distintos produce la misma huella', () => {
    expect(saleIntentFingerprint(vars('AAA'))).toBe(saleIntentFingerprint(vars('BBB')))
  })

  it('un cambio real de línea produce otra huella', () => {
    expect(saleIntentFingerprint(vars('AAA', 2))).not.toBe(saleIntentFingerprint(vars('AAA', 3)))
  })

  it('el reintento tras reconstruir el carrito reutiliza las claves', () => {
    const t = createSaleAttemptTracker()
    t.begin(saleIntentFingerprint(vars('AAA')), { code: 'A1', cartRef: 'C1' })
    expect(t.begin(saleIntentFingerprint(vars('BBB')), { code: 'B2', cartRef: 'C2' })).toEqual({ keys: { code: 'A1', cartRef: 'C1' }, reused: true })
  })
})

describe('F-01/R2: intento persistido en storage por tienda', () => {
  const KEY = 'pos:unconfirmed-sale:s1'
  const memoryStorage = (): SaleAttemptStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>()
    return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) }, removeItem: k => { data.delete(k) } }
  }
  const first: SaleAttemptKeys = { code: 'A1', cartRef: 'CART-A1' }
  const second: SaleAttemptKeys = { code: 'B2', cartRef: 'CART-B2' }
  const intent = JSON.stringify({ cliId: 'cliente-123', input: [{ pId: 'p1' }] })

  it('persiste solo hash + claves (sin el JSON de la huella) y una recarga reutiliza las claves', () => {
    const store = memoryStorage()
    createSaleAttemptTracker(() => store, KEY).begin(intent, first)
    const raw = store.data.get(KEY) ?? ''
    expect(JSON.parse(raw)).toEqual({ fingerprint: hashSaleIntent(intent), keys: first })
    expect(raw).not.toContain('cliente-123')
    expect(createSaleAttemptTracker(() => store, KEY).begin(intent, second)).toEqual({ keys: first, reused: true })
  })

  it('confirm y reset borran el intento persistido', () => {
    const store = memoryStorage()
    const t = createSaleAttemptTracker(() => store, KEY)
    t.begin(intent, first)
    t.confirm(false, 'ok')
    expect(store.data.has(KEY)).toBe(false)
    t.begin(intent, first)
    t.reset()
    expect(store.data.has(KEY)).toBe(false)
    expect(createSaleAttemptTracker(() => store, KEY).begin(intent, second)).toEqual({ keys: second, reused: false })
  })

  it('otra tienda no ve el intento', () => {
    const store = memoryStorage()
    createSaleAttemptTracker(() => store, KEY).begin(intent, first)
    expect(createSaleAttemptTracker(() => store, 'pos:unconfirmed-sale:s2').begin(intent, second).reused).toBe(false)
  })

  it('valor corrupto o incompleto se descarta y se borra', () => {
    for (const bad of ['{no-json', 'null', JSON.stringify({ fingerprint: hashSaleIntent(intent), keys: { code: '', cartRef: 'c' } }), JSON.stringify({ fingerprint: hashSaleIntent(intent), keys: { code: 'A1' } })]) {
      const store = memoryStorage()
      store.data.set(KEY, bad)
      expect(createSaleAttemptTracker(() => store, KEY).begin(intent, second)).toEqual({ keys: second, reused: false })
    }
  })

  it('storage que lanza degrada a memoria sin romper', () => {
    const throwing = (): SaleAttemptStorage => { throw new Error('SecurityError') }
    const t = createSaleAttemptTracker(throwing, KEY)
    expect(t.begin(intent, first)).toEqual({ keys: first, reused: false })
    expect(t.begin(intent, second)).toEqual({ keys: first, reused: true })
    expect(() => t.reset()).not.toThrow()
    const failingWrites: SaleAttemptStorage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded') }, removeItem: () => { throw new Error('x') } }
    const w = createSaleAttemptTracker(() => failingWrites, KEY)
    w.begin(intent, first)
    expect(w.begin(intent, second).reused).toBe(true)
  })
})

describe('F-01/R3: venta ya registrada no se anuncia como éxito genérico', () => {
  it('detecta la venta existente solo con éxito + mensaje exacto del back', () => {
    expect(isAlreadyRegisteredSale(true, SALE_ALREADY_REGISTERED_MESSAGE)).toBe(true)
    expect(isAlreadyRegisteredSale(true, 'Venta registrada')).toBe(false)
    expect(isAlreadyRegisteredSale(false, SALE_ALREADY_REGISTERED_MESSAGE)).toBe(false)
  })

  it('aviso warning en español, con o sin reutilización; ninguno si no es venta existente', () => {
    const replayed = alreadyRegisteredSaleNotice(SALE_ALREADY_REGISTERED_MESSAGE, 'A1', true)
    expect(replayed).toEqual({ title: 'Venta ya registrada', backgroundColor: 'warning', description: 'Esta venta ya estaba registrada (A1). No se registró una nueva; verifica antes de cobrar de nuevo.' })
    expect(alreadyRegisteredSaleNotice(SALE_ALREADY_REGISTERED_MESSAGE, 'A1', false)?.description).toBe('La referencia A1 ya estaba registrada. No se registró una venta nueva; verifica antes de cobrar.')
    expect(alreadyRegisteredSaleNotice('ok', 'A1', true)).toBeNull()
  })
})

describe('la huella ignora lo que el catálogo cambia sin cambiar la venta', () => {
  const extra = { exPid: 'e1', quantity: 2, extraPrice: 1500, newExtraPrice: 3000, stock: 5, manageStock: true, updatedAt: '2026-12-21' }
  const option = { opExPid: 'o1', updatedAt: '2026-12-21', ExtProductFoodsSubOptionalAll: [{ opSubExPid: 's1', check: true, updatedAt: '2026-12-21' }] }
  const vars = (changes: object = {}, optional: object = option, line: object = {}) => saleIntentFingerprint(buildSaleVariables({
    cliId: 'c1', tableId: null, pendingOrderId: null, change: 0, delivery: 0, tip: 0, deliveryCheckout: null, payId: 'cash', discountType: 'PERCENT', discountValue: 0,
    totalProductsPrice: 10000, code: SALE_INTENT_PLACEHOLDER.code, shoppingCartRefCode: SALE_INTENT_PLACEHOLDER.cartRef,
    input: [{ pId: 'p1', cantProducts: 1, ProPrice: 7000, dataExtra: [{ ...extra, ...changes }], dataOptional: [optional], ...line }]
  }))

  it('existencias, control y fechas nuevas: misma venta, se reutilizan las claves', () => {
    const later = { ...option, updatedAt: '2026-12-22', ExtProductFoodsSubOptionalAll: [{ opSubExPid: 's1', check: true, updatedAt: '2026-12-22' }] }
    expect(vars({ stock: 3, manageStock: false, updatedAt: '2026-12-22' }, later)).toBe(vars())
  })

  it.each([
    ['cantidad del complemento', { quantity: 3 }, option, {}],
    ['precio del complemento', { extraPrice: 1600 }, option, {}],
    ['otro complemento', { exPid: 'e2' }, option, {}],
    ['otra opción', {}, { ...option, ExtProductFoodsSubOptionalAll: [{ opSubExPid: 's2', check: true }] }, {}],
    ['cantidad del producto', {}, option, { cantProducts: 2 }],
    ['precio del producto', {}, option, { ProPrice: 8000 }]
  ])('%s: es otra venta', (_label, changes, optional, line) => {
    expect(vars(changes, optional, line)).not.toBe(vars())
  })
})

describe('H16: venta con resultado desconocido', () => {
  it.each([
    ['sin conexión', { networkError: new TypeError('Failed to fetch') }, true],
    ['error 502 del servidor', { networkError: { statusCode: 502 } }, true],
    ['respuesta 200 ilegible', { networkError: { statusCode: 200 } }, true],
    ['rechazo 400', { networkError: { statusCode: 400 } }, false],
    ['error de GraphQL', { graphQLErrors: [{ message: 'Sin permiso' }], networkError: null }, false],
    ['error sin detalle', new Error('x'), false],
    ['nada', null, false]
  ])('%s → %s', (_name, error, expected) => {
    expect(isSaleOutcomeUnknown(error)).toBe(expected)
  })

  it('dice que pudo quedar registrada, dónde revisar y cómo reintentar', () => {
    const { description } = unknownSaleOutcomeNotice('T-1')
    expect(description).toContain('la venta T-1 puede haber quedado registrada')
    expect(description).toContain('Revisa Ventas')
    expect(description).toContain('reintenta sin cambiar nada')
    expect(unknownSaleOutcomeNotice(undefined).description).toContain('la venta puede haber')
  })
})
