import { formatMinor, minor, moneyNumber } from 'exact-cart-totals'
import { canSelectMore, findSelectionError, ruleFromGroup } from '../../utils/optionalSelection'
import { resolveFinancialMethod, paymentChoices, verifyCheckoutAmounts, paymentGate } from './helpers/checkout-readiness'
import { resolveSessionPaymentMethods } from './helpers/session-payment-methods'
import { exactMerchandise, exactTaxAddedMinor } from './helpers/exact-merchandise'
import { cartFiscalStatus, taxContextIssue, withCartTaxes, type LineTaxCategory, type LineTaxProfile } from './helpers/line-tax.utils'
import { useStoreTaxProfile, useTaxCategories } from '../useTaxes'
import { onCatalogUnitsRemoved, onCatalogUnitsUpdated, onUnitsAvailability } from '../useInventoryAvailability/cache'
import { planCatalogRemoval } from './helpers/catalog-removal.utils'
import { cartAffectedByCatalogUpdate } from './helpers/catalog-update.utils'
import { useCashPOS, SALE_PAYMENT_EVIDENCE, useCashSessionPaymentPolicy } from '../useCashManagement'
import { cashRoundingChoice, cashRoundingDirectionOf, cashRoundingOffer, verifyPhysicalCheckout, type CashRoundingDirection } from '../useCashManagement/checkout'
import { REGISTER_SALE_WITH_CASH } from './cash-sale.mutation'
import { useWalletCheckout, type WalletCheckout, type WalletManualPayment, type WalletMode } from '../useWalletPayments'
import { createPendingOrderKey, linkAfterRejection, NEW_ORDER_VERSION, pendingIssueBlock, pendingIssueOf, type PendingLink, pendingSaveBlock, readPendingLink, takeLegacyPendingLink } from './helpers/pending-link.utils'
import { type FreshProduct, isPricingMismatch, PRICING_CHANGED_MESSAGE, pricingRefreshMessage, type StockFields, withFreshStock, withFreshTaxFields } from './helpers/pricing-mismatch.utils'
import { type TableSessionCartItem, tableSessionToCart } from './helpers/table-session-cart.utils'
import { allowedQuantity, saleLimit } from './helpers/sellable-stock.utils'
import { cartSignature, stockWarnings } from './helpers/stock-warning.utils'
import { setStockOrigin } from './helpers/stock-origin.utils'
import { toExtraInput, toOptionalInput, toSaleLineInput } from './helpers/extra-input.utils'
import { extraUnits, reservationCredit, withExtraLimits, withFreshExtras, withOwnReservation } from './helpers/own-reservation.utils'
import { roundingApplies, roundingSignature, useCashRoundingConsent } from './helpers/useCashRoundingConsent'
import { AUTHORIZATION_REFERENCE_KINDS, buildPaymentAttempt, dropWalletMarker, keepWalletMarker, keptWalletMarker, keptWalletMarkers, mayBeWallet, walletMarkerKey, paymentVariables, readMarker, assertPaymentEvidence, classifySaleResponse, type PaymentAttempt, type PendingMarker } from './helpers/cash-sale-attempt'
import {
  useApolloClient,
  useLazyQuery,
  useMutation
} from '@apollo/client'
import {
  useCallback,
  useEffect,
  useReducer,
  useMemo,
  useRef,
  useState
} from 'react'


import { Cookies } from '../../cookies'
import { RandomCode, getCurrentDomain } from '../../utils'
import { generateTicket } from '../../utils/generateCode'
import { useCatWithProduct } from '../useCatWithProduct'
import { CatProductWithProduct, GetCatProductsWithProductResponse } from '../useCatWithProduct/types'
import { useFormatDate } from '../useFormatDate'
import { useLogout } from '../useLogout'
import {
  PRODUCT_DELETED_FROM_CART_EVENT,
  useFindProductByBarcode,
  useGetOneProductsFood,
  useProductsFood
} from '../useProductsFood'
import {
  GET_ALL_EXTRA_PRODUCT,
  GET_EXTRAS_PRODUCT_FOOD_OPTIONAL,
  GET_ONE_PRODUCTS_FOOD
} from '../useProductsFood/queriesStore'
import { useStore } from '../useStore'
import { useGetAllPaymentMethods } from '../usePaymentMethod/useGetAllPaymentMethods'
import { useDeliveryCheckout, REGISTER_SALE_WITH_DELIVERY, pendingDeliveryValue, restoreNeedsSelection, type DeliveryDraft } from '../useDeliveryCheckout'
import { adjustLineQuantity, planStockShortfallAdjust, type SaleErrorLike, type StockShortfall, stockShortfallOf } from './helpers/stock-shortfall.utils'
import { splitPayment, type SplitChoice } from './helpers/split-payment'
import { calculateCashCheckout, type CashCheckoutInfo, type CashReceivedMode } from './helpers/cash-checkout.utils'
import { hasTableLines, orphanTableCartBlock, TABLE_CART_DROPPED, tableCartSaveBlock } from './helpers/table-cart-guard.utils'
import { buildSaleVariables, isSaleOutcomeUnknown, unknownSaleOutcomeNotice, alreadyRegisteredSaleNotice, createSaleAttemptTracker, isAlreadyRegisteredSale, SALE_INTENT_PLACEHOLDER, saleAmountsIssue, saleCartBlock, saleCheckoutBlock, saleIntentFingerprint, salePreflightBlock, type SaleAttemptKeys } from './helpers/sale-submission.utils'
import { auditCart, auditPayloadSubtotal, repriceCartAfterMutation, validateDiscountPayload } from './helpers/cart-integrity.utils'
import { cartLinesTotal, multiplyMoneyCents, settledExtrasTotal, sumMoneyCents } from './helpers/money-minor.utils'
import { clearNonCashChange, dispatchWithPaymentChange, hasUnresolvedChange, paymentChangeForMutation, resolveSelectedPaymentKind } from './helpers/payment-kind.utils'

// import { updateExistingOrders } from '../useUpdateExistingOrders'

import { addToCartFunc } from './helpers/add-product.utils'
import { applyDiscountToCart, getDiscountableSubtotal, reconcileUnavailableDiscount, reapplyActiveDiscount, TypeDiscount, type CartLineTaxes } from './helpers/apply-discount-to-cart.utils'
import { COURTESY_FORBIDDEN_MESSAGE, discountPolicyViolation, type DiscountPolicy } from './helpers/discount-policy.utils'
import { initialStateSales, SalesActionTypes } from './helpers/constants'
import { decrementExtra, removeExtra } from './helpers/extras.utils'
import { filterChecked } from './helpers/filterChecked'
import { handleAddProduct } from './helpers/handleAddProduct.utils'
import { findProductByBarcode, normalizeBarcode } from './helpers/resolveProductByBarcode.utils'
import {
  processBarcode,
  type DedupRef,
  type ProcessBarcodeOutcome
} from './helpers/processBarcode.utils'
import { handleChangeNumber } from './helpers/handleChangeNumber.utils'
import { handleCommentProduct } from './helpers/handleCommentProduct'
import { handleRemoveComment } from './helpers/handleRemoveComment.utils'
import { handleToggleEditingStatus } from './helpers/handleToggleEditingStatus.utils'
import { handleUpdateAllExtraAndOptional } from './helpers/handleUpdateAllExtraAndOptional.utils'
import { filterSelectedOptionals, restoreOptionalSelection, toggleOptionalSelection } from './helpers/selected-optionals.utils'
import { incrementProductQuantity } from './helpers/increment-product-quantity.utils'
import { initializer } from './helpers/initializer.utils'
import { paymentMethod } from './helpers/paymentMethod.utils'
import { recalculateCounter } from './helpers/recalculateCounter.utils'
import { handleRemoveProduct } from './helpers/remove-product.utils'
import { searchedInput } from './helpers/searchedInput'
import { sendAlertStock } from './helpers/sendAlertStock.utils'
import { toggleFreeProducts } from './helpers/toggleFreeProducts'
import { updateStockCacheAfterSale } from './helpers/update-stock-cache.utils'
import {
  CREATE_SHOPPING_CARD_TO_USER_STORE,
  GET_ALL_COUNT_SALES
} from './queries'
import { SalesReducerAction, SalesState, ValuesState } from './types'
import { UseSalesProps } from './types/use-sales.types'
import { useGetSale } from './useGetSale'
import { usePendingOrders } from './usePendingOrders'
import type { PendingOrder, CreatePendingOrderParams, PendingOrderCustomer } from './types/pending-orders.types'

import type { AlertBoxType, Product, ExtProductFoodOptional, ExtProductFoodsAll } from 'typesdefs'
import { stripTypename } from '@apollo/client/utilities'
export { SalesActionTypes } from './helpers/constants'
export type { DiscountPolicy } from './helpers/discount-policy.utils'

/** Importe con signo desde unidades menores (moneyNumber solo admite no negativos). */
const signedMoneyNumber = (value: bigint): number => value < BigInt(0) ? -moneyNumber(-value) : moneyNumber(value)

export const useSales = ({
  disabled = false,
  // router,
  sendNotification = (args) => { return args },
  setAlertBox = (args) => { return args },
  onSaleSuccess = (args) => { return args },
  onSaleRejected = () => undefined,
  automaticCashChange: requestedAutomaticCashChange = false,
  deliveryCheckoutEnabled = false,
  cashManagementEnabled = false,
  cashPollingEnabled = false,
  productsPageSize = 100,
  discountPolicy,
  cashRoundingDirection
}: UseSalesProps & { /** StoreSettings.cashRoundingDirection: sentido que la caja propone al redondear efectivo (DOWN a favor del cliente, UP a favor del comercio). El cajero puede cambiarlo en cada venta. */ cashRoundingDirection?: CashRoundingDirection | null } & { automaticCashChange?: boolean; deliveryCheckoutEnabled?: boolean; cashManagementEnabled?: boolean; cashPollingEnabled?: boolean; productsPageSize?: number; discountPolicy?: DiscountPolicy }) => {
  const automaticCashChange = requestedAutomaticCashChange || deliveryCheckoutEnabled
  const keyToSaveData = String(process.env.NEXT_LOCAL_SALES_STORE)
  const savedSale = Cookies.get(keyToSaveData)
  const saveDataState = useMemo(() => JSON.parse(savedSale ?? '[]'), [savedSale])
  const domain = getCurrentDomain()

  const [loadingSale, setLoadingSale] = useState(false)
  const [delivery, setDelivery] = useState<boolean>(false)
  const [errorSale, setErrorSale] = useState(false)
  const { onClickLogout } = useLogout({
    setAlertBox
  })
  const [modalItem, setModalItem] = useState(false)
  const [openCommentModal, setOpenCommentModal] = useState(false)
  const [search, setSearch] = useState('')
  const [categories, setCategories] = useState<CatProductWithProduct[]>([])

  // loading: primera carga de las pestañas de categoría (el POS muestra su marcador).
  const [, { loading: loadingCategories }] = useCatWithProduct({
    includeProducts: false,
    callback: (data: GetCatProductsWithProductResponse) => {

      if (!data?.getCatProductsWithProduct?.catProductsWithProduct) {
        return setCategories([])
      }

      return setCategories(
        data.getCatProductsWithProduct.catProductsWithProduct || []
      )
    }
  })

  const [currentPage, setCurrentPage] = useState<number>(1)
  const [totalProductPrice, setTotalProductPrice] = useState<number>(0)
  const [showMore, setShowMore] = useState(productsPageSize)
  const [inputValue, setInputValue] = useState<string>('')

  const [print, setPrint] = useState<boolean>(false)
  const [errors, setErrors] = useState<Record<string, unknown>>({})

  const initialValuesState: ValuesState = {
    change: '',
    cliId: '',
    comment: '',
    tableId: '',
    valueDelivery: ''
  }
  const [values, setValues] = useState<ValuesState>(initialValuesState)
  const [cashReceived, setCashReceived] = useState('')
  const [cashReceivedMode, setCashReceivedMode] = useState<CashReceivedMode>('manual')
  // PAY-5: referencia del datáfono o de la transferencia; viaja en el marcador para reintentos idénticos.
  const [authorizationReference, setAuthorizationReference] = useState('')
  // Venta con dos medios: la parte que no cobra el medio elegido.
  const [splitChoice, setSplitChoice] = useState<SplitChoice>({ payId: '', amount: '' })
  /** Abono opcional para el primer QR, en pesos; vacío cobra todo el saldo. */
  const [walletAmount, setWalletAmount] = useState('')
  // Propina voluntaria (Ley 1935): por defecto 0; solo la fija una elección explícita del cliente.
  const [tip, setTipState] = useState(0)
  // RT-04-01: limpiar el efectivo NO borra la referencia (al cambiar total, propina o descuento quedaba vacía en silencio).
  const clearCashReceived = useCallback(() => {
    setCashReceived('')
    setCashReceivedMode('manual')
  }, [])
  /** Nuevo contexto de cobro (otro medio, venta terminada, carrito limpio o restaurado): efectivo y referencia. */
  const clearCheckoutInputs = useCallback(() => {
    clearCashReceived()
    setAuthorizationReference('')
    setSplitChoice({ payId: '', amount: '' })
    setWalletAmount('')
  }, [clearCashReceived])

  const [dataStore] = useStore()
  const { createdAt, idStore } = dataStore ?? {
    createdAt: null,
    idStore: null
  }
  const [code, setCode] = useState<(null | string)>(null)
  const [openCurrentSale, setOpenCurrentSale] = useState(null)
  const [oneProductToComment, setOneProductToComment] = useState<Partial<Product>>({})
  const { yearMonthDay } = useFormatDate({ date: createdAt })
  const [handleGetOneProduct] = useGetOneProductsFood()
  // Búsqueda por código de barras contra el backend real (tenant-scoped).
  const { findByBarcode } = useFindProductByBarcode()
  // Ref de deduplicación para el controlador central de escaneo. Evita que una
  // sola lectura física (rebote de cámara, doble callback, StrictMode) agregue
  // varias unidades, sin impedir que el usuario escanee de nuevo a propósito.
  const barcodeDedupRef = useRef<DedupRef>({ code: '', at: 0 })
  const [valuesDates, setValuesDates] = useState(() => {
    return { fromDate: yearMonthDay, toDate: '' }
  })

  const [product, setProduct] = useState<{ PRODUCT: { pId: string | null } }>({
    PRODUCT: {
      pId: null
    }
  })

  // Variables de filtro aplicadas desde el modal (categorías, orden, precio, estado).
  // Genéricas: provienen de buildFilterVariables(selection) en el front.
  const [appliedFilters, setAppliedFilters] = useState<{
    categories?: string[]
    orderBy?: string[]
    priceMin?: number | null
    priceMax?: number | null
    pState?: number
  }>({})

  const [loadingExtraProduct, setLoadingExtraProduct] = useState(false)
  const [dataOptional, setDataOptional] = useState<ExtProductFoodOptional[]>([])
  const productOptionsRequestRef = useRef(0)
  const [dataExtra, setDataExtra] = useState<ExtProductFoodsAll[]>([])
  /** Last sale rejected by stock: shown until the user adjusts the line or dismisses it. */
  const [stockShortfall, setStockShortfall] = useState<StockShortfall | null>(null)
  /** H7: asignado más abajo (necesita client y data); renderSaleResponse se define antes. */
  const refreshPricingRef = useRef<() => Promise<void>>(async () => undefined)
  /**
   * Renderiza el resultado de `registerSalesStore` (éxito o error de negocio).
   *
   * Se extrae a una función porque la misma respuesta puede llegar por dos vías:
   *  - `onCompleted`, cuando la mutación responde sin `graphQLErrors`.
   *  - `onError`, cuando GraphQL adjunta `graphQLErrors` (p. ej. un error de
   *    serialización del backend en `context.value`) pero igual trae el `data`
   *    parcial con el `errors[]` de negocio (stock insuficiente, etc.).
   *
   * Con esto el usuario siempre ve el detalle real ("Stock insuficiente para el
   * producto X. Solicitado: 4, disponible: 1.") en lugar del genérico
   * "ha ocurrido un error".
   *
   * @param response Objeto `registerSalesStore` de la respuesta.
   * @returns `true` si la venta fue exitosa.
   */
  const renderSaleResponse = (response: {
    success?: boolean | null
    message?: string | null
    errors?: Array<{ message?: string; type?: string; context?: SaleErrorLike['context'] }> | null
  } | null | undefined): boolean => {
    const isSuccess = Boolean(response?.success)
    setStockShortfall(isSuccess ? null : stockShortfallOf(response?.errors))
    const rawMessage = `${response?.message ?? ''}`

    // El backend devuelve un `errors[]` estructurado (por ejemplo, cuando un
    // producto manejado por stock se quedó sin inventario y la venta se
    // bloqueó). Construimos una descripción legible concatenando esos
    // mensajes; si no hay `errors`, caemos al `message` general.
    const backendErrors: Array<{ message?: string; type?: string }> =
      Array.isArray(response?.errors) ? response.errors : []
    const errorsDescription = backendErrors
      .map((err: { message?: string }) => err?.message)
      .filter((msg: unknown): msg is string => typeof msg === 'string' && msg.length > 0)
      .join('\n')
    // Cancelada o borrada en otro lado: se desvincula y el reintento es una venta nueva. Ya cobrada o cambiada:
    // sigue vinculada y bloqueada hasta que el cajero decida (repetir «Cobrar» nunca vende dos veces).
    const pendingRejection = linkAfterRejection(pendingLinkRef.current, isSuccess ? [] : backendErrors)
    if (pendingRejection.message !== null) updatePendingLink(pendingRejection.link)
    // H7: total desactualizado → refresca catálogo, perfil fiscal y el impuesto efectivo del carrito.
    const pricingChanged = !isSuccess && isPricingMismatch(backendErrors)
    if (pricingChanged) void refreshPricingRef.current()
    const description = pendingRejection.message !== null
      ? pendingRejection.message
      : pricingChanged
        ? PRICING_CHANGED_MESSAGE
        : !isSuccess && errorsDescription
        ? errorsDescription
        : (rawMessage || 'Lo sentimos, ocurrió un error')

    // El estado de stock insuficiente es una regla de negocio (no un fallo
    // técnico), así que se notifica como 'warning'; cualquier otro fallo va
    // como 'error' y el éxito como 'success'.
    const hasStockError = backendErrors.some((err: { type?: string }) =>
      typeof err?.type === 'string' && err.type.startsWith('stock.')
    )
    const backgroundColor = hasStockError || pendingRejection.message !== null || pricingChanged
      ? 'warning'
      : 'error'

    // F-01/R3: an existing sale is not a new success; the submit flow emits the only (warning) notice.
    // El aviso de éxito también lo da el envío, que conoce la referencia de la venta.
    if (!isAlreadyRegisteredSale(isSuccess, response?.message)) {
      if (!isSuccess) {
        sendNotification({
          backgroundColor,
          title: hasStockError ? 'Sin stock' : 'Error',
          description
        })
      }
      setAlertBox({
        message: description,
        type: (isSuccess ? 'success' : 'error') as AlertBoxType
      })
    }
    if (rawMessage === 'Token expired') {
      onClickLogout({
        refresh: true,
      })
    }
    // Solo cerramos/avanzamos la venta cuando realmente fue exitosa, para que
    // el usuario pueda corregir el carrito si el backend la rechazó.
    setOpenCurrentSale(response?.success as any)
    return isSuccess
  }

  const [registerSalesStore, { loading: loadingRegisterSale }] = useMutation(
    deliveryCheckoutEnabled ? REGISTER_SALE_WITH_DELIVERY : CREATE_SHOPPING_CARD_TO_USER_STORE,
    {
      // 'all' hace que Apollo entregue el `data` parcial a `onCompleted` aunque
      // la respuesta traiga `graphQLErrors`. Esto es clave: el backend puede
      // adjuntar un error de serialización (context.value tipado como Int) y,
      // aun así, el `data.registerSalesStore.errors[]` con el detalle de stock
      // sigue presente. Sin 'all', Apollo iría directo a `onError` y se perdería
      // el mensaje real.
      errorPolicy: 'all',
      onCompleted: (data) => {
        renderSaleResponse(data?.registerSalesStore)
      },
      onError: (error: any, options) => {
        // Si GraphQL reporta errores pero igual vino el `data` parcial con el
        // `errors[]` de negocio, lo renderizamos en lugar del mensaje genérico.
        // Apollo expone ese payload en `error.graphQLErrors[i].data` o en el
        // `networkError.result.data`, según el transporte.
        const partialResponse =
          error?.graphQLErrors?.find((gqlErr: any) => gqlErr?.data?.registerSalesStore)?.data
            ?.registerSalesStore ??
          error?.networkError?.result?.data?.registerSalesStore ??
          null

        if (partialResponse) {
          renderSaleResponse(partialResponse)
          return
        }

        // Se perdió la respuesta: la venta pudo quedar. saleAttempts conserva las claves y el reintento no la duplica.
        if (isSaleOutcomeUnknown(error)) {
          sendNotification(unknownSaleOutcomeNotice(options?.variables?.pCodeRef))
          return
        }

        sendNotification({
          backgroundColor: 'error',
          title: 'Lo sentimos',
          description:
            typeof error?.message === 'string' && error.message.length > 0
              ? error.message
              : 'ha ocurrido un error'
        })
      }
    }
  )

  const [registerControlledSale, { loading: loadingControlledSale }] = useMutation(REGISTER_SALE_WITH_CASH, { errorPolicy: 'all' })
  const saleSubmissionLock = useRef(false)

  const [productFoodsOne, { data: dataProduct }] = useLazyQuery(GET_ONE_PRODUCTS_FOOD)

  const [ExtProductFoodsSubOptionalAll, { loading: loadingExtProductFoodsSubOptionalAll }] = useLazyQuery(
    GET_EXTRAS_PRODUCT_FOOD_OPTIONAL
  )

  const [ExtProductFoodsAll] = useLazyQuery(GET_ALL_EXTRA_PRODUCT)
  // Unidades que la orden retomada ya tiene apartadas (por pId). El reducer se
  // declara antes que la lista de espera, así que lo lee por ref.
  const ownReservationRef = useRef<Record<string, number>>({})
  /** Lo mismo para sus complementos, por exPid. */
  const ownExtraReservationRef = useRef<Record<string, number>>({})
  // DSC-3: el reducer necesita el impuesto por línea (bolsa incluida fuera de la base descontable).
  // Se actualiza en cada render con el perfil y el catálogo cargados (ver cartTaxes).
  const taxContextRef = useRef<{ profile: LineTaxProfile | null | undefined; categories: readonly LineTaxCategory[] }>({ profile: null, categories: [] })
  const lineTaxesOf = (products: unknown): CartLineTaxes =>
    withCartTaxes(Array.isArray(products) ? products : [], taxContextRef.current.profile, taxContextRef.current.categories).products.map(p => p.tax)

  const categoryIds = useMemo(() => {
    const checked = filterChecked(categories)
    const advanced = appliedFilters.categories ?? []
    if (advanced.length === 0) return checked
    if (checked.length === 0) return advanced

    const advancedIds = new Set(advanced)
    const matching = checked.filter(id => advancedIds.has(id))
    // GraphQL interprets an empty category array as no filter.
    return matching.length > 0 ? matching : null
  }, [categories, appliedFilters.categories])

  const [catalogProducts, {
    loading,
    loadingWithoutData,
    updating: updatingProducts,
    fetchMore,
    pagination
  }] = useProductsFood({
    search: search.length >= 4 ? search : '',
    categories: categoryIds ?? [],
    max: showMore,
    min: 0,
    page: currentPage,
    skip: categoryIds === null,
    priceMin: appliedFilters.priceMin ?? null,
    priceMax: appliedFilters.priceMax ?? null,
    orderBy: appliedFilters.orderBy,
    pState: appliedFilters.pState,
    idStore: idStore ?? '',
    callback: () => undefined
  })
  const productsFood = categoryIds === null ? [] : catalogProducts

  const handlePageChange = (pageNumber: number) => {
    if (Number.isInteger(pageNumber) && pageNumber > 0) setCurrentPage(pageNumber)
  }

  /**
   * Aplica las variables de filtro provenientes del modal y re-consulta
   * los productos. `variables` es genérico: lo produce buildFilterVariables()
   * del hook useFilterConfigs, por lo que cualquier filtro nuevo funciona sin
   * cambios aquí.
   *
   * @param variables - Variables de query (categories, orderBy, priceMin, priceMax, pState).
   */
  const handleApplyFilters = (variables: {
    categories?: string[]
    orderBy?: string[]
    priceMin?: number
    priceMax?: number
    pState?: number
  } = {}) => {
    const next = {
      categories: variables.categories ?? [],
      orderBy: variables.orderBy ?? [],
      priceMin: typeof variables.priceMin === 'number' ? variables.priceMin : null,
      priceMax: typeof variables.priceMax === 'number' ? variables.priceMax : null,
      pState: variables.pState
    }
    setAppliedFilters(next)
    setCurrentPage(1)
  }

  /**
   * Limpia todos los filtros aplicados y recarga la lista completa.
   */
  const handleClearFilters = () => {
    setAppliedFilters({})
    setCurrentPage(1)
  }

  /**
   * Toggles the `checked` field of a category with maximum performance.
   * @param {string} caId - Category ID to toggle.
   */
  const handleChangeCheck = (caId: string) => {
    setCurrentPage(1)
    setCategories((prev) => {
      if (!prev || prev.length === 0) return prev

      const index = prev.findIndex((item) => { return item.carProId === caId })
      if (index === -1) return prev // nothing to update → no rerender

      const target = prev[index]

      const updatedItem = {
        ...target,
        checked: !target.checked
      }

      const newList = [...prev] // clone array ONCE
      newList[index] = updatedItem

      return newList
    })
  }


  const handlePrint = (): void => {
    if (disabled) {
      return sendNotification({
        title: 'Error',
        description: 'Esta es la descripción',
        backgroundColor: 'error'
      })
    }
    setPrint(!print)
    return undefined
  }

  const handleChangeFilter = (value: string): void => {
    const previous = search.length >= 4 ? search : ''
    const next = value.length >= 4 ? value : ''
    if (next !== previous) setCurrentPage(1)
    setSearch(value)
  }

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement> | { target: { name: string; value: string } },
    error: boolean = false
  ) => {
    if (isCashOperationLocked()) return
    if (isCashOperationLocked()) return
    const target = (e as React.ChangeEvent<HTMLInputElement>).target as { name: string; value: string }
    const { name, value } = target
    // Reject stale callbacks/manual input when physical change does not apply.
    if (name === 'change' && (automaticCashChange || paymentKind !== 'cash')) return
    setErrors(previous => ({ ...previous, [name]: error }))
    setValues((prevValues) => {
      return {
        ...prevValues,
        [name]: value
      }
    })
  }

  const onChangeInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    return setValuesDates({ ...valuesDates, [e.target.name]: e.target.value })
  }

  const handleChangeFilterProduct = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = searchedInput(e.target.value, setInputValue)
    if (text === undefined || text === '') {
      return
    }
    // const filteredData = handleList(text)
    // setFilteredList(filteredData)
  }

  const handleComment = (product?: Product | null) => {
    if (product) {
      setOneProductToComment(product)
      setValues({
        ...values,
        comment: product?.comment ?? ''
      })
      setOpenCommentModal(true)
      return
    }
    setOpenCommentModal(false)
  }

  /**
   * Confirms the edited quantity of a product.
   *
   * Closes the editing mode and freezes the confirmed quantity as the new
   * `oldQuantity`, so a later cancel restores the right baseline. The counter
   * is recomputed from the real products (single source of truth) so it can
   * never drift — every ON_CHANGE keystroke that happened during editing is
   * reconciled here into a correct total.
   *
   * @param {SalesState} state - Current sales state.
   * @param {{ pId: string }} action - Product being confirmed.
   * @returns {SalesState} State with the product committed and counter in sync.
   */
  const handleSuccessUpdateQuantity = (
    state: SalesState,
    action: { pId: string }
  ): SalesState => {
    const pId = action?.pId

    if (!pId) {
      return state
    }

    const index = state.PRODUCT.findIndex(
      (item: Product) => item.pId === pId
    )

    if (index === -1) {
      return state
    }

    const target = state.PRODUCT[index]

    const rawQuantity = Number(target.ProQuantity)
    const confirmedQuantity =
      Number.isFinite(rawQuantity) && rawQuantity > 0
        ? rawQuantity
        : 0

    const updatedItem: Product = {
      ...target,
      editing: false,
      ProQuantity: confirmedQuantity,
      oldQuantity: confirmedQuantity
    }

    const PRODUCT = [...state.PRODUCT]
    PRODUCT[index] = updatedItem

    notifyAfterRender({
      title: 'Cantidad actualizada',
      backgroundColor: 'success',
      description: `La cantidad de ${target.pName} ha sido actualizada a ${confirmedQuantity}.`
    })

    return {
      ...state,
      PRODUCT,
      counter: recalculateCounter(PRODUCT)
    }
  }


  /**
   * Cancels the update of a product's quantity, resetting it to the previous value.
   * @param {Object} state - The current state.
   * @param {Object} payload - The payload containing the product ID.
   * @param payload.payload
   * @param payload.payload.pId
   * @returns {Object} - The new state with the updated product quantity and editing status.
   */
  const handleCancelUpdateQuantity = (
    state: SalesState,
    action: { pId: string }
  ): SalesState => {
    const pId = action?.pId

    if (!pId) {
      return state
    }

    const index = state.PRODUCT.findIndex(
      (item: Product) => item.pId === pId
    )

    if (index === -1) {
      return state
    }

    const target = state.PRODUCT[index]

    // Baseline to restore. If oldQuantity was never set (edge cases), fall back
    // to the current quantity so we never leave the product in a broken state.
    const restoredQuantity =
      Number.isFinite(Number(target.oldQuantity)) &&
        Number(target.oldQuantity) >= 0
        ? Number(target.oldQuantity)
        : Math.max(0, Number(target.ProQuantity) || 0)

    // Resolve a safe unit price. Prefer an explicit unitPrice; otherwise derive
    // it from the current line total / current quantity. This keeps ProPrice
    // consistent even when unitPrice is missing.
    const currentQuantity = Number(target.ProQuantity)
    const derivedUnitPrice =
      Number.isFinite(currentQuantity) && currentQuantity > 0
        ? (Number(target.ProPrice) || 0) / currentQuantity
        : 0
    const unitPrice =
      Number.isFinite(Number(target.unitPrice)) &&
        Number(target.unitPrice) >= 0
        ? Number(target.unitPrice)
        : derivedUnitPrice

    const isFree = Boolean(target.free)

    const updatedItem: Product = {
      ...target,
      editing: false,
      ProQuantity: restoredQuantity,
      ProPrice: isFree ? 0 : restoredQuantity * unitPrice
    }

    const PRODUCT = [...state.PRODUCT]
    PRODUCT[index] = updatedItem

    // Recompute the counter from the real cart so the badge number stays
    // in sync after the edit is discarded.
    return {
      ...state,
      PRODUCT,
      counter: recalculateCounter(PRODUCT)
    }
  }

  // The reducer runs while React renders: notifying there updates another component mid-render, and
  // StrictMode runs it twice. Notices leave after the render, once each.
  const reducerNotices = useRef(new Map<string, Parameters<typeof sendNotification>[0]>())
  const notifyAfterRender: typeof sendNotification = notice => {
    const pending = reducerNotices.current
    if (pending.size === 0) {
      queueMicrotask(() => {
        const notices = [...pending.values()]
        pending.clear()
        notices.forEach(item => { sendNotification(item) })
      })
    }
    pending.set(JSON.stringify(notice), notice)
    return notice
  }

  const reduceProduct = (state: SalesState, action: SalesReducerAction) => {
    switch (action.type) {
      case SalesActionTypes.ADD_TO_CART:
        // Lo apartado por la orden retomada es de este carrito: cuenta como vendible.
        const credited = withOwnReservation(action.payload, ownReservationRef.current)
        return addToCartFunc({
          state,
          action: { ...action, payload: credited },
          product: credited,
          sendAlertStock: stock => {
            return sendAlertStock(stock, notifyAfterRender)
          },
          sendNotification: notifyAfterRender
        })
      case SalesActionTypes.ADD_PRODUCT:
        return {
          ...state,
          // eslint-disable-next-line
          PRODUCT: [...state?.PRODUCT, action?.payload],
        }
      case SalesActionTypes.REMOVE_PRODUCT:
        return handleRemoveProduct(state, action, productsFood)
      case SalesActionTypes.REMOVE_PRODUCT_TO_CART: {
        const nextProducts = state?.PRODUCT?.filter((t: Product) => {
          return t.pId !== action?.payload.pId
        }) ?? []
        return {
          ...state,
          PRODUCT: nextProducts,
          counter: recalculateCounter(nextProducts)
        }
      }
      case SalesActionTypes.ON_CHANGE: {
        return handleChangeNumber(
          state,
          action,
          productsFood,
          notifyAfterRender,
          ownReservationRef.current
        )
      }
      case SalesActionTypes.ADJUST_LINE_QUANTITY:
        return adjustLineQuantity(state, action.payload.pId, action.payload.quantity)
      case SalesActionTypes.UPDATE_SUCCESS_QUANTITY_EDITING_PRODUCT: {
        return handleSuccessUpdateQuantity(state, action.payload)
      }
      case SalesActionTypes.CANCEL_UPDATE_QUANTITY_EDITING_PRODUCT: {
        return handleCancelUpdateQuantity(state, action.payload)
      }
      case SalesActionTypes.REMOVE_ALL_PRODUCTS:
        setValues({
          ...values,
          comment: '',
          change: '',
          valueDelivery: ''
        })
        return {
          ...state,
          PRODUCT: [],
          sortBy: null,
          counter: 0,
          discountType: TypeDiscount.PERCENT,
          discountPercent: 0,
          discountAmount: 0,
          discountBreakdown: []
        }

      case SalesActionTypes.TOGGLE_FREE_PRODUCT: {
        // Toggle the courtesy flag first (sets the product's ProPrice to 0 or
        // restores its base price). Then re-run the active global discount over
        // the resulting cart so every total stays coherent: a product that just
        // became free leaves the discountable base, and one that stopped being
        // free rejoins it. reapplyActiveDiscount is a no-op when no discount is
        // active, so normal carts are unaffected.
        // D-12: without orders.approve a courtesy cannot be turned ON (turning it off is always allowed).
        const turningOn = !(state.PRODUCT ?? []).some((item: { pId?: unknown; free?: unknown }) => item?.pId === action.payload?.pId && item?.free === true)
        if (turningOn && discountPolicy && !discountPolicy.canApprove) {
          notifyAfterRender({ title: 'Cortesía no permitida', backgroundColor: 'warning', description: COURTESY_FORBIDDEN_MESSAGE })
          return state
        }
        const toggled = toggleFreeProducts(state, action.payload, productsFood)
        return automaticCashChange ? toggled : reapplyActiveDiscount(toggled, lineTaxesOf(toggled.PRODUCT))
      }
      case SalesActionTypes.SET_STOCK_ORIGIN:
        return setStockOrigin(state, action.payload)
      case SalesActionTypes.TOGGLE_EDITING_PRODUCT: {
        return handleToggleEditingStatus(state, action.payload)
      }
      case SalesActionTypes.INCREMENT: {
        return incrementProductQuantity({
          state,
          productId: action.id,
          productsFood,
          ownReservation: ownReservationRef.current,
          sendNotification: notifyAfterRender
        })
      }

      case SalesActionTypes.PUT_COMMENT:
        return handleCommentProduct({
          state,
          pId: action.payload as string,
          deleteValue: false,
          value: values.comment,
          sendNotification: notifyAfterRender,
          setOpenCommentModal,
          openCommentModal
        })
      case SalesActionTypes.PUT_EXTRA_PRODUCTS_AND_OPTIONAL_PRODUCT:
        return handleUpdateAllExtraAndOptional(state, {
          payload: action.payload,
          dataOptional: filterSelectedOptionals(action.dataOptional as ExtProductFoodOptional[] | undefined),
          dataExtra: (action.dataExtra as ExtProductFoodsAll[] | undefined) ?? []
        })
      case SalesActionTypes.PRICE_RANGE:
        return {
          ...state,
          priceRange: action.payload
        }
      case SalesActionTypes.SORT:
        return { ...state, sortBy: action.payload }
      case SalesActionTypes.DECREMENT:
        return {
          ...state
        }
      case SalesActionTypes.PAYMENT_METHOD: return paymentMethod(state, action)
      case SalesActionTypes.APPLY_DISCOUNT: {
        // D-12: without orders.approve the discount is capped at StoreSettings.maxDiscountPercent (the back decides).
        const capViolation = discountPolicyViolation(discountPolicy, { type: String(action.payload?.type ?? TypeDiscount.PERCENT), value: Number(action.payload?.value) }, getDiscountableSubtotal(state, lineTaxesOf(state.PRODUCT)))
        if (capViolation) {
          notifyAfterRender({ title: 'Descuento no permitido', backgroundColor: 'warning', description: capViolation })
          return state
        }
        return applyDiscountToCart(
          state,
          action.payload,
          notifyAfterRender,
          lineTaxesOf(state.PRODUCT)
        )
      }
      case SalesActionTypes.REFRESH_TAX_FIELDS: {
        const { products: PRODUCT } = withFreshTaxFields(state.PRODUCT, action.payload, ownReservationRef.current)
        return PRODUCT === state.PRODUCT ? state : { ...state, PRODUCT }
      }
      case SalesActionTypes.REFRESH_STOCK_FIELDS: {
        if (!Array.isArray(state.PRODUCT)) return state
        const PRODUCT = withFreshStock(state.PRODUCT, action.payload, ownReservationRef.current)
        return PRODUCT === state.PRODUCT ? state : { ...state, PRODUCT }
      }
      case SalesActionTypes.RESTORE_PENDING_ORDER: {
        const payload = action.payload
        const restoredProducts = Array.isArray(payload?.products)
          ? payload.products
          : []

        return {
          ...state,
          PRODUCT: restoredProducts,
          counter: recalculateCounter(restoredProducts),
          discountType: payload.discountType
            ? payload.discountType as TypeDiscount
            : TypeDiscount.PERCENT,
          discountPercent: Number.isFinite(payload.discountPercent)
            ? Math.max(0, payload.discountPercent)
            : 0,
          discountAmount: Number.isFinite(payload.discountAmount)
            ? Math.max(0, payload.discountAmount)
            : 0,
          discountBreakdown: []
        }
      }
      default:
        return state
    }
  }

  const PRODUCT = (state: SalesState, action: SalesReducerAction): SalesState => {
    const next = reduceProduct(state, action)
    // Reprice from original unit prices after every price-affecting mutation.
    // The original helper is never applied twice for APPLY_DISCOUNT itself.
    // Las existencias no cambian importes: el total queda como estaba.
    if (next.PRODUCT === state.PRODUCT || action.type === SalesActionTypes.REFRESH_STOCK_FIELDS || action.type === SalesActionTypes.SET_STOCK_ORIGIN) return next
    const lineTaxes = lineTaxesOf(next.PRODUCT)
    if (action.type === SalesActionTypes.APPLY_DISCOUNT) return reconcileUnavailableDiscount(next, lineTaxes)
    // N15: precio unitario nuevo → el descuento vigente se recalcula sobre las bases nuevas.
    if (action.type === SalesActionTypes.REFRESH_TAX_FIELDS) return repriceCartAfterMutation(next, lineTaxes)
    if (!automaticCashChange) return reconcileUnavailableDiscount(next, lineTaxes)
    switch (action.type) {
      case SalesActionTypes.ADD_TO_CART:
      case SalesActionTypes.ADD_PRODUCT:
      case SalesActionTypes.REMOVE_PRODUCT:
      case SalesActionTypes.REMOVE_PRODUCT_TO_CART:
      case SalesActionTypes.ON_CHANGE:
      case SalesActionTypes.ADJUST_LINE_QUANTITY:
      case SalesActionTypes.UPDATE_SUCCESS_QUANTITY_EDITING_PRODUCT:
      case SalesActionTypes.CANCEL_UPDATE_QUANTITY_EDITING_PRODUCT:
      case SalesActionTypes.INCREMENT:
      case SalesActionTypes.DECREMENT:
      case SalesActionTypes.PUT_EXTRA_PRODUCTS_AND_OPTIONAL_PRODUCT:
      case SalesActionTypes.TOGGLE_FREE_PRODUCT:
      case SalesActionTypes.RESTORE_PENDING_ORDER:
      case SalesActionTypes.REFRESH_TAX_FIELDS:
        return repriceCartAfterMutation(next, lineTaxes)
      default:
        return reconcileUnavailableDiscount(next, lineTaxes)
    }
  }

  const [data, dispatchReducer] = useReducer<React.Reducer<SalesState, SalesReducerAction>, SalesState>(PRODUCT, initialStateSales, initial => {
    const saved = initializer(initial)
    // La cuenta de la mesa no sobrevive a la recarga (vive en `values`): su consumo suelto no se puede cobrar.
    const restored = hasTableLines(saved.PRODUCT) ? initial : saved
    return automaticCashChange ? repriceCartAfterMutation(restored) : reconcileUnavailableDiscount(restored)
  })


  // Apollo shares the payment catalog with CreateSales; no new GraphQL fields.
  const { data: salesPaymentMethods } = useGetAllPaymentMethods()
  const cashStore = String(idStore ?? '')
  const cashControl = useCashPOS(cashStore, cashManagementEnabled, cashPollingEnabled)

  // Read session-scoped payment policy only after CashPOS confirms an OPEN session.
  // All hooks are unconditional; skip is handled by the Apollo hook itself.
  const cashSessionPaymentPolicy = useCashSessionPaymentPolicy({
    sessionId: cashControl.session?.status === 'OPEN' ? cashControl.session.id : null,
    enabled: cashManagementEnabled && cashControl.enabled && cashControl.known &&
      cashControl.session?.status === 'OPEN' && cashControl.session.openedBy === cashControl.access?.actorId
  })

  const methodResolution = resolveFinancialMethod(cashControl.methods, data.payId)
  const configuredKind = methodResolution.kind
  const allCheckoutPaymentMethods = useMemo(
    () => cashManagementEnabled && !cashControl.known && !cashControl.enabled
      ? []
      : paymentChoices(
          Array.isArray(salesPaymentMethods) ? salesPaymentMethods : [],
          cashControl.methods,
          cashControl.enabled
        ),
    [salesPaymentMethods, cashControl.methods, cashControl.enabled, cashControl.known, cashManagementEnabled]
  )

  const sessionPaymentSelection = useMemo(() => resolveSessionPaymentMethods({
    cashManagementEnabled,
    cashEnabled: cashControl.enabled,
    cashKnown: cashControl.known,
    sessionId: cashControl.session?.id ?? null,
    sessionStatus: cashControl.session?.status ?? null,
    paymentMethods: allCheckoutPaymentMethods,
    financialMethods: cashControl.methods,
    policy: cashSessionPaymentPolicy.policy,
    loading: cashSessionPaymentPolicy.loading,
    error: Boolean(cashSessionPaymentPolicy.error),
    selectedId: String(data.payId ?? '')
  }), [
    cashManagementEnabled, cashControl.enabled, cashControl.known,
    cashControl.session?.id, cashControl.session?.status, cashControl.methods,
    allCheckoutPaymentMethods, cashSessionPaymentPolicy.policy,
    cashSessionPaymentPolicy.loading, cashSessionPaymentPolicy.error, data.payId
  ])
  const checkoutPaymentMethods = sessionPaymentSelection.methods
  const sessionPaymentIssue = sessionPaymentSelection.issue
  const paymentKind: 'cash' | 'non-cash' | 'unknown' = cashControl.enabled
    ? (!configuredKind ? 'unknown' : configuredKind === 'CASH' ? 'cash' : 'non-cash')
    : resolveSelectedPaymentKind(salesPaymentMethods, data.payId)
  const cashScopeRef = useRef(cashStore)
  cashScopeRef.current = cashStore
  const cashActorRef = useRef(cashControl.access?.actorId)
  cashActorRef.current = cashControl.access?.actorId
  const storageKey = `pos:pending-cash-sale:${cashStore}`
  // F-01: last sale sent without cash control whose outcome is not confirmed (reused on an identical retry).
  // Persisted per store (hash + keys only) so a reload, which restores the cart from cookie, keeps it.
  const saleAttemptKey = cashStore ? `pos:unconfirmed-sale:${cashStore}` : ''
  const saleAttempts = useMemo(() => createSaleAttemptTracker(() => sessionStorage, saleAttemptKey), [saleAttemptKey])
  const [markerState, setMarkerState] = useState<{ scope:string; ready:boolean; marker:PendingMarker|null; error:string }>({scope:'',ready:false,marker:null,error:''})
  const markerRef = useRef<PendingMarker|null>(null)
  const attemptRef = useRef<{ marker:PaymentAttempt; variables:Record<string,unknown>; pendingOrderId:string|null; wallet?:boolean; walletMode?:WalletMode|null }|null>(null)
  const [confirmedPaymentKey, setConfirmedPaymentKey] = useState('')
  const [recoveringCash, setRecoveringCash] = useState(false)
  useEffect(() => {
    markerRef.current = null
    attemptRef.current = null
    setConfirmedPaymentKey('')
    if (!cashManagementEnabled || !cashStore) { setMarkerState({scope:cashStore,ready:!cashManagementEnabled,marker:null,error:''}); return }
    try {
      const marker=readMarker(sessionStorage.getItem(storageKey),cashStore)
      markerRef.current=marker
      setMarkerState({scope:cashStore,ready:true,marker,error:''})
    } catch (e) {
      setMarkerState({scope:cashStore,ready:true,marker:null,error:e instanceof Error?e.message:'No se pudo comprobar un cobro pendiente.'})
    }
  }, [cashStore, cashManagementEnabled, storageKey])
  // Cerrar la aplicación borra sessionStorage, pero el carrito vuelve: sin esto se podría cobrar dos veces.
  const markerActorId = cashControl.access?.actorId ?? ''
  useEffect(() => {
    if (!cashManagementEnabled || !markerActorId || markerState.scope !== cashStore || !markerState.ready || markerState.error) return
    const held=markerRef.current
    if (held && !('legacy' in held) && held.wallet===true && held.actorId!==markerActorId) {
      // El QR es de otro operador: no bloquea esta caja. Su copia lo devuelve cuando regrese; sin copia, no se suelta.
      try { keepWalletMarker(localStorage,held);sessionStorage.removeItem(storageKey) } catch { return }
      markerRef.current=null
      attemptRef.current=null
      setMarkerState({scope:cashStore,ready:true,marker:null,error:''})
      return
    }
    syncWalletMarkers.current()
  }, [cashManagementEnabled, cashStore, markerActorId, storageKey, markerState])
  const adoptWalletMarker = (marker:PaymentAttempt) => {
    // Con el almacenamiento lleno basta la memoria: lo que no puede pasar es dejar cobrar otra vez.
    try { sessionStorage.setItem(storageKey,JSON.stringify(marker)) } catch { /* sigue en localStorage */ }
    markerRef.current=marker
    setMarkerState({scope:cashStore,ready:true,marker,error:''})
  }
  const syncWalletMarkers = useRef<() => void>(() => undefined)
  syncWalletMarkers.current = () => {
    if (!cashManagementEnabled || !markerActorId || markerState.scope !== cashStore || !markerState.ready || markerState.error || markerRef.current || saleSubmissionLock.current) return
    try {
      const marker=data.PRODUCT?.length?keptWalletMarker(localStorage,cashStore,markerActorId,cartWalletReference):null
      if(marker) adoptWalletMarker(marker)
    } catch { /* sin almacenamiento, el cobro sigue en Finanzas › Cobros con QR */ }
  }
  /**
   * QR generado para el carrito en pantalla; se guarda con él y se pierde al primer cambio. Dos ventas pueden llevar los
   * mismos productos: solo esta referencia dice que el carrito es el que se pagó.
   */
  const [cartWalletReference, setCartWalletReference] = useState<string>(() => data.PRODUCT?.length && typeof saveDataState?.walletReference === 'string' ? saveDataState.walletReference : '')
  const cashStorageReady = !cashManagementEnabled || (markerState.scope===cashStore && markerState.ready)
  const cashStorageIssue = markerState.scope===cashStore ? markerState.error : ''
  const pendingCashReference = markerState.scope===cashStore ? markerState.marker?.reference ?? '' : ''
  const cashOperationLocked = saleSubmissionLock.current || (cashManagementEnabled && (!cashStorageReady || !!cashStorageIssue || !!pendingCashReference))
  const isCashOperationLocked = () => saleSubmissionLock.current || (cashManagementEnabled && (!cashStorageReady || !!cashStorageIssue || !!markerRef.current))

  // PAYMENT_METHOD must clear the real checkout fields in the same event,
  // not wait until the receipt opens or the reconciliation effect runs.
  // Keep the reducer pure and pass every other action through untouched.
  /** Cart actions are discarded while a charge is in flight or the cash storage is not ready. */
  const isCartLocked = useCallback((): boolean =>
    saleSubmissionLock.current || (cashManagementEnabled && (!cashStorageReady || !!cashStorageIssue || !!markerRef.current)),
  [cashManagementEnabled, cashStorageReady, cashStorageIssue])

  const dispatch = useCallback((action: SalesReducerAction) => {
    if (isCartLocked()) return
    if (action.type === SalesActionTypes.PAYMENT_METHOD &&
        sessionPaymentSelection.configured && sessionPaymentSelection.ready &&
        action.payload && !checkoutPaymentMethods.some(m => m.id === action.payload)) return
    if (action.type !== SalesActionTypes.PAYMENT_METHOD) setCartWalletReference('')
    if (automaticCashChange && (
      action.type === SalesActionTypes.REMOVE_ALL_PRODUCTS ||
      action.type === SalesActionTypes.RESTORE_PENDING_ORDER ||
      (action.type === SalesActionTypes.PAYMENT_METHOD && action.payload !== data.payId)
    )) clearCheckoutInputs()
    dispatchWithPaymentChange(action, salesPaymentMethods, () => {
      setValues(previous => clearNonCashChange(previous, 'non-cash'))
      setErrors(previous => previous.change ? { ...previous, change: false } : previous)
    }, dispatchReducer)
  }, [salesPaymentMethods, dispatchReducer, automaticCashChange, data.payId, clearCheckoutInputs,
    isCartLocked,
    sessionPaymentSelection.configured, sessionPaymentSelection.ready, checkoutPaymentMethods])

  // A restored order or old session may select a method excluded by the new OPEN session.
  // Clear it after policy resolution; CreateSales will select a valid default if available.
  useEffect(() => {
    if (!sessionPaymentSelection.selectedDisallowed || !data.payId) return
    dispatch({ type: SalesActionTypes.PAYMENT_METHOD, payload: '' })
  }, [sessionPaymentSelection.selectedDisallowed, data.payId, dispatch])

  useEffect(() => {
    if (paymentKind !== 'non-cash') return
    if (values.change !== '') {
      setValues(previous => clearNonCashChange(previous, paymentKind))
    }
    if (errors.change) {
      setErrors(previous => ({ ...previous, change: false }))
    }
  }, [paymentKind, values.change, errors.change])



  /**
   * Escucha las eliminaciones realizadas desde useDeleteProductsFood.
   *
   * Actualiza el reducer para evitar que el useEffect de persistencia
   * vuelva a guardar un producto que ya fue eliminado del backend.
   */
  const latestDispatch = useRef(dispatch)
  latestDispatch.current = dispatch
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleProductDeleted = (event: Event) => {
      const customEvent = event as CustomEvent<{ pId?: string }>
      const pId = customEvent.detail?.pId

      if (!pId) return

      // `dispatch` más reciente: el del primer render evalúa el bloqueo del carrito con el
      // estado inicial (caja aún sin cargar) y descartaría la acción.
      latestDispatch.current({
        type: SalesActionTypes.REMOVE_PRODUCT_TO_CART,
        payload: {
          pId,
          ProQuantity: 0
        }
      })
    }

    window.addEventListener(
      PRODUCT_DELETED_FROM_CART_EVENT,
      handleProductDeleted
    )

    return () => {
      window.removeEventListener(
        PRODUCT_DELETED_FROM_CART_EVENT,
        handleProductDeleted
      )
    }
  }, [])

  // Catálogo eliminado mientras se vende (por otra sesión o por esta). La decisión (qué se
  // quita y qué se avisa) vive en `planCatalogRemoval`.
  // - Producto: se quita de la venta y se avisa. Con el carrito bloqueado (cobro en curso o
  //   caja no lista) `dispatch` descartaría la acción: no se despacha y el aviso lo dice.
  // - Complemento: la lista abierta se actualiza al instante; si ya estaba en una línea se
  //   avisa al cajero (la línea no se altera sola: cambia el total y lo decide quien vende).
  const removalContext = useRef({ cart: data.PRODUCT, openExtras: dataExtra, openPId: product?.PRODUCT?.pId, sendNotification, isCartLocked })
  removalContext.current = { cart: data.PRODUCT, openExtras: dataExtra, openPId: product?.PRODUCT?.pId, sendNotification, isCartLocked }
  useEffect(() => onCatalogUnitsRemoved((units) => {
    const { cart, openExtras, sendNotification: notify, isCartLocked: cartLocked } = removalContext.current
    const plan = planCatalogRemoval({ units, cart, openExtras, cartLocked: cartLocked() })

    // Pasa por el mismo evento que usa la sesión que elimina.
    if (typeof window !== 'undefined') {
      for (const pId of plan.removePIds) {
        window.dispatchEvent(new CustomEvent<{ pId: string | number }>(PRODUCT_DELETED_FROM_CART_EVENT, { detail: { pId } }))
      }
    }
    if (plan.removeOpenExtraIds.length > 0) {
      const removed = new Set(plan.removeOpenExtraIds)
      setDataExtra(prev => prev.filter(extra => !removed.has(String(extra?.exPid))))
    }
    for (const notice of plan.notices) notify?.(notice)
  }), [])

  // Precio de un producto editado (socket desde otro equipo o BroadcastChannel desde otra pestaña):
  // si la venta abierta lo tiene, se reprecia con la misma rutina que tras `pricing.mismatch`
  // (relee el producto, actualiza unitario e impuesto, reaplica el descuento y avisa al cajero).
  // Socket y canal pueden llegar ambos: se agrupan en una sola relectura. Con un cobro en curso no se
  // toca el carrito; si el back recibe el precio viejo lo rechaza y el POS refresca entonces.
  const catalogUpdateTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    const unsubscribe = onCatalogUnitsUpdated((units) => {
      if (!cartAffectedByCatalogUpdate(units, removalContext.current.cart)) return
      if (catalogUpdateTimer.current !== null) clearTimeout(catalogUpdateTimer.current)
      catalogUpdateTimer.current = setTimeout(() => {
        catalogUpdateTimer.current = null
        if (removalContext.current.isCartLocked()) return
        void refreshPricingRef.current().catch(() => undefined)
      }, 300)
    })
    return () => {
      unsubscribe()
      if (catalogUpdateTimer.current !== null) clearTimeout(catalogUpdateTimer.current)
    }
  }, [])

  // Existencias o control de inventario que cambian durante la venta (otra caja vendió, se apagó el control):
  // la línea puede estar fuera de la página visible y no enterarse por el catálogo. No toca importes, así que
  // también se aplica con un cobro en curso. El aviso espera a que el carrito refleje el cambio y se omite si
  // las unidades las descontó este mismo cobro.
  const settledCart = useRef('')
  const stockWarned = useRef(new Set<string>())
  useEffect(() => { if (!data.PRODUCT?.length) { settledCart.current = ''; stockWarned.current.clear() } }, [data.PRODUCT?.length])
  useEffect(() => {
    const changed = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const warn = (): void => {
      timer = null
      const pIds = new Set(changed)
      changed.clear()
      const { cart, sendNotification: notify, isCartLocked: cartLocked } = removalContext.current
      if (cartLocked() || cartSignature(cart) === settledCart.current) return
      for (const description of stockWarnings(cart, pIds, stockWarned.current)) notify({ title: 'Cambiaron las existencias', backgroundColor: 'warning', description })
    }
    const unsubscribe = onUnitsAvailability((units) => {
      const freshOf = (type: string) => new Map<string, StockFields>(units.filter(unit => unit.unitType === type)
        .map(unit => [String(unit.unitId), { manageStock: unit.managed, stock: unit.onHand, availableStock: unit.available }]))
      const extras = freshOf('EXTRA')
      if (extras.size > 0) {
        const { cart, openPId } = removalContext.current
        setDataExtra(prev => withFreshExtras(prev, extras, row => withExtraLimits([row], openPId, cart, ownExtraReservationRef.current)[0]))
      }
      const products = freshOf('PRODUCT')
      if (products.size === 0) return
      dispatchReducer({ type: SalesActionTypes.REFRESH_STOCK_FIELDS, payload: products })
      for (const pId of products.keys()) changed.add(pId)
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(warn, 600)
    })
    return () => {
      unsubscribe()
      if (timer !== null) clearTimeout(timer)
    }
  }, [])

  // Orden en espera de la que salió el carrito. Se guarda por comercio: el carrito sobrevive a una recarga.
  const [pendingLink, setPendingLink] = useState<PendingLink | null>(() => data.PRODUCT?.length ? readPendingLink(saveDataState) : null)
  const pendingLinkRef = useRef<PendingLink | null>(pendingLink)
  const updatePendingLink = (next: PendingLink | null): void => {
    const link = next && { ...next, storeId: cashStore }
    pendingLinkRef.current = link
    setPendingLink(link)
  }
  const activePendingOrderId = pendingLink?.orderId ?? null
  const cartHasLines = Boolean(data.PRODUCT?.length)
  useEffect(() => {
    if (!cashStore) return
    // Carritos abiertos antes de guardar la orden en la cookie: su vínculo se adopta una sola vez.
    const previous = takeLegacyPendingLink(cashStore)
    if (previous && cartHasLines && !pendingLinkRef.current) return updatePendingLink(previous)
    // La orden es del comercio que la abrió: el carrito de otra sesión no la hereda.
    if (cashStore && pendingLinkRef.current?.storeId && pendingLinkRef.current.storeId !== cashStore) updatePendingLink(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cashStore])
  // Carrito vaciado: lo que se agregue después no es esa orden; cobrarlo la cerraría sin haberla cobrado.
  useEffect(() => {
    if (!cartHasLines && pendingLinkRef.current) updatePendingLink(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartHasLines])

  useEffect(() => {
    if (hasTableLines((saveDataState as { PRODUCT?: Product[] } | null)?.PRODUCT)) sendNotification(TABLE_CART_DROPPED)
    // Solo al montar: después, las líneas de mesa las pone handleLoadTableSession con su cuenta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const {
    pendingOrders,
    activePendingOrders,
    pendingOrdersCount,
    isPendingOrdersReady,
    isPendingOrdersSaving,
    isPendingOrdersLoading,
    pendingOrdersRealtime,
    canPersistPendingOrders,
    canClearPendingOrders,
    savePendingOrder,
    resumePendingOrder,
    removePendingOrder,
    updatePendingOrder: savePendingOrderChanges,
    updatePendingStatus,
    clearPendingOrders,
    persistPendingOrder,
    searchPendingOrders
  } = usePendingOrders({
    storeId: idStore ? String(idStore) : null,
    onError: (message) => {
      sendNotification({
        title: 'Orden pendiente',
        backgroundColor: 'error',
        description: message
      })
    }
  })

  const linkedOrder = pendingOrders.find(order => order.id === activePendingOrderId)
  const pendingOrderIssue = pendingIssueOf(pendingLink, linkedOrder)

  /** Cambiar la referencia desde aquí sube la versión de la orden: no es un cambio ajeno a este carrito. */
  const updatePendingOrder: typeof savePendingOrderChanges = async (orderId, changes) => {
    const saved = await savePendingOrderChanges(orderId, changes)
    const link = pendingLinkRef.current
    if (saved && link?.orderId === orderId && link.version !== null && saved.version === link.version + 1) {
      updatePendingLink({ ...link, version: saved.version })
    }
    return saved
  }

  const handleAddOptional = ({
    exOptional = null,
    codeCategory = null
  }: {
    exOptional?: string | number | null
    codeCategory?: string | number | null
    index?: number
  }) => {
    if (exOptional == null || codeCategory == null) return
    if (loadingExtraProduct) return
    const group = dataOptional.find(item => String(item?.code) === String(codeCategory))
    const sub = group?.ExtProductFoodsSubOptionalAll?.find(item => String(item?.opSubExPid) === String(exOptional))
    if (group && sub && sub.check !== true && !canSelectMore(group as never)) {
      const { max } = ruleFromGroup(group as never)
      if (max > 1) {
        sendNotification({
          title: 'Límite alcanzado',
          backgroundColor: 'warning',
          description: `Puedes elegir máximo ${max} opciones en «${group.OptionalProName ?? 'esta lista'}». Quita una para cambiarla.`
        })
        return
      }
    }
    setDataOptional(previous => toggleOptionalSelection(previous, codeCategory, exOptional))
  }

  /** Confirm only the selected options; an empty selection clears the line. */
  function handleUpdateAllExtra(): void {
    const pId = product?.PRODUCT?.pId
    if (loadingExtraProduct) return
    if (!pId) {
      sendNotification({
        title: 'Error',
        backgroundColor: 'error',
        description: 'Ha ocurrido un error'
      })
      return
    }

    // POS flexible: el máximo bloquea; el mínimo solo avisa (el cajero decide).
    const overMaxError = findSelectionError(dataOptional as never, { enforceMinimum: false })
    if (overMaxError) {
      sendNotification({ title: 'Demasiadas opciones', backgroundColor: 'warning', description: overMaxError })
      return
    }
    const missingMinimum = findSelectionError(dataOptional as never)
    if (missingMinimum) {
      sendNotification({
        title: 'Opciones sin elegir',
        backgroundColor: 'warning',
        description: `${missingMinimum} Se agregó igual; confirma con el cliente.`
      })
    }

    const selectedOptional = filterSelectedOptionals(dataOptional)
    const selectedExtra = dataExtra.filter(extra => Number(extra?.quantity) >= 1)

    dispatch({
      type: SalesActionTypes.PUT_EXTRA_PRODUCTS_AND_OPTIONAL_PRODUCT,
      payload: pId,
      dataOptional: selectedOptional,
      dataExtra: selectedExtra
    })

    if (selectedOptional.length > 0 || selectedExtra.length > 0) {
      sendNotification({
        title: 'Success',
        backgroundColor: 'success',
        description: 'Items subidos al producto'
      })
    }
  }

  /** Unidades enteras que la línea puede llevar del complemento; sin control de inventario no hay límite. */
  const extraLimitOf = (extra: ExtProductFoodsAll | undefined): number => Math.floor(saleLimit(extra as { manageStock?: unknown } | undefined))

  const notifyExtraLimit = (name: string | null | undefined, available: number): void => {
    sendNotification({
      title: 'Sin stock disponible',
      backgroundColor: 'warning',
      description: available > 0
        ? `"${name ?? 'Complemento'}" solo tiene ${available} unidad(es) disponible(s).`
        : `"${name ?? 'Complemento'}" no tiene stock disponible.`
    })
  }

  /**
   *
   * @param root0
   * @param root0.Adicionales
   * @param root0.index
   */
  function handleIncrementExtra({ Adicionales }: { Adicionales: any }) {
    const { pId } = product?.PRODUCT || {}
    const exPid = Adicionales?.exPid || null

    if (exPid && pId) {
      // Stock guard for complementos. Only extras that manage inventory are
      // limited; extras with manageStock=false are unlimited. The available
      // units are the extra's current `stock`; the already-selected `quantity`
      // counts against it, so a user can never select more than is on hand.
      // The backend re-validates on registerSalesStore (source of truth); this
      // is an early, friendly block that mirrors that rule.
      const current = dataExtra.find((p) => { return p.exPid === exPid })
      const available = extraLimitOf(current)
      const selected = Number(current?.quantity ?? 0)
      if (selected >= available) {
        notifyExtraLimit(current?.extraName, available)
        return
      }

      const newExtra = dataExtra.map((producto) => {
        if (exPid === producto.exPid) {
          const initialQuantity = producto?.quantity ? producto?.quantity : 0
          const newQuantity = initialQuantity + 1
          const newExtraPrice = (multiplyMoneyCents(producto.extraPrice, newQuantity) ?? 0) / 100
          return {
            ...producto,
            quantity: newQuantity,
            newExtraPrice
          }
        }
        return producto
      })
      setDataExtra(newExtra)
    }
  }
  const handleDecrementExtra = ({ Adicionales }: { Adicionales: any }) => {
    const exPid = Adicionales?.exPid
    if (!exPid) return
    setDataExtra((prev) => { return decrementExtra(prev as any, exPid) })
  }

  const handleSetExtraQuantity = (exPid: string | number, quantity: number) => {
    if (!Number.isSafeInteger(quantity)) return
    const target = dataExtra.find(extra => extra.exPid === exPid)
    // La cantidad se recorta al límite: quien la escribió debe enterarse, porque cambia el total.
    if (target && quantity > extraLimitOf(target)) notifyExtraLimit(target.extraName, extraLimitOf(target))
    setDataExtra(prev => prev.map(extra => {
      if (extra.exPid !== exPid) return extra

      // ExtProductFoodInput.quantity is a GraphQL Int.
      const next = allowedQuantity(Math.min(2_147_483_647, quantity), Number(extra.quantity ?? 0), extraLimitOf(extra))
      const totalCents = multiplyMoneyCents(extra.extraPrice ?? 0, next)
      if (totalCents === null) return extra
      return {
        ...extra,
        quantity: next,
        newExtraPrice: totalCents / 100
      }
    }))
  }

  /**
   * Remove an added complement from the current selection.
   *
   * POS semantics: resets the extra's selected quantity to 0 so it no longer
   * contributes to the product total, while keeping it in the list (and keeping
   * its unit price) so the operator can add it again.
   *
   * @param exPid - the extra product id to reset. Can be passed directly or via
   *   an `Adicionales` object, matching the increment/decrement handler shape.
   */
  const handleRemoveExtra = (arg: any) => {
    const exPid = arg?.Adicionales?.exPid ?? arg?.exPid ?? arg
    if (!exPid) return
    setDataExtra((prev) => { return removeExtra(prev as any, exPid) })
  }




  const getSortedProduct = useCallback((data: any[], sort: string | null) => {
    if (sort && sort === 'PRICE_HIGH_TO_LOW') {
      return [...data].sort((a, b) => {
        return b.ProPrice - a.ProPrice
      })
    }
    if (sort && sort === 'PRICE_LOW_TO_HIGH') {
      return [...data].sort((a, b) => {
        return a.ProPrice - b.ProPrice
      })
    }
    return data
  }, [])

  const PriceRangeFunc = (products: any[], price: number) => {
    return (
      products?.length > 0 &&
      products?.filter((items) => {
        return items?.ProPrice >= price
      })
    )
  }

  const sortedProduct = useMemo(() => {
    return getSortedProduct(data.PRODUCT, data.sortBy)
  }, [data.PRODUCT, data.sortBy, getSortedProduct])

  const finalFilter = PriceRangeFunc(sortedProduct, data.priceRange)

  // Removed unused handleList function



  const arrayProduct = useMemo(() => {
    if (!Array.isArray(data.PRODUCT) || data.PRODUCT.length === 0) return []
    return data.PRODUCT.map((product: any) => ({
      ...toSaleLineInput(product),
      refCodePid: RandomCode(20),
      id: values?.cliId
    }))
  }, [data.PRODUCT, values?.cliId])

  const finalArrayProduct = useMemo(() => {
    return arrayProduct.map((item: any) => {
      const extraCents = automaticCashChange ? sumMoneyCents((item.dataExtra ?? []).map((extra: any) => extra.newExtraPrice)) : null
      const totalExtra = automaticCashChange
        ? (extraCents === null ? NaN : extraCents / 100)
        : settledExtrasTotal((item.dataExtra ?? []).map((extra: any) => extra.newExtraPrice))
      return { ...item, totalExtra }
    })
  }, [arrayProduct, automaticCashChange])

  // R9.09 (MON-3): total exacto del carrito legacy; un precio inválido bloquea el cobro con el nombre del producto.
  const legacyCart = useMemo(() => {
    const names = new Map((Array.isArray(data.PRODUCT) ? data.PRODUCT : []).map((line: { pId?: unknown; pName?: string | null }) => [String(line.pId), String(line.pName ?? line.pId)]))
    return cartLinesTotal(finalArrayProduct, names)
  }, [data.PRODUCT, finalArrayProduct])
  useEffect(() => {
    if (automaticCashChange) return
    // R9.09 (MON-3): total en centavos exactos, no acumulación float.
    setTotalProductPrice(data.PRODUCT.length === 0 ? 0 : legacyCart.total)
  }, [data, legacyCart.total, automaticCashChange])

  const client = useApolloClient()
  const { getOneSalesStore } = useGetSale()
  // Preserve cents. Numeric fields already use dot decimals; text inputs use es-CO.
  const convertMoney = (value: string | number): number => {
    if (value == null || value === '') return 0
    const text = typeof value === 'number' ? String(value) : value.trim().replace(/\./g, '').replace(',', '.')
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return NaN
    const amount = Number(text)
    return Number.isFinite(amount) && Number.isSafeInteger(Math.round(amount * 100)) ? amount : NaN
  }
  // TAX-3: impuesto efectivo por línea con la misma regla del back (perfil de la tienda + producto).
  // Con taxEnabled=false el carrito y los montos quedan idénticos a hoy.
  // R9.08: el POS abierto relee perfil y catálogo fiscal al volver a la ventana, antes de cobrar.
  const { profile: taxProfile, loading: taxProfileLoading, error: taxProfileError } = useStoreTaxProfile({ refetchOnFocus: true })
  const { categories: taxCategories, error: taxCategoriesError } = useTaxCategories({ skip: !taxProfile?.taxEnabled, refetchOnFocus: true })
  // H9: consulta fiscal con error y sin dato en caché → bloquea el cobro (no es "tienda sin impuestos").
  const taxQueryIssue = taxContextIssue({ profile: taxProfile, profileLoading: taxProfileLoading, profileError: taxProfileError, categoriesCount: taxCategories.length, categoriesError: taxCategoriesError })
  taxContextRef.current = { profile: taxProfile, categories: taxCategories }
  const cartTaxes = useMemo(() => withCartTaxes(data.PRODUCT, taxProfile, taxCategories), [data.PRODUCT, taxProfile, taxCategories])
  // H7: tras `pricing.mismatch` se desaloja el catálogo (mismo patrón que tras una venta), se refrescan
  // las consultas activas (perfil fiscal y catálogo de impuestos incluidos) y el impuesto efectivo de cada
  // línea (también las de órdenes en espera o mesas guardadas sin `effective*`); el carrito se recalcula.
  useEffect(() => {
    refreshPricingRef.current = async () => {
      try { for (const fieldName of ['productFoodsAll', 'productFoodsOne']) client.cache.evict({ id: 'ROOT_QUERY', fieldName }); client.cache.gc() } catch { /* cache is not authoritative */ }
      await client.refetchQueries({ include: 'active' }).catch(() => undefined)
      const pIds = [...new Set((Array.isArray(data.PRODUCT) ? data.PRODUCT : []).map((line: { pId?: unknown }) => String(line.pId)))]
      const fresh = new Map<string, FreshProduct>()
      await Promise.all(pIds.map(async pId => {
        try {
          const result = await client.query({ query: GET_ONE_PRODUCTS_FOOD, variables: { pId }, fetchPolicy: 'network-only' })
          fresh.set(pId, result?.data?.productFoodsOne ?? null)
        } catch { /* N16: sin dato la línea conserva precio e impuesto; se avisa abajo */ }
      }))
      const lines = Array.isArray(data.PRODUCT) ? data.PRODUCT : []
      const result = withFreshTaxFields(lines, fresh, ownReservationRef.current)
      dispatchReducer({ type: SalesActionTypes.REFRESH_TAX_FIELDS, payload: fresh })
      if (result.priceChanges.length || result.missing.length) {
        const names = new Map(lines.map((line: { pId?: unknown; pName?: string | null }) => [String(line.pId), String(line.pName ?? line.pId)]))
        sendNotification({ title: 'Revisa el total', backgroundColor: 'warning', description: pricingRefreshMessage(result, names) })
      }
    }
  }, [client, data.PRODUCT, sendNotification])
  const cartLineTaxes = useMemo(() => cartTaxes.products.map(p => p.tax), [cartTaxes.products])
  const discountableSubtotal = useMemo(() => getDiscountableSubtotal(data, cartLineTaxes), [data.PRODUCT, cartLineTaxes])
  const cartIntegrity = useMemo(() => auditCart(data, cartLineTaxes), [data.PRODUCT, data.discountType, data.discountPercent, data.discountAmount, cartLineTaxes])
  const taxIssue = (data.PRODUCT?.length ? taxQueryIssue : '') || cartTaxes.issue
  const exactEnabled = deliveryCheckoutEnabled || cartTaxes.active
  const exactCart = useMemo(() => exactEnabled ? exactMerchandise({ ...data, PRODUCT: cartTaxes.products }, cartIntegrity) : {totals:null,issue:''}, [exactEnabled, cartTaxes.products, data.discountType, data.discountAmount, data.discountPercent, cartIntegrity])
  const totalProductsPrice = useMemo(() => automaticCashChange
    ? (exactCart.totals ? moneyNumber(minor(exactCart.totals.exact.netTotal)) : cartIntegrity.net)
    // Sin checkout automático: solo cambia si hay impuesto excluido (netTotal lo incluye).
    : cartTaxes.active && exactCart.totals ? moneyNumber(minor(exactCart.totals.exact.netTotal))
      : legacyCart.total, [automaticCashChange, cartIntegrity.net, exactCart.totals?.netTotal, cartTaxes.active, legacyCart.total])
  const legacyCartIssue = !automaticCashChange && !(cartTaxes.active && exactCart.totals) ? legacyCart.issue : ''
  const discountPayloadType = String(data.discountType ?? TypeDiscount.PERCENT)
  const discountPayloadValue = Number(discountPayloadType === TypeDiscount.AMOUNT ? data.discountAmount ?? 0 : data.discountPercent ?? 0)
  const discountPayloadIssue = validateDiscountPayload(discountPayloadType, discountPayloadValue)

  const deliveryCheckout = useDeliveryCheckout({storeId: String(idStore ?? ''), enabled: deliveryCheckoutEnabled, net: totalProductsPrice, hasItems: Boolean(data.PRODUCT?.length), tip})
  // Sin productos no hay propina: un carrito nuevo vuelve a 0 (también tras registrar la venta).
  useEffect(() => { if (!data.PRODUCT?.length) setTipState(0) }, [data.PRODUCT?.length])
  // An emptied cart ends the intent: the same items later are a NEW sale, never a replay of an old reference.
  useEffect(() => { if (!data.PRODUCT?.length) saleAttempts.reset() }, [data.PRODUCT?.length, saleAttempts])
  /**
   * Fija la propina voluntaria. Rechaza negativos y más de 2 decimales (el back exige lo mismo).
   * @param value monto en COP; 0 la elimina.
   * @returns true si se aceptó.
   */
  const handleTipChange = (value: number): boolean => {
    if (isCashOperationLocked() || loadingSale || loadingRegisterSale) return false
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false
    // minor() rechaza fracciones de centavo; moneyNumber() garantiza la ida y vuelta por GraphQL Float.
    try { setTipState(moneyNumber(minor(value, 'tip'))) } catch { return false }
    return true
  }
  const resetDelivery = deliveryCheckout.reset
  useEffect(() => { if (deliveryCheckoutEnabled && !data.PRODUCT?.length) resetDelivery() }, [deliveryCheckoutEnabled, data.PRODUCT?.length, resetDelivery])
  const checkoutDelivery = deliveryCheckoutEnabled ? deliveryCheckout.posCharge : values?.valueDelivery
  const checkoutBlocking = taxIssue || exactCart.issue || legacyCartIssue || discountPayloadIssue || (deliveryCheckoutEnabled ? deliveryCheckout.blockingMessage : '')

  // Calculate synchronously from the same current cart used by GraphQL, not
  // from the formatted UI price or the previous render's total state.
  const cashCheckoutArgs = {
    kind: paymentKind,
    subtotal: totalProductsPrice,
    delivery: checkoutDelivery,
    tip,
    receivedText: cashReceived,
    receivedMode: cashReceivedMode,
    integrityMessage: deliveryCheckoutEnabled && !deliveryCheckout.ready ? deliveryCheckout.blockingMessage : automaticCashChange && !cartIntegrity.valid ? `Los importes del carrito no coinciden. ${cartIntegrity.issues[0] ?? 'Revisa cantidades y descuentos.'}` : undefined,
    blockingMessage: checkoutBlocking,
    hasItems: Boolean(data.PRODUCT?.length)
  }
  const plainCashCheckout = calculateCashCheckout(cashCheckoutArgs)
  // Redondeo de efectivo: el cajero lo acepta explícitamente en cada venta y elige el sentido
  // (hacia abajo a favor del cliente, hacia arriba a favor del comercio); se propone el configurado
  // en el comercio. El consentimiento queda atado a total, caja, medio y moneda mínima:
  // si cualquiera cambia, deja de valer y vuelve el aviso.
  const preferredRounding = cashRoundingDirectionOf(cashRoundingDirection)
  const roundingOffer = cashControl.enabled && plainCashCheckout.amountsValid && plainCashCheckout.hasItems
    ? cashRoundingOffer(cashControl.session, configuredKind, plainCashCheckout.total, preferredRounding) : null
  const roundingOfferKey = roundingOffer ? JSON.stringify([roundingOffer.totalMinor.toString(), roundingOffer.unitMinor.toString(), cashControl.session?.id, data.payId]) : ''
  // Cambiar el total, el medio o la caja anula el consentimiento: hay que aceptarlo otra vez.
  const roundingConsent = useCashRoundingConsent(roundingOfferKey, roundingSignature({
    total: plainCashCheckout.total, payId: data.payId, sessionId: cashControl.session?.id,
    pendingOrderId: activePendingOrderId, tableSessionId: values?.tableSessionId, lines: data.PRODUCT ?? []
  }), () => isCashOperationLocked() || loadingSale || loadingRegisterSale, roundingOffer?.direction ?? preferredRounding)
  // Sentido vigente: el que aceptó el cajero o, sin consentimiento, el propuesto.
  const roundingChoice = roundingOffer ? cashRoundingChoice(roundingOffer, roundingConsent.direction) : null
  // Solo efectivo real: si el medio resuelto no es efectivo, el redondeo no aplica aunque haya consentimiento.
  const roundingActive = roundingChoice !== null && roundingApplies(roundingOffer !== null, paymentKind, roundingConsent.active)
  const baseCashCheckout = roundingActive
    ? calculateCashCheckout({ ...cashCheckoutArgs, payableMinor: roundingChoice.payableMinor })
    : plainCashCheckout
  // Quote, receipt and checkout must agree in COP, not minor units.
  const quotedCheckoutIssue = baseCashCheckout.amountsValid && baseCashCheckout.hasItems
    ? verifyCheckoutAmounts(totalProductsPrice, deliveryCheckoutEnabled ? deliveryCheckout.posCharge : baseCashCheckout.delivery, baseCashCheckout, deliveryCheckoutEnabled && deliveryCheckout.ready ? deliveryCheckout.totals : null, tip) : ''
  const physicalIssue = cashControl.enabled && baseCashCheckout.amountsValid && configuredKind
    ? verifyPhysicalCheckout(cashControl.session, configuredKind, baseCashCheckout.total, baseCashCheckout.received, roundingActive) : ''
  // Medio con QR verificado: confirma el proveedor, no el cajero. En cero no hay nada que verificar.
  const storedMarker = markerState.scope===cashStore ? markerState.marker : null
  const walletMarker = mayBeWallet(storedMarker) ? storedMarker.reference : ''
  const finishWalletCheckout = useRef<(checkout: WalletCheckout) => void>(() => undefined)
  const wallet = useWalletCheckout({ skip: !cashControl.enabled, reference: walletMarker, onFinished: checkout => { finishWalletCheckout.current(checkout) } })
  const split = splitPayment({
    total: cashControl.enabled && baseCashCheckout.amountsValid && !quotedCheckoutIssue ? baseCashCheckout.total : 0,
    main: cashControl.methods.find(method => method.payId === data.payId),
    methods: cashControl.methods.filter(method => method.state === 'active' && checkoutPaymentMethods.some(item => item.id === method.payId)),
    verified: [wallet.setup?.enabled ? wallet.setup.payId : null, wallet.setup?.manual?.active ? wallet.setup.manual.payId : null].filter((payId): payId is string => Boolean(payId)),
    choice: splitChoice, cashUnitMinor: cashControl.session?.roundingUnitMinor
  })
  // Un carrito que se vació, aunque sea línea por línea, no le deja sus importes al siguiente.
  const cartEmpty = !data.PRODUCT?.length
  useEffect(() => { if (cartEmpty) { setSplitChoice({ payId: '', amount: '' }); setWalletAmount('') } }, [cartEmpty])
  const paymentConfirmKey = JSON.stringify([split.part, cashStore, cashControl.access?.actorId, cashControl.session?.id, cashControl.session?.roundingUnitMinor, cashControl.session?.roundingRule, cashSessionPaymentPolicy.policy?.configured, cashSessionPaymentPolicy.policy?.methodIds, sessionPaymentIssue, configuredKind, data.payId, data.PRODUCT, data.discountType, data.discountPercent, data.discountAmount, values.cliId, values.tableId, values.tableSessionId, deliveryCheckout.input, deliveryCheckout.quote, baseCashCheckout.total, baseCashCheckout.payable, baseCashCheckout.received, baseCashCheckout.change])
  useEffect(() => { setConfirmedPaymentKey('') }, [paymentConfirmKey])
  const cashProblem = cashManagementEnabled ? (!cashStorageReady ? 'Comprobando cobros pendientes…' : cashStorageIssue || (pendingCashReference ? `Verifica el cobro ${pendingCashReference} antes de continuar.` : '') || cashControl.blocking || (!cashControl.known ? 'Consultando la caja…' : '') || (cashControl.enabled && !deliveryCheckoutEnabled ? 'Activa el checkout de domicilios.' : '') || (cashControl.enabled ? sessionPaymentIssue || methodResolution.issue : '') || physicalIssue) : ''
  // PAY-5 (RT-04-01): sin referencia en tarjeta/transferencia no se puede confirmar ni enviar (antes fallaba al enviar).
  // PAY-5: la referencia de autorización se ofrece en tarjeta/transferencia, pero es opcional (no bloquea el cobro).
  const authorizationReferenceVisible = cashControl.enabled && AUTHORIZATION_REFERENCE_KINDS.includes(configuredKind ?? '')
  // Otra pestaña abrió o terminó un cobro con QR.
  const walletStorageChanged = useRef<(event: StorageEvent) => void>(() => undefined)
  walletStorageChanged.current = ({key,newValue}) => {
    if (newValue!==null) return syncWalletMarkers.current()
    const marker=markerRef.current
    if (!mayBeWallet(marker) || attemptRef.current || key!==walletMarkerKey(marker)) return
    // Lo cerró la pestaña que lo inició. Si el servidor no tiene ese cobro, nunca hubo QR; si no se sabe, se conserva.
    void wallet.recover(marker.reference).then(found => {
      if (!found && markerRef.current?.reference===marker.reference && !saleSubmissionLock.current) clearMarker(marker.reference)
    }).catch(() => undefined)
  }
  useEffect(() => {
    if (!cashManagementEnabled) return undefined
    const listener = (event: StorageEvent): void => { if (event.key?.startsWith('pos:pending-wallet-sale:')) walletStorageChanged.current(event) }
    window.addEventListener('storage', listener)
    return () => { window.removeEventListener('storage', listener) }
  }, [cashManagementEnabled])
  // Con las dos modalidades sobre el mismo medio decide quien cobra; por defecto, la que confirma el proveedor.
  const walletModes: WalletMode[] = !cashControl.enabled || !data.payId || !(baseCashCheckout.total > 0) ? [] : [
    ...(wallet.setup?.enabled && wallet.setup.payId === data.payId ? ['VERIFIED' as const] : []),
    ...(wallet.setup?.manual?.active && wallet.setup.manual.payId === data.payId ? ['MANUAL' as const] : [])
  ]
  const [walletChoice, setWalletMode] = useState<WalletMode | null>(null)
  const walletMode = walletChoice !== null && walletModes.includes(walletChoice) ? walletChoice : walletModes[0] ?? null
  const walletVerified = walletMode !== null
  const gate = paymentGate({enabled:cashControl.enabled,known:cashControl.known,locked:cashOperationLocked,issue:cashProblem,amountIssue:quotedCheckoutIssue||split.issue,baseReady:baseCashCheckout.canSubmit,baseMessage:baseCashCheckout.message,confirmed:walletVerified||confirmedPaymentKey===paymentConfirmKey,zero:baseCashCheckout.total===0})
  const paymentConfirmationReady = gate.ready
  const paymentConfirmed = gate.confirmed
  const confirmationIssue = gate.message
  const checkoutIssue = gate.message
  const cashCheckout = { ...baseCashCheckout, amountsValid:baseCashCheckout.amountsValid && !quotedCheckoutIssue, canSubmit:gate.canSubmit, message:checkoutIssue }
  // Diagnostic values are limited to financial state. No customer, cart, authentication or payment secrets.
  const checkoutDiagnostics = {
    selectedMethodPresent: Boolean(data.payId),
    financialCatalogCount: cashControl.methods.length,
    selectedMethod: cashControl.methods.find(m=>m.payId===data.payId) ? {
      state: cashControl.methods.find(m=>m.payId===data.payId)?.state,
      financialKind: cashControl.methods.find(m=>m.payId===data.payId)?.financialKind
    } : null,
    paymentKind,
    methodIssue: cashControl.enabled ? sessionPaymentIssue || methodResolution.issue : '',
    sessionPaymentPolicyConfigured: sessionPaymentSelection.configured,
    sessionPaymentPolicyLegacy: sessionPaymentSelection.legacy,
    sessionPaymentPolicyMethodCount: checkoutPaymentMethods.length,
    sessionStatus: cashControl.session?.status ?? null,
    scopeMatches: cashControl.access?.storeId === cashStore,
    contextReady: cashControl.known,
    merchandiseExact: exactCart.totals?.exact.netTotal ?? null,
    checkoutSubtotal: baseCashCheckout.subtotal,
    checkoutDelivery: baseCashCheckout.delivery,
    checkoutTip: baseCashCheckout.tip,
    checkoutTotal: baseCashCheckout.total,
    quoteTotal: deliveryCheckout.totals?.checkoutTotal ?? null,
    amountIssue: quotedCheckoutIssue,
    confirmationReady: gate.ready,
    blocker: gate.reason,
    issue: checkoutIssue
  }
  const confirmCurrentPayment = (confirmed:boolean) => setConfirmedPaymentKey(confirmed && paymentConfirmationReady ? paymentConfirmKey : '')
  const handleCashReceivedChange = (value: string, mode: CashReceivedMode = 'manual'): void => {
    if (isCashOperationLocked()) return
    if (!automaticCashChange || paymentKind !== 'cash' || !data.PRODUCT?.length ||
        !cashCheckout.amountsValid || cashCheckout.total <= 0 || loadingSale || loadingRegisterSale) return
    setCashReceivedMode(mode === 'exact' ? 'exact' : 'manual')
    // Exact is an intent, not a historical cash amount; derive its value every render.
    setCashReceived(mode === 'exact' ? '' : value)
  }
  useEffect(() => {
    if (!automaticCashChange) return
    if (!data.PRODUCT?.length || paymentKind === 'non-cash') clearCashReceived()
    else if (cashReceivedMode === 'manual' && cashCheckout.amountsValid && cashCheckout.total === 0) setCashReceived('')
  }, [automaticCashChange, data.PRODUCT?.length, paymentKind, cashReceivedMode, cashCheckout.amountsValid, cashCheckout.total, clearCashReceived])

  const checkoutValues = automaticCashChange
    ? { ...values, valueDelivery: deliveryCheckoutEnabled ? String(cashCheckout.delivery).replace('.', ',') : values.valueDelivery, change: paymentKind === 'cash' && cashCheckout.canSubmit ? String(cashCheckout.change).replace('.', ',') : '' }
    : values

  const storeMarker = (marker:PaymentAttempt) => {
    // The marker has no customer, card data or credentials; a QR charge also carries product ids and quantities.
    sessionStorage.setItem(storageKey,JSON.stringify(marker))
    markerRef.current=marker
    setMarkerState({scope:cashStore,ready:true,marker,error:''})
  }
  const forgetWalletMarker = (marker:PaymentAttempt) => {
    // Un almacenamiento bloqueado no deja pendiente una venta ya resuelta.
    try { dropWalletMarker(localStorage,marker) } catch { /* la copia sobrante solo avisa */ }
  }
  const clearMarker = (reference:string) => {
    if (cashScopeRef.current !== cashStore || markerRef.current?.reference !== reference) throw new Error('El contexto de la venta cambió. Consulta la referencia original.')
    if (!('legacy' in markerRef.current)) forgetWalletMarker(markerRef.current)
    setCartWalletReference(current => current===reference?'':current)
    sessionStorage.removeItem(storageKey)
    markerRef.current=null
    attemptRef.current=null
    setMarkerState({scope:cashStore,ready:true,marker:null,error:''})
    setConfirmedPaymentKey('')
  }
  const completeControlledSale = (reference:string, pendingOrderId:string|null, saleTotalMinor?:string):boolean => {
    const paid=markerRef.current
    const cart=cartSignature(removalContext.current.cart)
    // Un QR recuperado puede encontrar otra venta en pantalla: esa no se ha cobrado y no se toca.
    const otherCart=paid!==null && !('legacy' in paid) && paid.wallet===true && cart!=='' && cartWalletReference!==reference
    clearMarker(reference)
    if (pendingOrderId) {
      // The sale already completed it in its transaction; this only refreshes the list.
      void updatePendingStatus(pendingOrderId,'COMPLETED')
      if (!otherCart) updatePendingLink(null)
    }
    if (!otherCart) {
      setPrint(false)
      setCode(reference)
      setOpenCurrentSale(true as any)
      dispatchReducer({type:SalesActionTypes.REMOVE_ALL_PRODUCTS} as SalesReducerAction)
      clearCheckoutInputs()
      resetDelivery()
      setValues(initialValuesState)
    }
    // A confirmed sale never becomes a failed payment due to a cache/receipt notification.
    // Evict instead of decrementing: an idempotent replay must not consume stock twice in the UI.
    try { for (const fieldName of ['productFoodsAll','productFoodsOne','getAllExtraProduct']) client.cache.evict({id:'ROOT_QUERY',fieldName});client.cache.gc() } catch { /* cache is not authoritative */ }
    void client.refetchQueries({include:'active'}).catch(()=>{})
    void client.query({query:GET_ALL_COUNT_SALES,fetchPolicy:'network-only'}).catch(()=>{})
    // Cash lifecycle is synchronized by its WebSocket; no full cash fetch after a confirmed sale.
    if (otherCart) return false
    settledCart.current = cart
    try { onSaleSuccess({code:reference,...(saleTotalMinor===undefined?{}:{saleTotalMinor})}) } catch { /* sale already committed */ }
    return true
  }
  const executeControlledSale = async (attempt:NonNullable<typeof attemptRef.current>, retry:boolean) => {
    if(saleSubmissionLock.current || cashScopeRef.current!==attempt.marker.storeId || cashControl.access?.actorId!==attempt.marker.actorId) return
    saleSubmissionLock.current=true
    setLoadingSale(true)
    try {
      const response=await registerControlledSale({variables:attempt.variables})
      if(cashScopeRef.current!==attempt.marker.storeId || cashActorRef.current!==attempt.marker.actorId) return
      const state=classifySaleResponse(response,attempt.marker.reference,attempt.marker.storeId)
      if(state==='CONFIRMED') {
        completeControlledSale(attempt.marker.reference,attempt.pendingOrderId)
        sendNotification({title:'Venta confirmada',backgroundColor:'success',description:`Venta ${attempt.marker.reference} registrada.`,saleReference:attempt.marker.reference})
      } else if(state==='REJECTED') {
        // Definitive rejection. Safe on a retry too: the server answers a replay of a committed
        // sale (same reference) with the existing sale BEFORE any other rule, so a rejection
        // proves nothing was charged (e.g. the table tab was cancelled meanwhile).
        clearMarker(attempt.marker.reference)
        renderSaleResponse(response.data?.registerSalesStore)
        try { onSaleRejected({reference:attempt.marker.reference,message:response.data?.registerSalesStore?.message ?? null}) } catch { /* consumer side effect only */ }
        if(retry) sendNotification({title:'El cobro no se registró',backgroundColor:'warning',description:`${String(response.data?.registerSalesStore?.message ?? 'La venta fue rechazada.')} No se cobró nada con ${attempt.marker.reference}; puedes continuar.`})
        void cashControl.refresh().catch(()=>{})
      } else {
        setPrint(false)
        sendNotification({title:'Cobro pendiente de verificar',backgroundColor:'warning',description:`No registres otra venta. Verifica ${attempt.marker.reference}.`})
      }
    } catch {
      if(cashScopeRef.current===attempt.marker.storeId) {
        setPrint(false)
        sendNotification({title:'Resultado de cobro desconocido',backgroundColor:'warning',description:`Conservamos ${attempt.marker.reference}. Consulta o reintenta el mismo cobro.`})
      }
    } finally { saleSubmissionLock.current=false;setLoadingSale(false) }
  }
  /**
   * Cobro con QR: la venta la registra el servidor cuando el proveedor confirma. El carrito no se toca hasta entonces.
   * Reintentar con el mismo intento recupera el cobro vigente, nunca crea otro.
   */
  const executeWalletSale = async (attempt:NonNullable<typeof attemptRef.current>) => {
    if(saleSubmissionLock.current || cashScopeRef.current!==attempt.marker.storeId || cashControl.access?.actorId!==attempt.marker.actorId) return
    saleSubmissionLock.current=true
    setLoadingSale(true)
    try {
      const result=await wallet.start(attempt.variables,attempt.marker.reference,attempt.walletMode==='MANUAL'?'':walletAmount,attempt.walletMode??'VERIFIED')
      if(cashScopeRef.current!==attempt.marker.storeId) return
      if(markerRef.current?.reference!==attempt.marker.reference) {
        // Cambió el operador mientras se pedía el QR: solo se retira la copia de un cobro que no existe.
        if(result.kind==='REJECTED') forgetWalletMarker(attempt.marker)
        return
      }
      setPrint(false)
      if(result.kind==='STARTED') setWalletAmount('')
      if(result.kind==='REJECTED') {
        clearMarker(attempt.marker.reference)
        sendNotification({title:'No se generó el QR',backgroundColor:'warning',description:result.message})
        try { onSaleRejected({reference:attempt.marker.reference,message:result.message}) } catch { /* consumer side effect only */ }
      } else if(result.kind==='UNKNOWN') sendNotification({title:'Cobro pendiente de verificar',backgroundColor:'warning',description:`Conservamos ${attempt.marker.reference}. Consulta o reintenta el mismo cobro.`})
    } finally { saleSubmissionLock.current=false;setLoadingSale(false) }
  }
  finishWalletCheckout.current = checkout => {
    const marker=markerRef.current
    if(!marker || 'legacy' in marker || marker.reference!==checkout.saleReference) return
    if(checkout.status==='COMPLETED') {
      const cleared=completeControlledSale(marker.reference,marker.pendingOrderId??null,checkout.saleTotalMinor)
      sendNotification({title:'Pago recibido',backgroundColor:'success',description:`Venta ${marker.reference} registrada.${cleared?'':' El carrito actual es de otra venta y no cambió.'}`,saleReference:marker.reference})
      return
    }
    // Lo soltó una persona: no se anuncia como un rechazo del pago.
    clearMarker(marker.reference)
    sendNotification(checkout.status==='REVIEW'
      ? {title:'Hay dinero por revisar',backgroundColor:'warning',description:`${checkout.problem??'El cobro se soltó con un pago recibido o por verificar.'} Avisa a quien administra las finanzas.`}
      : {title:'Ya no se espera ese QR',backgroundColor:'warning',description:'Puedes cobrar esta venta de otra forma. No entregues el QR anterior: si alguien lo paga, quedará por revisar.'})
  }
  const retryPendingCashSale = async () => {
    const attempt=attemptRef.current
    if(!attempt || markerRef.current?.reference!==attempt.marker.reference || !cashControl.enabled || !cashControl.known || cashControl.access?.actorId!==attempt.marker.actorId) throw new Error('El intento original no está disponible en esta sesión. Consulta la referencia.')
    return attempt.wallet?executeWalletSale(attempt):executeControlledSale(attempt,true)
  }
  // Reference the server confirmed has NO payment at all (nothing was charged): it can be discarded.
  const [noChargeReference, setNoChargeReference] = useState('')
  const queryPaymentEvidence = async (reference:string): Promise<unknown> => {
    const result=await client.query({query:SALE_PAYMENT_EVIDENCE,variables:{saleReference:reference},fetchPolicy:'no-cache',context:{queryDeduplication:false}})
    return result.data?.getSalePaymentEvidence
  }
  const resolvePendingCashReference = async () => {
    const marker=markerRef.current
    if(!marker || saleSubmissionLock.current || !cashControl.known || !cashControl.access?.canRead || (!('legacy' in marker) && marker.actorId!==cashControl.access.actorId)) throw new Error('No es posible verificar el cobro en este contexto.')
    saleSubmissionLock.current=true;setRecoveringCash(true)
    try {
      // Un cobro con QR puede tener dinero sin venta registrada: se busca antes de decir que no hubo cobro.
      if(mayBeWallet(marker) && await wallet.recover(marker.reference)) return marker.reference
      const evidence=await queryPaymentEvidence(marker.reference)
      if(Array.isArray(evidence) && evidence.length===0) {
        // The sale and its payment are committed together: no payment ⇒ no sale was registered.
        setNoChargeReference(marker.reference)
        throw new Error(`No se registró ningún cobro con ${marker.reference}. Puedes descartar este intento y volver a cobrar.`)
      }
      assertPaymentEvidence(marker,evidence)
      // The UI asks permission before recovering and clearing the cart.
      if(cashScopeRef.current!==cashStore || (! ('legacy' in marker) && cashActorRef.current!==marker.actorId)) throw new Error('El operador o comercio cambió durante la consulta.')
      completeControlledSale(marker.reference,'legacy' in marker ? null : marker.pendingOrderId??attemptRef.current?.pendingOrderId??null)
      return marker.reference
    } finally {saleSubmissionLock.current=false;setRecoveringCash(false)}
  }
  /**
   * Discards a pending attempt only after the server confirms (again, right now) that no
   * payment exists for its reference. The caller asks the operator for confirmation.
   */
  const discardPendingCashReference = async () => {
    const marker=markerRef.current
    if(!marker || saleSubmissionLock.current || noChargeReference!==marker.reference) throw new Error('Primero verifica el cobro anterior.')
    saleSubmissionLock.current=true;setRecoveringCash(true)
    try {
      if(mayBeWallet(marker) && await wallet.recover(marker.reference)) throw new Error('Esta venta tiene un cobro con QR abierto. Termínalo o suéltalo.')
      const evidence=await queryPaymentEvidence(marker.reference)
      if(!Array.isArray(evidence) || evidence.length!==0) throw new Error('Apareció un pago para esta referencia. Verifica el cobro anterior.')
      clearMarker(marker.reference)
      setNoChargeReference('')
      sendNotification({title:'Intento descartado',backgroundColor:'success',description:`${marker.reference} no tenía cobro. Ya puedes registrar la venta.`})
    } finally {saleSubmissionLock.current=false;setRecoveringCash(false)}
  }
  /** El carrito que ya tiene su QR abierto no se cobra otra vez, ni con otro medio. Otro carrito igual es otra venta. */
  const walletCartBlock = () => {
    if (!cashControl.enabled) return null
    if (!cartWalletReference) return null
    let kept:PaymentAttempt[]
    try { kept=keptWalletMarkers(localStorage,cashStore) } catch { return null }
    const actor=cashControl.access?.actorId??''
    const marker=kept.find(item=>item.reference===cartWalletReference)
    if (!marker) return null
    if (marker.actorId!==actor) return {title:'Este carrito tiene un QR de otro operador',backgroundColor:'warning' as const,description:'El cliente pudo haberlo pagado. Quien lo generó debe terminarlo o soltarlo. Si es otra venta, vacía el carrito y agrégala de nuevo.'}
    adoptWalletMarker(marker)
    return {title:'Esta venta tiene un QR abierto',backgroundColor:'warning' as const,description:`Termina o suelta el cobro ${marker.reference} antes de cobrar otra vez.`}
  }
  const handleSubmit = () => {
    const tableBlock = orphanTableCartBlock(data.PRODUCT, values?.tableSessionId)
    if (tableBlock) return sendNotification(tableBlock)
    const pendingBlock = pendingIssueBlock(pendingOrderIssue)
    if (pendingBlock) return sendNotification(pendingBlock)
    // Double-submit guard: prevent a second mutation while one is already in-flight.
    const preflight = salePreflightBlock({
      busy: loadingSale || loadingRegisterSale || loadingControlledSale || isCashOperationLocked(),
      cashManaged: cashManagementEnabled,
      cash: { known: cashControl.known, enabled: cashControl.enabled, problem: cashProblem, paymentConfirmed, confirmationIssue },
      delivery: { enabled: deliveryCheckoutEnabled, ready: Boolean(deliveryCheckout.ready && deliveryCheckout.input && deliveryCheckout.totals), blockingMessage: deliveryCheckout.blockingMessage }
    })
    if (preflight === 'BUSY') return
    if (preflight) return sendNotification(preflight)
    const walletBlock = walletCartBlock()
    if (walletBlock) return sendNotification(walletBlock)
    const liveTaxes = withCartTaxes(data.PRODUCT, taxProfile, taxCategories)
    const audit = auditCart(data, liveTaxes.products.map(p => p.tax))
    const liveTaxIssue = taxQueryIssue || liveTaxes.issue
    // Con impuestos sin resolver no se calcula el carrito exacto (la compuerta corta antes de usarlo).
    const liveExact = !liveTaxIssue && (deliveryCheckoutEnabled || liveTaxes.active) ? exactMerchandise({ ...data, PRODUCT: liveTaxes.products }, audit) : null
    // Impuesto excluido: se cobra encima de la mercancía (el back exige netTotal y pago con impuesto).
    const liveTaxAdded = exactTaxAddedMinor(liveExact?.totals)
    const withTaxAdded = (net: number) => liveTaxAdded > BigInt(0) ? moneyNumber(minor(net) + liveTaxAdded) : net
    const payloadSubtotalMatches = auditPayloadSubtotal(finalArrayProduct, audit.net)
    const cartBlock = saleCartBlock({
      liveTaxIssue, exactIssue: liveExact?.issue, auditValid: audit.valid, auditIssue: audit.issues[0],
      discountPayloadIssue, legacyCartIssue, payloadSubtotalMatches
    })
    if (cartBlock) return sendNotification(cartBlock)

    let freshCheckout: CashCheckoutInfo | null = null
    if (automaticCashChange) {
      const currentIntegrity = auditCart(data, liveTaxes.products.map(p => p.tax))
      freshCheckout = calculateCashCheckout({
        kind: paymentKind,
        subtotal: withTaxAdded(currentIntegrity.net),
        delivery: checkoutDelivery,
        tip,
        receivedText: cashReceived,
        receivedMode: cashReceivedMode,
        hasItems: Boolean(data.PRODUCT?.length),
        integrityMessage: deliveryCheckoutEnabled && !deliveryCheckout.ready ? deliveryCheckout.blockingMessage : currentIntegrity.valid ? undefined : `Los importes del carrito no coinciden. ${currentIntegrity.issues[0] ?? ''}`,
        blockingMessage: checkoutBlocking,
        payableMinor: roundingActive ? roundingChoice.payableMinor : null
      })
    }
    const checkoutBlock = saleCheckoutBlock({
      automatic: automaticCashChange,
      quotedIssue: quotedCheckoutIssue,
      payloadSubtotalMatches,
      checkout: cashCheckout,
      fresh: freshCheckout,
      unresolvedChange: !automaticCashChange && hasUnresolvedChange(paymentKind, values?.change),
      manualCashChangeError: !automaticCashChange && paymentKind === 'cash' && Boolean(errors?.change),
      deliveryValueError: !deliveryCheckoutEnabled && Boolean(errors?.valueDelivery)
    })
    if (checkoutBlock) return sendNotification(checkoutBlock)
    const {
      code: freshCode,
      success,
      error
    } = generateTicket({
      length: 8,
      strategy: 'numeric',
      prefix: 'T-',
      timestamp: true
    })
    if (error) {
      setLoadingSale(false)
      return sendNotification({
        title: 'error',
        backgroundColor: 'error',
        description: 'Lo sentimos, ocurrió un error'
      })
    }
    if (!success) {
      setLoadingSale(false)
      return sendNotification({
        title: 'error',
        backgroundColor: 'error',
        description: 'Lo sentimos, ocurrió un error'
      })
    }

    // convertInteger moved to outer scope above
    const {
      change,
      valueDelivery,
      tableId
    } = values || {
      change: 0,
      valueDelivery: 0,
      tableId: null,
      cliId: null
    }

    const freshCartRef = `REF-${RandomCode(36)}`

    // Snapshot del carrito en el momento del envío. Se usa en update() para
    // descontar el stock en caché; `data.PRODUCT` conserva cantidades y extras
    // seleccionados y puede limpiarse tras el éxito, así que lo fijamos aquí.
    const soldProducts: Product[] = Array.isArray(data?.PRODUCT)
      ? [...data.PRODUCT]
      : []

    // The backend now supports the actual discount type; never convert AMOUNT to PERCENT.
    const discountType = discountPayloadType
    const submittedChange = automaticCashChange ? cashCheckout.change : paymentChangeForMutation(paymentKind, change, convertMoney)
    const submittedDelivery = automaticCashChange ? cashCheckout.delivery : convertMoney(valueDelivery)
    const amountsIssue = saleAmountsIssue(submittedChange, submittedDelivery)
    if (amountsIssue) {
      setLoadingSale(false)
      return sendNotification(amountsIssue)
    }

    const variablesFor = (keys: SaleAttemptKeys) => buildSaleVariables({
      input: stripTypename(
        finalArrayProduct.map((item) => ({
          ...item,
          dataOptional: filterSelectedOptionals(item.dataOptional).map((group: any) => toOptionalInput(group)),
          // Solo los campos de ExtProductFoodInput: el catálogo trae reservedStock/availableStock
          // y GraphQL rechaza la venta completa por campos de input desconocidos.
          dataExtra: (item.dataExtra ?? []).map((extra: any) => toExtraInput(extra)),
          shoppingCartRefCode: keys.cartRef
        }))
      ),
      cliId: values?.cliId,
      code: keys.code,
      tableId,
      tableSessionId: values?.tableSessionId,
      expectedTableSessionVersion: values?.expectedTableSessionVersion,
      pendingOrderId: activePendingOrderId ?? null,
      pendingOrderVersion: pendingLink?.version ?? null,
      change: submittedChange,
      delivery: submittedDelivery,
      tip: automaticCashChange ? cashCheckout.tip : tip,
      deliveryCheckout: deliveryCheckoutEnabled ? { input: deliveryCheckout.input, checkoutTotal: deliveryCheckout.totals?.checkoutTotal } : null,
      payId: data.payId,
      shoppingCartRefCode: keys.cartRef,
      discountType,
      discountValue: discountPayloadValue,
      totalProductsPrice: withTaxAdded(audit.net)
    })
    const freshKeys: SaleAttemptKeys = { code: String(freshCode), cartRef: freshCartRef }
    // F-01: with cash control the persisted payment marker already pins the reference.
    // Without it, a retry of the SAME sale after a lost answer reuses its keys (backend dedup by pCodeRef).
    const intentFingerprint = cashControl.enabled ? '' : saleIntentFingerprint(variablesFor(SALE_INTENT_PLACEHOLDER))
    const { keys: saleKeys, reused } = cashControl.enabled
      ? { keys: freshKeys, reused: false }
      : saleAttempts.begin(intentFingerprint, freshKeys)
    const code = saleKeys.code
    setCode(code)
    const submittedVariables = variablesFor(saleKeys)
    if (cashControl.enabled) {
      try {
        const marker:PaymentAttempt = {...buildPaymentAttempt({reference:String(code),storeId:cashStore,actorId:cashControl.access?.actorId??'',sessionId:cashControl.session?.id??'',payId:String(data.payId??''),kind:configuredKind??'',total:split.main??cashCheckout.total,received:cashCheckout.received,change:cashCheckout.change,authorizationReference,pendingOrderId:activePendingOrderId??null,...(roundingActive?{payable:cashCheckout.payable}:{})}),...(walletVerified?{wallet:true}:{}),...(split.part?{split:split.part}:{})}
        const attempt={marker,variables:{...submittedVariables,...paymentVariables(marker)},pendingOrderId:activePendingOrderId??null,wallet:walletVerified,walletMode}
        if(walletVerified) {
          // Las dos copias antes de pedir el QR: sin ellas, cerrar la aplicación dejaría cobrar la venta otra vez.
          try { keepWalletMarker(localStorage,marker);storeMarker(marker) } catch {
            forgetWalletMarker(marker)
            throw new Error('Este equipo no pudo guardar el cobro y no se generó ningún QR. Libera espacio en el navegador o usa otro medio de pago.')
          }
          setCartWalletReference(marker.reference)
        } else storeMarker(marker)
        attemptRef.current=attempt
        return walletVerified?executeWalletSale(attempt):executeControlledSale(attempt,false)
      } catch(e) {
        sendNotification({title:'No se pudo iniciar el cobro',backgroundColor:'warning',description:e instanceof Error?e.message:'Verifica el pago.'})
        return
      }
    }
    saleSubmissionLock.current=true
    setLoadingSale(true)
    return registerSalesStore({
      variables:
      submittedVariables,
      update(cache, { data: mutationData }) {
        // Solo descontamos stock en caché cuando el backend confirmó la venta.
        // El backend es la fuente de verdad del inventario; esto mantiene la UI
        // del POS sincronizada sin re-fetch, descontando por producto (pId) y
        // por complemento/extra (exPid) las unidades vendidas. `soldProducts`
        // se toma del carrito actual (data.PRODUCT) porque conserva las
        // cantidades y los extras seleccionados.
        const wasSuccessful = Boolean(
          mutationData?.registerSalesStore?.success
        )
        if (!wasSuccessful) return
        updateStockCacheAfterSale(cache, soldProducts, { fromTableSession: Boolean(values?.tableSessionId) })
      }
    })
      .then((response) => {
        if (response) {
          const { data } = response
          const { registerSalesStore } = data ?? {}
          const { success, message } = registerSalesStore ?? {}
          if (success) {
            // F-01/H1: a replayed reference means the sale A already exists, so the success flow (its receipt) is
            // correct; but no NEW sale was written, so the cashier must be told before charging anyone again.
            settledCart.current = cartSignature(removalContext.current.cart)
            const alreadyRegistered = alreadyRegisteredSaleNotice(message, code, saleAttempts.confirm(reused, message))
            // Un solo aviso por venta; `saleReference` permite a quien lo muestra enlazar la venta.
            sendNotification({
              ...(alreadyRegistered ?? { title: 'Éxito', backgroundColor: 'success', description: message || `Venta ${code} registrada.` }),
              saleReference: code
            })
            setPrint(false)
            // Lo cobrado sale del carrito (y de la cookie) ya, sin depender de que alguien cierre la confirmación.
            // Directo al reducer: `dispatch` descarta acciones mientras el cobro sigue bloqueado.
            dispatchReducer({ type: SalesActionTypes.REMOVE_ALL_PRODUCTS } as SalesReducerAction)

            // Complete a resumed order only after the backend confirms the sale.
            if (activePendingOrderId) {
              void updatePendingStatus(activePendingOrderId, 'COMPLETED')
              updatePendingLink(null)
            }

            client.query({
              query: GET_ALL_COUNT_SALES,
              fetchPolicy: 'network-only'
            })
            if (automaticCashChange) clearCheckoutInputs()
            if (deliveryCheckoutEnabled) resetDelivery()
            setValues(initialValuesState)
            handleChange({ target: { name: 'tableId', value: '' } }, false)
            getOneSalesStore({
              variables: {
                pCodeRef: code || ''
              }
            }).then((responseSale: any) => {
              if (responseSale?.data?.getOneSalesStore) {
                const currentSale = responseSale?.data?.getOneSalesStore || {}
                const inComingCodeRef = currentSale?.pCodeRef || null
                if (!inComingCodeRef) return
              }
            })
            onSaleSuccess({
              code: code
            })
          }
        }
        setLoadingSale(false)
      })
      .catch(() => {
        setLoadingSale(false)
        setErrorSale(true)
        setPrint(false)
        sendNotification({
          title: 'error',
          backgroundColor: 'error',
          description: 'Lo sentimos, ocurrió un error'
        })
      })
      .finally(() => {
        saleSubmissionLock.current=false
        setPrint(false)
        setLoadingSale(false)
      })
  }

  const handleProduct = async (PRODUCT: Product) => {
    const requestId = ++productOptionsRequestRef.current
    const { pId } = PRODUCT || {}
    setLoadingExtraProduct(true)
    setDataOptional([])
    setDataExtra([])
    // Do not let a failed request commit another product's options.
    setProduct({ PRODUCT: { pId: null } })

    try {
      if (!pId) throw new Error('Producto no válido')
      const original = data.PRODUCT.find(item => item.pId === pId)

      const [, optionalResult, extrasResult] = await Promise.all([
        productFoodsOne({ variables: { pId } }),
        ExtProductFoodsSubOptionalAll({ variables: { pId } }),
        ExtProductFoodsAll({ variables: { pId } })
      ])
      if (requestId !== productOptionsRequestRef.current) return
      if (optionalResult.error) throw optionalResult.error
      if (extrasResult.error) throw extrasResult.error

      const catalogue = (optionalResult.data?.ExtProductFoodsOptionalAll ?? []) as ExtProductFoodOptional[]
      const catalogueExtras = (extrasResult.data?.ExtProductFoodsAll ?? []) as ExtProductFoodsAll[]

      setDataOptional(restoreOptionalSelection(catalogue, original?.dataOptional))

      // Preserve existing extras behavior and selected quantities, but discard
      // extras no longer in the catalogue. Keep the new catalogue entries too.
      const savedExtras: ExtProductFoodsAll[] = original?.dataExtra ?? []
      const savedIds = new Set(savedExtras.map(extra => extra.exPid))
      const catalogueById = new Map(catalogueExtras.map(extra => [extra.exPid, extra]))
      const finalData = [
        ...savedExtras.flatMap(extra => {
          const current = catalogueById.get(extra.exPid)
          return current ? [{
            ...extra,
            manageStock: current.manageStock,
            stock: current.stock,
            availableStock: current.availableStock
          }] : []
        }),
        ...catalogueExtras.filter(extra => !savedIds.has(extra.exPid))
      ]
      setDataExtra(withExtraLimits(finalData, pId, data.PRODUCT, ownExtraReservationRef.current))
      setProduct({ PRODUCT })
    } catch (error) {
      if (requestId !== productOptionsRequestRef.current) return
      sendNotification({
        title: 'error',
        backgroundColor: 'error',
        description: error instanceof Error ? error.message : 'Lo sentimos, ocurrió un error'
      })
    } finally {
      if (requestId === productOptionsRequestRef.current) {
        setLoadingExtraProduct(false)
      }
    }
  }

  const handleCleanFilter = (): null => {
    if (automaticCashChange) clearCheckoutInputs()
    if (deliveryCheckoutEnabled) resetDelivery()
    setValues(initialValuesState)
    setValuesDates({ fromDate: yearMonthDay, toDate: '' })
    return null
  }

  const disabledModalItems = (dataOptional?.length > 0 || dataExtra?.length > 0) && !loadingExtProductFoodsSubOptionalAll && !loadingExtraProduct

  // La reserva acompaña a la orden retomada hasta cobrarla o descartarla.
  const ownProducts = useMemo(
    () => pendingOrders.find(order => order.id === activePendingOrderId && order.status === 'IN_PROGRESS')?.products,
    [pendingOrders, activePendingOrderId])
  const ownReservation = useMemo(() => reservationCredit(ownProducts), [ownProducts])
  ownReservationRef.current = ownReservation
  ownExtraReservationRef.current = useMemo(() => extraUnits(ownProducts), [ownProducts])

  const allProducts = useMemo(() => {
    const cartMap = new Map(data?.PRODUCT?.map((item: any) => { return [String(item.pId), item] }))

    return productsFood.map(product => {
      const cartItem = cartMap.get(String(product.pId))
      return {
        ...withOwnReservation(product, ownReservation),
        existsInSale: cartMap.has(String(product.pId)),
        ProQuantity: cartItem?.ProQuantity || 0,
        editing: cartItem?.editing ?? false,
        oldQuantity: cartItem?.oldQuantity
      }
    })
  }, [data.PRODUCT, productsFood, ownReservation])



  /**
   * Guarda el carrito como orden nueva. El vínculo se escribe antes de enviar: si la respuesta se pierde (o se recarga
   * la página), reintentar usa el mismo id y cobrar el carrito cierra esa orden en lugar de vender aparte.
   * @param params Carrito y datos de la orden.
   * @param unconfirmed Id y ticket de un guardado anterior sin respuesta.
   * @returns Orden guardada o null.
   */
  const saveNewPendingOrder = async (params: CreatePendingOrderParams, unconfirmed: { id: string, ticket: string } | null): Promise<PendingOrder | null> => {
    const key = unconfirmed ?? createPendingOrderKey()
    updatePendingLink({ orderId: key.id, ticket: key.ticket, version: NEW_ORDER_VERSION, issue: null })
    // Rechazo del primer envío: no se guardó nada. En un reintento, el primero sí pudo quedar guardado.
    return await savePendingOrder(params, key, () => { if (!unconfirmed) updatePendingLink(null) })
  }

  /**
   * Parks the current cart, or updates the same order if it was resumed earlier.
   * The cart is cleared only after the local snapshot has been persisted.
   *
   * @param {Partial<Omit<PendingOrderCustomer, 'id'>>} customerDetails - Optional customer details.
   * @returns {PendingOrder | null} Saved order, or null when saving fails.
   */
  const handleSavePendingOrder = async (
    customerDetails: Partial<Omit<PendingOrderCustomer, 'id'>> = {}
  ): Promise<PendingOrder | null> => {
    if(isCashOperationLocked()) return null
    if (!Array.isArray(data?.PRODUCT) || data.PRODUCT.length === 0) {
      sendNotification({
        title: 'Orden pendiente',
        backgroundColor: 'warning',
        description: 'Agrega al menos un producto antes de enviar la orden a espera.'
      })
      return null
    }

    const customerHasDetails = Object.values(customerDetails).some(Boolean)
    const customer: PendingOrderCustomer | null = values.cliId || customerHasDetails
      ? { id: values.cliId || null, ...customerDetails }
      : null

    const snapshot = {
      products: data.PRODUCT,
      values: automaticCashChange ? { ...values, ...(deliveryCheckoutEnabled ? {deliveryDraft: deliveryCheckout.draft, valueDelivery: pendingDeliveryValue({ requireSelection: deliveryCheckout.requireSelection, posCharge: deliveryCheckout.posCharge, savedValue: values.valueDelivery })} : {}), change: '' } : { ...clearNonCashChange(values, paymentKind) },
      total: totalProductsPrice,
      ...(exactCart.totals ? { taxAdded: formatMinor(exactTaxAddedMinor(exactCart.totals)) } : {}),
      discountType: data.discountType ? String(data.discountType) : String(TypeDiscount.PERCENT),
      discountPercent: Number(data.discountPercent) || 0,
      discountAmount: Number(data.discountAmount) || 0,
      customer
    }

    // Un guardado anterior sin respuesta pudo crear la orden: se reintenta con el mismo id.
    const unconfirmed = pendingLink?.ticket ? { id: pendingLink.orderId, ticket: pendingLink.ticket } : null
    const activeOrder = unconfirmed ? undefined : pendingOrders.find(
      (order) => order.id === activePendingOrderId && order.status === 'IN_PROGRESS'
    )

    const saveBlock = tableCartSaveBlock(data.PRODUCT) ?? pendingSaveBlock(pendingLink, pendingOrderIssue, Boolean(activeOrder ?? unconfirmed))
    if (saveBlock) {
      sendNotification(saveBlock)
      return null
    }

    // El carrito se limpia solo cuando el servidor confirmó que la orden quedó guardada.
    const order = activeOrder
      ? await updatePendingOrder(activeOrder.id, { ...snapshot, status: 'PENDING', version: pendingLink?.version ?? undefined })
      : await saveNewPendingOrder(snapshot, unconfirmed)

    if (!order) return null

    dispatch({ type: SalesActionTypes.REMOVE_ALL_PRODUCTS })
    setValues(initialValuesState)
    updatePendingLink(null)

    sendNotification({
      title: 'Orden en espera',
      backgroundColor: 'success',
      description: activeOrder
        ? `La orden ${order.ticket} fue actualizada y devuelta a la lista de espera.`
        : `La orden ${order.ticket} fue enviada a la lista de espera.`
    })

    return order
  }

  /**
   * Restores a pending-order snapshot to the POS cart.
   * Set replaceCurrent=true only after the UI has confirmed replacing a non-empty cart.
   *
   * @param {string} orderId - Pending order ID.
   * @param {boolean} replaceCurrent - Whether to replace a non-empty current cart.
   * @returns {boolean} Whether the order was resumed successfully.
   */
  /**
   * Loads an open table tab into the cart to charge it. The cart must not be edited
   * afterwards: the backend only closes the tab if the sale equals its consumption.
   *
   * @param session - Tab to charge (id, table, version, items, optional client).
   * @param replaceCurrent - Replace a non-empty cart (confirmed by the UI).
   * @returns Whether the tab was loaded.
   */
  const handleLoadTableSession = (
    session: { sessionId: string; tableId: string; version: number; clientId?: string | null; items: TableSessionCartItem[] },
    replaceCurrent = false
  ): boolean => {
    if (isCashOperationLocked()) return false
    if (data.PRODUCT.length > 0 && !replaceCurrent) {
      sendNotification({
        title: 'Carrito ocupado',
        backgroundColor: 'warning',
        description: 'Confirma el reemplazo del carrito actual antes de cobrar la mesa.'
      })
      return false
    }
    let products: ReturnType<typeof tableSessionToCart>
    try {
      products = tableSessionToCart(session.items)
    } catch (error) {
      sendNotification({ title: 'Cuenta de mesa', backgroundColor: 'error', description: error instanceof Error ? error.message : 'Cuenta inválida' })
      return false
    }
    if (products.length === 0) {
      sendNotification({ title: 'Cuenta vacía', backgroundColor: 'warning', description: 'La mesa no tiene productos por cobrar.' })
      return false
    }
    dispatch({
      type: SalesActionTypes.RESTORE_PENDING_ORDER,
      payload: { products, discountType: String(TypeDiscount.PERCENT), discountPercent: 0, discountAmount: 0 }
    })
    // El carrito pasa de lleno a lleno: sin soltarla, cobrar la mesa cerraría la orden en espera que había antes.
    updatePendingLink(null)
    if (automaticCashChange) clearCheckoutInputs()
    setValues({
      ...initialValuesState,
      cliId: session.clientId ?? '',
      tableId: session.tableId,
      tableSessionId: session.sessionId,
      // No version pin: the backend checks the sale against the tab's consumption and prices,
      // so unrelated edits on another device (guests, note) do not block the charge.
      expectedTableSessionVersion: null
    })

    return true
  }

  const handleResumePendingOrder = async (
    orderId: string,
    replaceCurrent = false
  ): Promise<boolean> => {
    if(isCashOperationLocked()) return false
    const order = pendingOrders.find((item) => item.id === orderId)

    if (!order || !['PENDING', 'IN_PROGRESS'].includes(order.status)) {
      sendNotification({
        title: 'Orden pendiente',
        backgroundColor: 'error',
        description: 'La orden no existe o ya no se puede retomar.'
      })
      return false
    }

    if (data.PRODUCT.length > 0 && !replaceCurrent) {
      sendNotification({
        title: 'Carrito ocupado',
        backgroundColor: 'warning',
        description: 'Confirma el reemplazo del carrito actual antes de retomar esta orden.'
      })
      return false
    }

    if (order.lockedByOther) {
      sendNotification({
        title: 'Orden en curso',
        backgroundColor: 'warning',
        description: `La orden ${order.ticket} la está atendiendo otro dispositivo.`
      })
      return false
    }

    // Retomar es atómico en el servidor: si otro cajero la tomó antes, falla aquí
    // y el carrito actual no se toca.
    const resumedOrder = await resumePendingOrder(order.id)
    if (!resumedOrder) return false

    dispatch({
      type: SalesActionTypes.RESTORE_PENDING_ORDER,
      payload: {
        products: resumedOrder.products,
        discountType: resumedOrder.discountType || String(TypeDiscount.PERCENT),
        discountPercent: resumedOrder.discountPercent,
        discountAmount: resumedOrder.discountAmount
      }
    })

    if (automaticCashChange) clearCheckoutInputs()
    setValues(automaticCashChange ? { ...resumedOrder.values, change: '' } : { ...resumedOrder.values })
    if (deliveryCheckoutEnabled) {
      const saved = resumedOrder.values as typeof resumedOrder.values & { deliveryDraft?: DeliveryDraft }
      // Sin domicilio guardado se retoma con «Sin domicilio», salvo que la orden ya cobrara domicilio (exige elegir).
      deliveryCheckout.restore(saved.deliveryDraft ?? null, restoreNeedsSelection(saved))
    }
    updatePendingLink({ orderId: resumedOrder.id, version: resumedOrder.version ?? null, issue: null })

    sendNotification({
      title: 'Orden retomada',
      backgroundColor: 'success',
      description: `La orden ${resumedOrder.ticket} fue restaurada al carrito.`
    })

    return true
  }

  /** La orden ya se cobró: vacía el carrito sin vender nada. */
  const handleDiscardChargedCart = (): void => {
    if (isCashOperationLocked()) return
    dispatch({ type: SalesActionTypes.REMOVE_ALL_PRODUCTS })
    updatePendingLink(null)
    setValues(initialValuesState)
  }

  /** Decisión explícita (la interfaz la confirma): el carrito deja de ser la orden cobrada y se cobra como otra venta. */
  const handleConvertToNewSale = (): void => {
    if (isCashOperationLocked()) return
    updatePendingLink(null)
  }

  /** Reemplaza el carrito por la orden tal como quedó guardada en el otro equipo. */
  const handleReloadPendingOrder = async (): Promise<boolean> =>
    pendingLinkRef.current ? await handleResumePendingOrder(pendingLinkRef.current.orderId, true) : false

  const handleAddAllProductsToCart = () => {
    for (const product of allProducts) {
      const existsInCart = data.PRODUCT.some((item: any) => { return item.pId === product.pId })
      if (!existsInCart) {
        dispatch({ type: SalesActionTypes.ADD_TO_CART, payload: product })
      } else {
        dispatch({ type: SalesActionTypes.INCREMENT, id: product.pId })
      }
    }
  }

  /**
   * Agrega un producto al carrito reutilizando el flujo existente
   * (`handleAddProduct`), que ya incrementa la cantidad si el producto ya está
   * en el carrito y respeta las reglas (stock, extras, etc.). Es la única vía
   * de "agregar" que usan tanto el click manual como el escaneo.
   */
  const addProductToCart = useCallback((product: Product) => {
    handleAddProduct({
      product,
      dispatch,
      productsFood,
      sendNotification,
      handleGetOneProduct: async ({ pId }: { pId: string }) => {
        if (typeof handleGetOneProduct === 'function') {
          const result = await handleGetOneProduct({ variables: { pId } } as any)
          if (result && result.data && 'productFoodsOne' in result.data) {
            return { data: { productFoodsOne: result.data.productFoodsOne as Product | null } }
          }
          return { data: { productFoodsOne: null } }
        }
        throw new Error('handleGetOneProduct is not a function')
      }
    })
  }, [dispatch, productsFood, sendNotification, handleGetOneProduct])

  /**
   * Controlador central de escaneo. TODAS las fuentes (cámara, lector
   * USB/Bluetooth, imagen, entrada manual) llaman a esta función con el código
   * crudo. Normaliza, deduplica el evento, consulta el backend real y:
   *   - FOUND     → agrega el producto al carrito (o incrementa cantidad).
   *   - NOT_FOUND → devuelve el estado para que la UI ofrezca crear el producto.
   *   - INVALID   → código con formato no válido.
   *   - ERROR     → error de conexión/servidor.
   * Devuelve el `ProcessBarcodeOutcome` para que la UI reaccione (sonido,
   * diálogo de creación, notificación) sin duplicar lógica de negocio.
   */
  const handleProcessBarcode = useCallback(
    async (rawBarcode: string | number | null | undefined): Promise<ProcessBarcodeOutcome> => {
      if(saleSubmissionLock.current || (cashManagementEnabled && (!cashStorageReady || !!cashStorageIssue || !!markerRef.current))) return {status:'ERROR',barcode:String(rawBarcode??''),message:'Verifica el cobro pendiente antes de agregar productos.'}
      return await processBarcode({
        rawBarcode,
        normalize: normalizeBarcode,
        findByBarcode,
        addProductToCart,
        dedupRef: barcodeDedupRef
      })
    },
    [findByBarcode, addProductToCart, cashManagementEnabled, cashStorageReady, cashStorageIssue]
  )

  useEffect(() => {
    Cookies.set(
      keyToSaveData,
      // El carrito y su orden en espera se guardan juntos: otra pestaña nunca deja uno sin la otra.
      JSON.stringify({ ...data, pendingLink: pendingLink ?? undefined, walletReference: cartWalletReference || undefined }),
      {
        domain: typeof domain === 'string' ? domain : undefined,
        path: '/'
      }
    )
  }, [data, domain, pendingLink, cartWalletReference])

  /**
   * "Ajustar a N": sets the rejected cart line to what can still be sold (0 removes it), from the
   * real cart (not the catalog page). Extras, a line no longer in the cart or a locked cart (charge
   * in flight): no-op, the alert stays.
   */
  const adjustStockShortfall = useCallback(() => {
    const locked = isCartLocked()
    const plan = planStockShortfallAdjust(data, stockShortfall, locked)
    if (locked && stockShortfall !== null) {
      sendNotification({ title: 'Stock insuficiente', backgroundColor: 'warning', description: 'Espera a que termine el cobro para ajustar el carrito.' })
    }
    if (plan.action !== null) dispatch({ type: SalesActionTypes.ADJUST_LINE_QUANTITY, payload: plan.action })
    if (plan.close) setStockShortfall(null)
  }, [data, dispatch, isCartLocked, sendNotification, stockShortfall])
  const dismissStockShortfall = useCallback(() => { setStockShortfall(null) }, [])

  return {
    stockShortfall,
    adjustStockShortfall,
    dismissStockShortfall,
    /** Reparto de la venta con otro medio (efectivo + Nequi, tarjeta + transferencia…). */
    splitPayment: { ...split, amount: splitChoice.payId && splitChoice.payId !== split.payId ? '' : splitChoice.amount, choose: setSplitChoice },
    walletVerified, walletMode, walletModes, setWalletMode, walletSetup: wallet.setup, confirmWalletPayment: async (payment: WalletManualPayment): Promise<boolean> => cashControl.session?.id ? await wallet.confirmManual(payment,cashControl.session.id) : false, walletAmount, setWalletAmount, walletCheckout: wallet.checkout, walletBusy: wallet.busy, walletError: wallet.error, refreshWalletCheckout: wallet.refresh, nextWalletQr: wallet.nextQr, releaseWalletCheckout: wallet.release, retryWalletSettlement: wallet.retrySettlement,
    cashControl, cashSessionPaymentPolicy, sessionPaymentSelection, checkoutPaymentMethods, paymentMethodIssue: cashControl.enabled && cashControl.known ? (sessionPaymentIssue || methodResolution.issue) : '', paymentConfirmationBlocker: gate.reason, checkoutAmountIssue: quotedCheckoutIssue, checkoutDiagnostics, paymentConfirmed, paymentConfirmationReady, confirmCurrentPayment, pendingCashReference, cashStorageIssue, cashOperationLocked, recoveringCash, resolvePendingCashReference, retryPendingCashSale, discardPendingCashReference, canDiscardPendingCash: Boolean(pendingCashReference && noChargeReference===pendingCashReference), canRetryPendingCashSale: Boolean(pendingCashReference && attemptRef.current && cashControl.known && cashControl.access?.actorId===attemptRef.current.marker.actorId),
    loading: loading || loadingSale,
    loadingExtraProduct,
    disabledModalItems: !disabledModalItems,
    loadingRegisterSale: loadingRegisterSale || loadingControlledSale,
    errorSale,
    openCurrentSale,
    code,
    totalProductPrice: automaticCashChange || cartTaxes.active ? totalProductsPrice : totalProductPrice,
    // TAX-3.4: carrito con el impuesto por línea y totales del motor (desglose del checkout).
    taxedCart: cartTaxes.products,
    // Estado fiscal de la tienda para avisos del POS (no interviene en ningún cálculo).
    taxStatus: cartFiscalStatus(taxProfile),
    cartTaxTotals: cartTaxes.active && exactCart.totals?.taxSummary ? { taxIncluded: exactCart.totals.taxIncluded ?? 0, taxAdded: exactCart.totals.taxAdded ?? 0, taxSummary: exactCart.totals.taxSummary, ...(exactCart.totals.taxBorneByMerchant ? { taxBorneByMerchant: exactCart.totals.taxBorneByMerchant } : {}) } : null,
    saveDataState,
    product,
    data,
    openCommentModal,
    inputValue,
    arrayProduct,
    delivery,
    valuesDates,
    print,
    finalFilter,
    showMore,
    search,
    values: checkoutValues,
    paymentKind,
    cashCheckout: automaticCashChange ? cashCheckout : undefined,
    // Aviso de redondeo de efectivo con consentimiento explícito del cajero.
    cashRounding: roundingOffer && roundingChoice
      ? {
          message: roundingOffer.message,
          total: moneyNumber(roundingOffer.totalMinor),
          payable: moneyNumber(roundingChoice.payableMinor),
          rounding: signedMoneyNumber(roundingChoice.roundingMinor),
          unit: moneyNumber(roundingOffer.unitMinor),
          active: roundingActive,
          // Sentido aceptado o, sin consentimiento, el propuesto (configuración del comercio).
          direction: roundingChoice.direction,
          // Sentidos que el cajero puede elegir en esta venta, el propuesto primero.
          options: [roundingOffer.options.DOWN, roundingOffer.options.UP]
            .filter((option): option is NonNullable<typeof option> => option !== null)
            .sort((a, b) => Number(b.direction === roundingOffer.direction) - Number(a.direction === roundingOffer.direction))
            .map(option => ({ direction: option.direction, payable: moneyNumber(option.payableMinor), rounding: signedMoneyNumber(option.roundingMinor) })),
          accept: (direction?: CashRoundingDirection) => { roundingConsent.accept(direction === 'UP' || direction === 'DOWN' ? (roundingOffer.options[direction] ? direction : roundingOffer.direction) : undefined) },
          clear: roundingConsent.clear
        }
      : null,
    deliveryCheckout,
    cartIntegrity: automaticCashChange ? cartIntegrity : undefined,
    handleCashReceivedChange,
    authorizationReference: {
      value: authorizationReference,
      visible: authorizationReferenceVisible,
      onChange: setAuthorizationReference
    },
    initialStateSales,
    productsFood: allProducts,
    modalItem,
    sumExtraProducts: 19999999,
    oneProductToComment: oneProductToComment ?? null,
    dataProduct: dataProduct?.productFoodsOne || {},
    dataOptional: dataOptional || [],
    dataExtra: dataExtra || [],
    fetchMore,
    pagination: categoryIds === null ? undefined : pagination,
    discountableSubtotal,
    tip,
    handleTipChange,
    discount: data.discountAmount ?? 0,
    discountPercent: data.discountPercent ?? 0,
    discountAmount: data.discountAmount ?? 0,
    datCat: categories,
    loadingCategories,
    currentPage,
    // Skeleton solo sin datos: una página cacheada se pinta y revalida en segundo plano.
    loadingProduct: loadingWithoutData,
    updatingProducts,
    handleChangeCheck,
    errors,
    handleUpdateAllExtra,
    handleAddAllProductsToCart,
    dispatch,
    handlePageChange,
    handleComment,
    setModalItem,
    handleChangeFilter,
    handleProduct,
    handleChange,
    setOpenCurrentSale,
    setErrors,
    onChangeInput,
    handleAddProduct: (product: Product) => {
      handleAddProduct({
        product,
        dispatch,
        productsFood,
        sendNotification,
        handleGetOneProduct: async ({ pId }: { pId: string }) => {
          if (typeof handleGetOneProduct === 'function') {
            const result = await handleGetOneProduct({ variables: { pId } } as any)
            if (result && result.data && 'productFoodsOne' in result.data) {
              return { data: { productFoodsOne: result.data.productFoodsOne as Product | null } }
            }
            return { data: { productFoodsOne: null } }
          }
          throw new Error('handleGetOneProduct is not a function')
        }
      })
    },
    /**
     * Controlador central de escaneo (fuente única de verdad para cámara,
     * lector USB/Bluetooth, imagen y entrada manual). Devuelve el resultado
     * diferenciado (FOUND/NOT_FOUND/INVALID/ERROR/DUPLICATE_EVENT) para que la
     * UI reaccione (agregar, ofrecer creación, avisar, sonido).
     */
    processBarcode: handleProcessBarcode,
    /**
     * Agrega al carrito un producto por su código de barras consultando el
     * BACKEND real (ya no solo la lista en memoria). Internamente usa el
     * controlador central `processBarcode`. Si el producto no existe o el
     * código es inválido, notifica y devuelve el resultado para que el llamador
     * decida (p. ej. ofrecer crear el producto).
     *
     * Fast-path: si el producto ya está cargado en memoria se agrega al
     * instante (sin esperar red), pero igual pasa por el controlador para
     * mantener la deduplicación y el estado consistentes.
     */
    handleAddProductByBarcode: async (
      barcode: string | number
    ): Promise<ProcessBarcodeOutcome> => {
      const outcome = await handleProcessBarcode(barcode)

      if (outcome.status === 'NOT_FOUND') {
        // Fallback de cortesía: por si el producto está en memoria pero el
        // backend aún no lo refleja (p. ej. recién creado). No reemplaza la
        // consulta: solo evita un falso "no encontrado" para datos ya cargados.
        const memo = findProductByBarcode(outcome.barcode, allProducts)
        if (memo) {
          addProductToCart(memo)
          return {
            status: 'FOUND',
            barcode: outcome.barcode,
            product: memo,
            message: 'Producto agregado al carrito.'
          }
        }
        sendNotification({
          title: 'Producto no encontrado',
          backgroundColor: 'warning',
          description: `No hay ningún producto con el código de barras ${outcome.barcode}.`
        })
      } else if (outcome.status === 'INVALID') {
        sendNotification({
          title: 'Código inválido',
          backgroundColor: 'warning',
          description: outcome.message
        })
      } else if (outcome.status === 'ERROR') {
        sendNotification({
          title: 'Error',
          backgroundColor: 'error',
          description: outcome.message
        })
      }

      return outcome
    },
    handleRemoveValue: (params: { name: string; pId: string; value?: string | null }) => {
      return handleRemoveComment({
        ...params,
        values,
        setValues,
        sendNotification,
        dispatch
      })
    },
    setDelivery,
    setValues,
    setShowMore,
    PriceRangeFunc,
    handleCleanFilter,
    handleSubmit,
    handleChangeFilterProduct,
    handleDecrementExtra,
    handleRemoveExtra,
    handleSetExtraQuantity,
    setTotalProductPrice,
    setInputValue,
    getSortedProduct,
    handleAddOptional,
    handleIncrementExtra,
    setProduct,
    setPrint: handlePrint,
    PRODUCT,

    // Filtros del modal (reusables)
    appliedFilters,
    handleApplyFilters,
    handleClearFilters,

    // Pending orders
    activePendingOrderId,
    pendingOrderIssue,
    handleDiscardChargedCart,
    handleConvertToNewSale,
    handleReloadPendingOrder,
    handleSavePendingOrder,
    handleResumePendingOrder,
    handleLoadTableSession,
    pendingOrders,
    activePendingOrders,
    pendingOrdersCount,
    isPendingOrdersReady,
    isPendingOrdersSaving,
    isPendingOrdersLoading,
    pendingOrdersRealtime,
    canPersistPendingOrders,
    canClearPendingOrders,
    resumePendingOrder,
    removePendingOrder,
    updatePendingOrder,
    updatePendingStatus,
    clearPendingOrders,
    persistPendingOrder,
    searchPendingOrders
  }
}
