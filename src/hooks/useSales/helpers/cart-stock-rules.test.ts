import { addToCartFunc } from './add-product.utils'
import { handleChangeNumber } from './handleChangeNumber.utils'
import { incrementProductQuantity } from './increment-product-quantity.utils'
import { withOwnReservation } from './own-reservation.utils'
import { withFreshStock, withFreshTaxFields } from './pricing-mismatch.utils'
import { saleLimit } from './sellable-stock.utils'

const notify = jest.fn()
const empty = { PRODUCT: [], totalAmount: 0, counter: 0 } as any
const add = (state: any, product: any) => addToCartFunc({ state, action: { payload: product } as any, product, sendNotification: notify, sendAlertStock: stock => { notify({ stock }) } })
const plus = (state: any, products: any[], ownReservation = {}) => incrementProductQuantity({ state, productId: 'p', productsFood: products, ownReservation, sendNotification: notify })
const type = (state: any, value: number, products: any[], own = {}) => handleChangeNumber(state, { payload: { id: 'p', value } } as any, products, notify, own)
const quantity = (state: any) => state.PRODUCT[0]?.ProQuantity ?? 0

/** Preparado al momento: el servidor guarda 0 existencias y no lleva la cuenta. */
const onDemand = { pId: 'p', pName: 'Almuerzo', ProPrice: 15000, stock: 0, availableStock: 0, manageStock: false } as any
/** Por tandas o comprado: 5 físicas, 2 apartadas en mesas. */
const counted = { pId: 'p', pName: 'Gaseosa', ProPrice: 3000, stock: 5, reservedStock: 2, availableStock: 3, manageStock: true } as any

beforeEach(() => { notify.mockClear() })

describe('reglas de existencias en el carrito', () => {
  it('preparado al momento: se agrega, se suma y se escribe sin límite aunque tenga 0', () => {
    let cart = add(empty, onDemand)
    expect(quantity(cart)).toBe(1)
    cart = plus(add(cart, onDemand), [onDemand])
    expect(quantity(cart)).toBe(3)
    cart = type(cart, 40, [onDemand])
    expect(cart.PRODUCT[0]).toMatchObject({ ProQuantity: 40, ProPrice: 600000 })
    expect(notify).not.toHaveBeenCalled()
  })

  it('con inventario en 0 no entra al carrito', () => {
    expect(quantity(add(empty, { ...counted, stock: 0, availableStock: 0, reservedStock: 0 }))).toBe(0)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sin stock' }))
  })

  it('las tres vías se detienen en lo disponible, no en lo físico', () => {
    let cart = add(add(add(empty, counted), counted), counted)
    expect(quantity(cart)).toBe(3)
    expect(quantity(add(cart, counted))).toBe(3)
    expect(notify).toHaveBeenLastCalledWith({ stock: 3 })
    expect(quantity(plus(cart, [counted]))).toBe(3)
    cart = type(cart, 5, [counted])
    expect(quantity(cart)).toBe(3)
  })

  it('lo apartado por la orden retomada cuenta para este carrito', () => {
    const cart = add(add(add(empty, counted), counted), counted)
    expect(quantity(plus(cart, [counted], { p: 2 }))).toBe(4)
    expect(quantity(type(cart, 9, [counted], { p: 2 }))).toBe(5)
  })

  it('una línea que no está en la página visible del catálogo se puede cambiar y conserva su límite', () => {
    const cart = add(empty, counted)
    expect(plus(cart, []).PRODUCT[0]).toMatchObject({ ProQuantity: 2, ProPrice: 6000 })
    expect(quantity(type(cart, 9, []))).toBe(3)
  })

  it('una línea de mesa consume su propia reserva: su límite es lo físico', () => {
    const cart = { ...empty, PRODUCT: [{ pId: 'p', pName: 'Gaseosa', unitPrice: 3000, ProPrice: 6000, ProQuantity: 4, fromTableSession: true }] }
    expect(quantity(plus(cart, [counted]))).toBe(5)
  })
})

describe('control de inventario sin dato', () => {
  it('ausente o null es controlado; solo false quita el límite', () => {
    expect(saleLimit({ stock: 0 })).toBe(0)
    expect(saleLimit({ manageStock: undefined, stock: 0 })).toBe(0)
    expect(saleLimit({ manageStock: null, stock: 0 })).toBe(0)
    expect(saleLimit({ manageStock: null, stock: 4 })).toBe(4)
    expect(saleLimit({ manageStock: false, stock: 0 })).toBe(Infinity)
  })

  it('la línea agregada sin ese dato conserva su límite fuera de la página', () => {
    const { manageStock: _omitted, ...unknown } = counted
    const cart = add(empty, unknown)
    expect(cart.PRODUCT[0].manageStock).toBe(true)
    expect(quantity(type(cart, 9, []))).toBe(3)
  })

  it('una fracción no es una cantidad: la línea no cambia', () => {
    const cart = type(add(empty, counted), 2, [counted])
    expect(type(cart, 1.5, [counted])).toBe(cart)
  })
})

describe('existencias que cambian con la línea fuera de la página visible', () => {
  const fresh = (state: any, stock: object, credit = {}) => ({ ...state, PRODUCT: withFreshStock(state.PRODUCT, new Map([['p', stock]]), credit) })

  it('otra caja vendió: el límite baja sin tocar cantidad ni precio', () => {
    const cart = add(add(empty, counted), counted)
    const next = fresh(cart, { manageStock: true, stock: 2, availableStock: 2 })
    expect(next.PRODUCT[0]).toMatchObject({ ProQuantity: 2, ProPrice: 6000, stock: 2 })
    expect(quantity(plus(next, []))).toBe(2)
  })

  it('se apagó el control: se vende sin límite', () => {
    expect(quantity(type(fresh(add(empty, counted), { manageStock: false, stock: 0, availableStock: 0 }), 40, []))).toBe(40)
  })

  it('cuenta lo apartado por la orden retomada y, en una mesa, lo físico', () => {
    const cart = add(empty, counted)
    expect(fresh(cart, { manageStock: true, stock: 5, availableStock: 1 }, { p: 2 }).PRODUCT[0].stock).toBe(3)
    const table = { PRODUCT: [{ pId: 'p', ProQuantity: 4, fromTableSession: true }] }
    expect(fresh(table, { manageStock: true, stock: 5, availableStock: 1 }).PRODUCT[0].stock).toBe(5)
  })

  it('sin cambios devuelve el mismo arreglo', () => {
    const cart = add(empty, counted)
    expect(withFreshStock(cart.PRODUCT, new Map([['p', { manageStock: true, stock: 5, availableStock: 3 }]]))).toBe(cart.PRODUCT)
    expect(withFreshStock(cart.PRODUCT, new Map([['otro', { stock: 0 }]]))).toBe(cart.PRODUCT)
  })

  it('el refresco del producto editado también las trae, sin avisar un cambio de precio', () => {
    const cart = add(empty, counted)
    const { products, priceChanges } = withFreshTaxFields(cart.PRODUCT as any[], new Map([['p', { ProPrice: 3000, manageStock: false, stock: 0, availableStock: 0 }]]))
    expect(products[0]).toMatchObject({ manageStock: false, stock: 0, ProPrice: 3000 })
    expect(priceChanges).toEqual([])
  })
})

describe('bajar la cantidad cuando ya no alcanza', () => {
  const cart = { ...empty, PRODUCT: [{ pId: 'p', pName: 'Gaseosa', unitPrice: 3000, ProPrice: 15000, ProQuantity: 5, manageStock: true, stock: 0 }] }

  it('con 0 disponibles se puede bajar de 5 a 2, pero no subir', () => {
    expect(type(cart, 2, []).PRODUCT[0]).toMatchObject({ ProQuantity: 2, ProPrice: 6000 })
    expect(quantity(type(cart, 6, []))).toBe(5)
  })

  it('la reserva propia ya sumada en la fila de la pantalla no se suma otra vez: 5 físicas, límite 5', () => {
    const own = { p: 2 }
    const shown = withOwnReservation(counted, own)
    let state = empty
    for (let i = 0; i < 9; i++) state = add(state, withOwnReservation(shown, own))
    expect(quantity(state)).toBe(5)
  })
})
