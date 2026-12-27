import { useApolloClient, useMutation } from '@apollo/client'
import { useEffect, useRef, useState } from 'react'

import { GET_ALL_CATEGORIES_WITH_PRODUCT } from '../useCatWithProduct/queries'
import {
  GET_ALL_PRODUCT_STORE,
  UPDATE_PRODUCT_FOOD
} from '../useProductsFood/queriesStore'
import { useTagsProducts } from '../useProductsFood/usetagsProducts'
import { useSetImageProducts } from '../useSetImageProducts'
import { useStore } from '../useStore'
import { useRegisterTagToProduct } from '../useTagProducts'
import { buildProductTaxInput } from '../useTaxes/helpers'

// import { getCatProductsWithProduct } from './helpers/manageCacheDataCatProduct'
import { newCreateKey } from './helpers/createKey'
import { useEditImageProduct } from './helpers/useEditImageProduct'

import type { SendNotificationFn } from 'typesdefs'

type UseCreateProductProps = {
  router?: any
  image?: string | null
  setAlertBox?: (args: { message: string; duration?: number }) => void
  sendNotification?: SendNotificationFn
  /**
   * Código de barras para precargar el formulario (p. ej. cuando se llega
   * desde el escáner de ventas con un código que no existía). Opcional.
   */
  initialBarcode?: string | null
  /**
   * Callback invocado UNA sola vez por producto tras una creación exitosa.
   * Recibe el producto recién creado (con pId, precio, barcode, etc.). Lo usa
   * el flujo de ventas para agregarlo automáticamente al carrito (AC-10) sin
   * duplicar la lógica de creación. En el catálogo normal se omite.
   */
  onProductCreated?: (product: Record<string, any>) => void
  /** Cantidad inicial segura para contextos que crean el producto para una compra. */
  initialStock?: number
}


/**
 * Mínimo/máximo de inventario listos para el input. Se omiten si no son
 * enteros válidos (el backend valida `maxStock` como número, no admite null).
 * @param values Valores del formulario de producto.
 * @returns Límites de inventario a enviar.
 */
const stockLimits = (values: unknown): { minStock?: number, maxStock?: number } => {
  const { minStock, maxStock } = (values ?? {}) as { minStock?: unknown, maxStock?: unknown }
  const toInt = (value: unknown): number | undefined => {
    if (value === null || value === undefined || value === '') return undefined
    const parsed = Number(value)
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined
  }
  const min = toInt(minStock)
  const max = toInt(maxStock)
  return {
    ...(min !== undefined ? { minStock: min } : {}),
    ...(max !== undefined && max > 0 ? { maxStock: max } : {})
  }
}

export const useCreateProduct = ({
  image,
  setAlertBox = () => {},
  sendNotification = () => {},
  initialBarcode = '',
  onProductCreated,
  initialStock = 1
}: UseCreateProductProps) => {
  const [errors, setErrors] = useState<{
    names: boolean
    ProPrice: boolean
    ProDescuento: boolean
    ProDescription: boolean
    ProWeight: boolean
    ProHeight: boolean
    ValueDelivery: boolean
    carProId?: boolean
    tags?: boolean
  }>({
    names: false,
    ProPrice: false,
    ProDescuento: false,
    ProDescription: false,
    ProWeight: false,
    ProHeight: false,
    ValueDelivery: false
  })

  const [values, setValues] = useState({
    ProPrice: 0,
    ProDescuento: 0,
    ProDescription: '',
    ProWeight: '',
    ProHeight: '',
    ValueDelivery: 0,
    carProId: '',
    // Precarga del código de barras cuando llega desde el escáner. El usuario
    // puede editarlo si el escaneo leyó una etiqueta equivocada.
    ProBarCode: `${initialBarcode ?? ''}`
  })

  const STEPS = Object.freeze({
    PRODUCT: 0,
    DESSERTS: 1,
    COMPLEMENTS: 2,
    AVAILABILITY: 3
  })

  const [updateImageProducts] = useSetImageProducts()

  // El nombre vive solo en memoria: el formulario abre vacío. Al volver a Detalles de un
  // producto ya creado lo repone `hydrateProductForm` con el dato del backend.
  const [names, setName] = useState('')
  useEffect(() => {
    // Limpia el borrador que versiones anteriores dejaban en localStorage.
    try { window.localStorage.removeItem('productName') } catch { /* almacenamiento no disponible */ }
  }, [])
  const [showMore, setShowMore] = useState(50)
  const [search, setSearch] = useState('')
  const [active, setActive] = useState<number>(STEPS.PRODUCT)
  const [pId, setPid] = useState<string | null>(null)

  // Filtros
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [filter, setFilter] = useState<{
    gender: string[]
    desc: string[]
    specialty: string[]
  }>({
    gender: [],
    desc: [],
    specialty: []
  })

  const initialState = {
    alt: '/images/default-banner.png',
    src: '/images/default-banner.png'
  }

  const [{ alt, src }, setPreviewImg] = useState(initialState)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const [arrTags, setTags] = useState<string[]>([])

  // Guard anti-doble: evita que onProductCreated agregue el mismo producto al
  // carrito dos veces si handleRegister se dispara más de una vez (doble click,
  // StrictMode, reintentos). Guarda los pId ya notificados.
  const notifiedCreatedRef = useRef<Set<string>>(new Set())

  // Identifica el alta en curso: se conserva hasta que el servidor confirme, para que reintentar tras
  // un corte de red devuelva el producto ya creado en vez de crear otro.
  const createKeyRef = useRef<string | null>(null)

  // Stock
  const [stock, setStock] = useState(Math.max(0, Math.trunc(initialStock)))

  // El manejo de stock está habilitado por defecto
  const [checkStock, setCheckStock] = useState(true)

  const handleIncreaseStock = () => {
    setStock(prevStock => prevStock + 1)
  }

  // Mismo mínimo que el stock escrito a mano (0 = agotado); nunca sube al restar.
  const handleDecreaseStock = () => {
    setStock(prevStock => Math.max(0, prevStock - 1))
  }

  /**
   * Stock escrito a mano: entero >= 0 (0 = agotado).
   * @param value cantidad escrita por el usuario
   */
  const handleChangeStock = (value: number) => {
    const parsed = Math.trunc(Number(value))
    setStock(Number.isFinite(parsed) ? Math.max(0, parsed) : 0)
  }

  // Activar o desactivar el manejo de stock
  const handleCheckStock = () => {
    setCheckStock(prev => !prev)
  }

  const [dataStore] = useStore()

  const {
    data,
    tags,
    setNewTags,
    newTags,
    handleRemoveTag,
    handleRegister: handleRegisterTags,
    handleAddTag,
    handleClearSelectedTag,
    handleAddDraftTag,
    handleRemoveDraftTag,
    registerTags: handleRegisterDraftTags,
    loadingTags: loadingRegisterTags
  } = useTagsProducts({ sendNotification })

  // Asocia el tag seleccionado al producto recién creado (FK tgId en producto).
  const [handleRegisterTagToProduct] = useRegisterTagToProduct()

  // Estados de disponibilidad
  const [check, setCheck] = useState({
    availability: true,
    noAvailability: false,
    desc: false,
    freeShipping: false
  })

  const handleCheck = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target

    return setCheck(prev => ({
      ...prev,
      [name]: checked
    }))
  }

  const handleUpdateBanner = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const { files } = event.target

    if (files && files.length) {
      setPreviewImg({
        src: URL.createObjectURL(files[0]),
        alt: files[0].name
      })
    } else {
      setPreviewImg(initialState)
    }
  }

  const handleChange = (
    e: { target: { name: string; value: string } },
    error = false
  ) => {
    const { name, value } = e.target

    setValues(prev => ({
      ...prev,
      [name]: value
    }))

    setErrors(prev => ({
      ...prev,
      [name]: error
    }))
  }

  const handleChangeFilter = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setSearch(e.target.value)
  }

  const onClickSearch = () => {
    // Implementar lógica de búsqueda si es necesario
  }

  const onClickClear = () => {
    setFilter({
      gender: [],
      desc: [],
      specialty: []
    })
  }

  const handleChangeClick = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const {
      name,
      value,
      checked
    } = e.target

    if (checked) {
      setFilter(prev => ({
        ...prev,
        [name]: [
          ...prev[name as keyof typeof prev],
          value
        ]
      }))
    } else {
      setFilter(prev => ({
        ...prev,
        [name]: prev[name as keyof typeof prev].filter(
          (f: string) => f !== value
        )
      }))
    }
  }

  const handleCheckFreeShipping = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    handleCheck(e)

    setValues(prev => ({
      ...prev,
      ValueDelivery: 0
    }))
  }

  const client = useApolloClient()

  const [updateProductFoods, { loading }] = useMutation(
    UPDATE_PRODUCT_FOOD,
    {}
  )

  const onTargetClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click()
    }
  }

  // Manejo de imagen del producto
  useEditImageProduct({
    sendNotification: (args) => {
      const {
        backgroundColor = '',
        title,
        description
      } = args

      sendNotification({
        backgroundColor,
        title,
        description
      })
    },
    initialState
  })

  /**
   * Inyecta un producto recién creado en la caché de Apollo.
   *
   * `ProductFood` no se normaliza (no tiene id/keyFields), así que los objetos
   * viven embebidos en cada query. Por eso insertamos el objeto completo dentro
   * de los arrays cacheados en vez de usar writeFragment + referencias.
   *
   * Estrategia (en orden):
   *  1. Antepone el objeto a cada `productFoodsAll` ya cacheada (listado plano)
   *     e incrementa totalRecords de su paginación.
   *  2. Antepone el objeto al `productFoodsAll` anidado de su categoría dentro
   *     de getCatProductsWithProduct.
   *  3. Si no se pudo insertar en ningún listado cacheado (o algo falló), hace
   *     un refetch a la base de datos como último recurso.
   *
   * @param root0 - Parámetros.
   * @param root0.productData - Datos del producto devueltos por la mutación.
   * @param root0.formValues  - Valores del formulario para completar campos
   *                            que la mutación no retorna (stock, imagen, etc.).
   * @returns El objeto de producto enriquecido construido (para el callback de
   *   auto-add al carrito), o `null` si no hay pId.
   */
  const injectNewProductIntoCache = ({
    productData,
    formValues
  }: {
    productData: any
    formValues: Record<string, any>
  }): Record<string, any> | null => {
    const pId = productData?.pId
    if (!pId) return null

    const nowIso = new Date().toISOString()
    const idStore = dataStore?.idStore || ''
    const carProId = productData?.carProId ?? formValues?.carProId ?? null

    // Objeto que se inserta embebido en los listados. Incluye los campos que
    // leen tanto productFoodsAll (lista plana) como el productFoodsAll anidado
    // dentro de getCatProductsWithProduct, con __typename para consistencia.
    const newProduct = {
      __typename: 'ProductFood',
      pId,
      sizeId: productData?.sizeId ?? null,
      colorId: productData?.colorId ?? null,
      stock: formValues?.stock ?? productData?.stock ?? 0,
      manageStock: formValues?.manageStock ?? productData?.manageStock ?? true,
      carProId,
      caId: productData?.caId ?? null,
      cId: productData?.cId ?? null,
      dId: productData?.dId ?? null,
      ctId: productData?.ctId ?? null,
      fId: productData?.fId ?? null,
      idStore,
      pName: productData?.pName ?? formValues?.pName ?? '',
      // La piden los listados: sin ella la fila quedaría incompleta y el carrito no la mostraría.
      measureUnit: productData?.measureUnit ?? null,
      getOneTags: null,
      ProPrice: productData?.ProPrice ?? formValues?.ProPrice ?? 0,
      ProBarCode: productData?.ProBarCode ?? formValues?.ProBarCode ?? null,
      ProDescuento: productData?.ProDescuento ?? formValues?.ProDescuento ?? 0,
      free: productData?.free ?? 0,
      ProUniDisponibles: productData?.ProUniDisponibles ?? null,
      ProDescription: productData?.ProDescription ?? formValues?.ProDescription ?? '',
      ProProtegido: productData?.ProProtegido ?? null,
      ProAssurance: productData?.ProAssurance ?? null,
      ValueDelivery: productData?.ValueDelivery ?? formValues?.ValueDelivery ?? null,
      ProStar: productData?.ProStar ?? 0,
      sTateLogistic: productData?.sTateLogistic ?? 1,
      ProImage: productData?.ProImage ?? formValues?.ProImage ?? '/images/placeholder-image.webp',
      ProWidth: productData?.ProWidth ?? null,
      ProHeight: productData?.ProHeight ?? formValues?.ProHeight ?? null,
      ProLength: productData?.ProLength ?? null,
      ProWeight: productData?.ProWeight ?? formValues?.ProWeight ?? '',
      ProQuantity: productData?.ProQuantity ?? null,
      ProOutstanding: productData?.ProOutstanding ?? formValues?.ProOutstanding ?? 0,
      createdAt: productData?.createdAt ?? nowIso,
      updatedAt: productData?.updatedAt ?? nowIso,
      ProDelivery: productData?.ProDelivery ?? formValues?.ProDelivery ?? 0,
      ProVoltaje: productData?.ProVoltaje ?? null,
      pState: productData?.pState ?? 1,
      feat: productData?.feat ?? null,
      area: productData?.area ?? null,
      product_availables: []
    }

    try {
      // IMPORTANTE: `ProductFood` no tiene `id`/`_id` ni `keyFields` definidos
      // en la caché, así que Apollo NO normaliza estos objetos: viven embebidos
      // dentro de cada query. Por eso NO usamos writeFragment + refs (eso fallaba
      // con "Missing field while writing result" porque cache.identify devolvía
      // undefined al no haber keyField). En su lugar insertamos el objeto
      // completo directamente dentro de los arrays cacheados.

      let insertedSomewhere = false

      // 1. Antepone el producto a cada campo productFoodsAll cacheado
      //    (el listado plano de GET_ALL_PRODUCT_STORE).
      client.cache.modify({
        fields: {
          productFoodsAll (existing: any) {
            // Caso lista plana: { success, message, pagination, data: [...] }
            if (existing && Array.isArray(existing?.data)) {
              const alreadyExists = existing.data.some(
                (item: any) => item?.pId === pId
              )
              if (alreadyExists) return existing

              const prevPagination = existing?.pagination ?? {}
              const prevTotal = Number(prevPagination?.totalRecords ?? existing.data.length) || 0

              insertedSomewhere = true
              return {
                ...existing,
                data: [newProduct, ...existing.data],
                pagination: {
                  ...prevPagination,
                  totalRecords: prevTotal + 1
                }
              }
            }
            return existing
          }
        }
      })

      // 2. Antepone el producto al productFoodsAll anidado de la categoría
      //    correspondiente dentro de getCatProductsWithProduct.
      client.cache.modify({
        fields: {
          getCatProductsWithProduct (existing: any) {
            const list = existing?.catProductsWithProduct
            if (!Array.isArray(list) || list.length === 0) return existing
            if (!carProId) return existing

            let changed = false
            const updatedList = list.map((cat: any) => {
              if (cat?.carProId !== carProId) return cat

              const nestedArr = Array.isArray(cat?.productFoodsAll)
                ? cat.productFoodsAll
                : []

              const alreadyExists = nestedArr.some(
                (item: any) => item?.pId === pId
              )
              if (alreadyExists) return cat

              changed = true
              insertedSomewhere = true
              return {
                ...cat,
                productFoodsAll: [newProduct, ...nestedArr]
              }
            })

            return changed
              ? { ...existing, catProductsWithProduct: updatedList }
              : existing
          }
        }
      })

      if (insertedSomewhere) {
        // El producto quedó inyectado en al menos un listado cacheado; no es
        // necesario tocar la DB.
        return newProduct
      }
    } catch (err) {
      // Si algo falla al manipular la caché, caemos al refetch de la DB.
      console.error('useCreateProduct: fallo inyectando producto en caché', err)
    }

    // Último recurso: re-consultar a la base de datos si la caché no se pudo
    // actualizar o la validación no confirmó el producto.
    client
      .refetchQueries({
        include: [GET_ALL_PRODUCT_STORE, GET_ALL_CATEGORIES_WITH_PRODUCT]
      })
      .catch((err: unknown) => {
        console.error('useCreateProduct: fallo al refetch de productos', err)
      })

    // Aun si no se pudo inyectar en caché, devolvemos el objeto construido para
    // que el callback (auto-add al carrito) pueda usarlo.
    return newProduct
  }

  // Registro del producto
  const handleRegister = async () => {
    const {
      ProPrice,
      ProDescuento,
      ProDescription,
      ProWeight,
      ProHeight,
      ValueDelivery,
      carProId,
      ProBarCode
    } = values ?? {
      ProPrice: 0,
      ProDescuento: 0,
      ProDescription: '',
      ProWeight: '',
      ProHeight: 0,
      ValueDelivery: 0,
      carProId: '',
      ProBarCode: ''
    }

    if (!carProId && !names) {
      setErrors({
        ...errors,
        carProId: true
      })

      return
    }

    const ProImage = '/images/placeholder-image.webp'
    // SKU: lo genera el backend con formato {CAT}-{NNNNNN} (p. ej. HAM-000123).
    // Solo se envía si el usuario escribió uno propio (el backend valida que no exista).
    const manualSku = `${(values as { pCode?: string } | undefined)?.pCode ?? ''}`.trim()

    try {
      createKeyRef.current ??= newCreateKey()
      // Construcción del input
      const input = {
        createKey: createKeyRef.current,
        idStore: dataStore?.idStore || '',
        // Envío gratis solo anula el domicilio; el precio del producto se conserva.
        ProPrice,
        ProDescuento,
        ValueDelivery: check?.desc ? 0 : ValueDelivery,
        ProDescription,
        // Sin espacios en los extremos ni repetidos: así se guarda y se busca.
        pName: `${names ?? ''}`.replace(/\s+/g, ' ').trim(),
        manageStock: checkStock,
        ...(manualSku ? { pCode: manualSku } : {}),
        carProId,

        // Cómo consigue el producto (PREPARED | PURCHASED). Sin elegir no se envía.
        ...((values as { supplyType?: string | null }).supplyType ? { supplyType: (values as { supplyType?: string | null }).supplyType } : {}),
        // En qué se mide cada unidad (gramo, kilogramo…). Opcional: sin elegir no se envía.
        ...((values as { measureUnit?: string | null }).measureUnit ? { measureUnit: (values as { measureUnit?: string | null }).measureUnit } : {}),

        // Inventario (stock, mínimo y máximo) solo cuando se controla.
        ...(checkStock ? { stock, ...stockLimits(values) } : {}),

        pState: 1,
        sTateLogistic: 1,
        ProStar: 0,
        ProImage,
        ProHeight: Number.parseFloat(ProHeight),
        ProWeight,
        ProOutstanding: check?.desc ? 1 : 0,
        ProDelivery: check?.desc ? 1 : 0,

        // Enviar el código de barras solo si el usuario lo ingresó; si va vacío
        // el backend genera un EAN-13 válido automáticamente.
        ...(`${ProBarCode ?? ''}`.trim() ? { ProBarCode: `${ProBarCode}`.trim() } : {}),

        // Impuesto: null = hereda la categoría / "precio incluye" de la tienda.
        ...buildProductTaxInput(values)
      }

      const response = await updateProductFoods({
        variables: {
          input
        }

        // update (cache) {
        //   cache.modify({
        //     fields: {
        //       productFoodsAll (dataOld = []) {
        //         return cache.writeQuery({
        //           query: GET_ALL_FOOD_PRODUCTS,
        //           data: dataOld
        //         })
        //       }
        //     }
        //   })
        // }
      })

      const { data } = response

      const dataResponse = data?.updateProductFoods
      // Con `errorPolicy: 'all'` un rechazo GraphQL llega sin datos y con `errors`. La clave del alta se
      // conserva: si el producto sí quedó, reintentar lo devuelve.
      if (!dataResponse) {
        throw new Error(response.errors?.[0]?.message ?? 'El servidor no confirmó el producto. Vuelve a intentarlo: no se duplicará.')
      }

      const {
        success,
        data: productData
      } = dataResponse

      const pId = productData?.pId

      if (success) {
        // eslint-disable-next-line require-atomic-updates -- la clave se renueva solo tras confirmar el alta
        createKeyRef.current = null
        setPid(pId ?? null)
        // Asociamos el tag seleccionado al producto recién creado. El tag ya
        // existe (lo trae la lista de tags guardados), así que solo enlazamos su
        // tgId al producto; el backend actualiza la FK tgId del producto y el
        // campo getOneTags del producto pasa a devolver ese tag.
        const selectedTagId = tags?.id
        if (selectedTagId && pId) {
          // El producto ya existe: un fallo al asociar la etiqueta no debe
          // impedir que onProductCreated notifique la creación.
          try {
            await handleRegisterTagToProduct({
              pId,
              tgId: selectedTagId
            })
          } catch {
            sendNotification?.({
              backgroundColor: 'warning',
              title: 'El producto se creó sin etiqueta',
              description: 'No se pudo asociar la etiqueta. Asígnala al editar el producto.'
            })
          }
        }

        // Inyecta el producto recién creado en la caché de Apollo para que
        // los listados (productFoodsAll y getCatProductsWithProduct) lo
        // muestren de inmediato sin tener que volver a consultar el servidor.
        const createdProduct = injectNewProductIntoCache({
          productData,
          formValues: {
            ProPrice,
            ProDescuento,
            ValueDelivery: check?.desc ? 0 : ValueDelivery,
            ProDescription,
            ProWeight,
            ProHeight: Number.parseFloat(ProHeight) || 0,
            stock: checkStock ? stock : 0,
            manageStock: checkStock,
            carProId,
            pName: names,
            ProImage,
            ProBarCode,
            ProOutstanding: check?.desc ? 1 : 0,
            ProDelivery: check?.desc ? 1 : 0
          }
        })

        // Notifica al contexto de ventas (AC-10): agrega el producto creado al
        // carrito. Guard anti-doble por pId para no agregarlo dos veces si
        // handleRegister se ejecuta más de una vez.
        if (
          typeof onProductCreated === 'function' &&
          createdProduct?.pId &&
          !notifiedCreatedRef.current.has(String(createdProduct.pId))
        ) {
          notifiedCreatedRef.current.add(String(createdProduct.pId))
          try {
            onProductCreated(createdProduct)
          } catch (cbError) {
            console.error('useCreateProduct: onProductCreated callback error', cbError)
          }
        }
      }

      const { errors } = response?.data?.updateProductFoods ?? {
        errors: []
      }

      if (errors?.length > 0) {
        errors.forEach((error: { message: string }) => {
          sendNotification?.({
            backgroundColor: 'error',
            title: 'Error',
            description: error.message
          })
        })
      }

      // Actualizar imagen
      if (image !== null) {
        try {
          if (typeof updateImageProducts === 'function') {
            await updateImageProducts({
              pId: response?.data?.updateProductFoods?.data?.pId,
              image: image as string
            })
          }
        } catch {
          sendNotification?.({
            backgroundColor: 'error',
            title: `Ocurrió un error en la imagen en el producto ${names}`,
            description: 'error'
          })
        }
      }

      // eslint-disable-next-line
      return response

    } catch (error) {
      if (error instanceof Error) {
        sendNotification?.({
          backgroundColor: 'error',
          title: 'Error',
          description: error.message
        })
      }

      setAlertBox({
        message: 'Ha ocurrido un error',
        duration: 7000
      })
    }
  }

  // Manejo de etiquetas
  const changeHandler = (name: string, value: any) => {
    if (name === 'tags') {
      setTags(value)

      if (value.length > 0 && errors.tags) {
        setErrors(prev => ({
          ...prev,
          tags: false
        }))
      }
    }
  }

  /**
   * Deja el formulario como recién abierto: sin producto, valores, tags ni errores.
   * Se usa al terminar («crear otro producto») y al descartar el flujo.
   */
  const resetProductForm = () => {
    createKeyRef.current = null
    setValues({
      ProPrice: 0,
      ProDescuento: 0,
      ProDescription: '',
      ProWeight: '',
      ProHeight: '',
      ValueDelivery: 0,
      carProId: '',
      ProBarCode: ''
    })
    setName('')
    setPid(null)
    setStock(Math.max(0, Math.trunc(initialStock)))
    setCheckStock(true)
    setCheck({ availability: true, noAvailability: false, desc: false, freeShipping: false })
    setErrors({
      names: false,
      ProPrice: false,
      ProDescuento: false,
      ProDescription: false,
      ProWeight: false,
      ProHeight: false,
      ValueDelivery: false
    })
    setPreviewImg(initialState)
    setTags([])
    setActive(STEPS.PRODUCT)
  }

  /**
   * Sincroniza el formulario con el producto guardado en el backend (fuente de
   * verdad): códigos generados, montos normalizados e inventario.
   * @param product - Producto devuelto por el backend.
   */
  const hydrateProductForm = (product: Record<string, any> | null | undefined) => {
    if (!product?.pId) return
    setPid(String(product.pId))
    setName(`${product.pName ?? ''}`)
    setValues(prev => ({
      ...prev,
      ProPrice: Number(product.ProPrice ?? 0) || 0,
      ProDescuento: Number(product.ProDescuento ?? 0) || 0,
      ValueDelivery: Number(product.ValueDelivery ?? 0) || 0,
      ProDescription: `${product.ProDescription ?? ''}`,
      carProId: `${product.carProId ?? ''}`,
      ProBarCode: `${product.ProBarCode ?? ''}`,
      pCode: `${product.pCode ?? ''}`,
      // Solo si el backend los devolvió: una consulta sin estos campos no debe borrarlos.
      ...(product.minStock !== undefined ? { minStock: Number(product.minStock ?? 0) || 0 } : {}),
      ...(product.maxStock !== undefined ? { maxStock: product.maxStock === null ? null : Number(product.maxStock) } : {}),
      ...(product.supplyType !== undefined ? { supplyType: product.supplyType } : {}),
      ...(product.measureUnit !== undefined ? { measureUnit: product.measureUnit } : {}),
      taxCode: product.taxCode ?? '',
      priceIncludesTax: product.priceIncludesTax ?? null
    }))
    setStock(Number(product.stock ?? 0) || 0)
    setCheckStock(product.manageStock !== false)
    setCheck(prev => ({ ...prev, desc: Number(product.ProDelivery ?? 0) === 1 }))
  }

  return {
    errors,
    src,
    names,
    setName,
    alt,
    showMore,
    success: true,
    fileInputRef,
    values,
    search,
    stock,
    pId,
    dataTags: data,
    tags,
    checkStock,
    loading,
    active,
    idStore: dataStore?.getStore?.idStore || '',
    arrTags,
    newTags,
    setNewTags,
    setPid,
    handleChange,
    onClickClear,
    handleChangeClick,
    handleChangeFilter,
    handleUpdateBanner,
    onClickSearch,
    handleDecreaseStock,
    handleIncreaseStock,
    handleChangeStock,
    changeHandler,
    setErrors,
    setCheck,
    handleRegister,
    resetProductForm,
    hydrateProductForm,
    setActive,
    STEPS,
    handleRegisterTags,
    setShowMore,
    handleCheckStock,
    onTargetClick,
    handleAddTag,
    handleClearSelectedTag,
    handleAddDraftTag,
    handleRemoveDraftTag,
    handleRegisterDraftTags,
    loadingRegisterTags,
    handleRemoveTag,
    handleCheck,
    handleCheckFreeShipping,
    check
  }
}
