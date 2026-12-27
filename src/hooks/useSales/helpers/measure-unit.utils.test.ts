import { addToCartFunc } from './add-product.utils'
import { repriceCartAfterMutation } from './cart-integrity.utils'
import { incrementProductQuantity } from './increment-product-quantity.utils'
import { withFreshStock, withFreshTaxFields } from './pricing-mismatch.utils'
import { tableSessionToCart } from './table-session-cart.utils'

const empty = { PRODUCT: [], counter: 0, totalAmount: 0 }
const add = (state: any, product: any) => addToCartFunc({ state, action: { payload: product } as any, product, sendAlertStock: () => undefined })
const lb = { pId: 'p', pName: 'Lomo', ProPrice: 10000, manageStock: false, measureUnit: 'POUND' }
const kg = { ...lb, ProPrice: 20000, measureUnit: 'KILOGRAM' }

describe('la unidad de medida acompaña al precio en el carrito', () => {
  it('se guarda al agregar y no se inventa', () => {
    expect((add(empty, lb) as any).PRODUCT[0].measureUnit).toBe('POUND')
    expect((add(empty, { ...lb, measureUnit: null }) as any).PRODUCT[0]).not.toHaveProperty('measureUnit')
  })

  it('al agregar otra con el producto cambiado de libra a kilo cambian precio y unidad', () => {
    expect((add(add(empty, lb), kg) as any).PRODUCT[0]).toMatchObject({ ProQuantity: 2, unitPrice: 20000, ProPrice: 40000, measureUnit: 'KILOGRAM' })
  })

  // Con el recálculo que hace el reducer: manda el precio unitario de la línea hasta que se refresca.
  it('cambiar la cantidad conserva precio unitario y unidad, sin mezclar libra con kilo', () => {
    const plus = repriceCartAfterMutation(incrementProductQuantity({ state: add(empty, lb), productId: 'p', productsFood: [kg] })) as any
    expect(plus.PRODUCT[0]).toMatchObject({ ProQuantity: 2, unitPrice: 10000, ProPrice: 20000, measureUnit: 'POUND' })
  })

  it('fuera del catálogo en pantalla la línea conserva la suya', () => {
    expect(incrementProductQuantity({ state: add(empty, lb), productId: 'p', productsFood: [] }).PRODUCT[0].measureUnit).toBe('POUND')
  })

  it('el refresco la actualiza o la quita aunque el precio no cambie, y sin cambios devuelve el mismo carrito', () => {
    const cart = [{ pId: 'p', unitPrice: 10000, ProPrice: 10000, ProQuantity: 1, measureUnit: 'POUND' }]
    const refresh = (product: object) => withFreshTaxFields(cart, new Map([['p', { ProPrice: 10000, ...product }]]))
    expect(refresh({ measureUnit: 'KILOGRAM' }).products[0].measureUnit).toBe('KILOGRAM')
    expect(refresh({ measureUnit: null }).products[0].measureUnit).toBeNull()
    expect(refresh({ measureUnit: 'KILOGRAM' }).priceChanges).toEqual([])
    expect(refresh({ measureUnit: 'POUND' }).products).toBe(cart)
    expect(refresh({}).products).toBe(cart)
  })

  it('el evento de existencias no la toca', () => {
    const cart = [{ pId: 'p', stock: 5, manageStock: true, measureUnit: 'POUND' }]
    expect(withFreshStock(cart, new Map([['p', { stock: 3, manageStock: true }]]))[0]).toMatchObject({ stock: 3, measureUnit: 'POUND' })
  })

  it('pasa de la cuenta de mesa al cobro', () => {
    const item = { pId: 'p', productName: 'Lomo', quantity: 2, unitPrice: '10000', status: 'ACTIVE' }
    expect(tableSessionToCart([{ ...item, product: { measureUnit: 'POUND' } }])[0].measureUnit).toBe('POUND')
    expect(tableSessionToCart([item])[0].measureUnit).toBeNull()
  })
})
