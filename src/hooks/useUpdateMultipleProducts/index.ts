import { useMutation } from '@apollo/client'

import { CATEGORY_EMPTY } from '../../utils/index'
import { useCategoriesProduct } from '../useCategoriesProduct'
import { readExcelTaxCode, readExcelVat } from '../useTaxes/helpers'

import { UPDATE_MULTIPLE_PRODUCTS } from './queries'

interface UpdateMultipleProductResult {
  errors?: { message: string }[];
  // Add other fields as needed
}

interface UpdateMultipleProductsResponse {
  updateMultipleProducts: UpdateMultipleProductResult[];
}

interface UpdateMultipleProductsProps {
  sendNotification?: (notification: Notification) => void;
  /**
   * R2.08: el usuario puede fijar la fiscalidad (propietario + settings:update, como el back).
   * Sin permiso se omite `taxCode` para que el back no rechace todo el lote con FORBIDDEN.
   */
  canManageTax?: boolean;
}

export const TAX_CODE_IGNORED_MESSAGE = 'La categoría de impuesto se ignoró: solo el propietario puede cambiarla'

interface Product {
  PRECIO_AL_PUBLICO: number;
  DESCRIPTION: string;
  NAME: string;
  pCode: string;
  QUANTITY?: number;
  /** vat legacy: se acepta 'TAX (%)' o 'IMPUESTO (%)'. */
  'TAX (%)'?: number;
  'IMPUESTO (%)'?: number;
  /** Código del catálogo fiscal (opcional). */
  'CATEGORÍA IMPUESTO'?: string;
  BARCODE: string | null;
}

interface Notification {
  backgroundColor: string;
  description: string;
  title: string;
}

export const useUpdateMultipleProducts = ({
  sendNotification = () => {},
  canManageTax = true
}: UpdateMultipleProductsProps): {
    updateProducts: (products: Product[]) => Promise<UpdateMultipleProductResult[]>;
    data: UpdateMultipleProductsResponse | undefined; 
    loading: boolean; 
    error: Error | undefined; 
} => {
  
  const [updateMultipleProducts, {
    data,
    loading,
    error
  }] = useMutation(UPDATE_MULTIPLE_PRODUCTS)

  const [dataCategoriesProducts] = useCategoriesProduct()
  
  const findEmptyCategory = dataCategoriesProducts?.find(({ pName }: { pName: string }) => {return pName === CATEGORY_EMPTY})
  
  const updateProducts = async (products: Product[]): Promise<UpdateMultipleProductResult[]> => {
    
    let ignoredTaxCodes = 0
    const newProducts = products.map(product => {
      const {
        PRECIO_AL_PUBLICO: ProPrice,
        DESCRIPTION: ProDescription,
        NAME: pName,
        QUANTITY: stock = 0,
        BARCODE: ProBarCode
      } = product
      // `pCode` local solo sirve para identificar la fila en el cliente: el SKU lo
      // genera el backend ({CAT}-{NNNNNN}) salvo que el Excel traiga columna SKU.
      const vat = readExcelVat(product as unknown as Record<string, unknown>)
      // Solo se envía si la fila trae categoría: omitirla no pisa la del producto.
      const excelTaxCode = readExcelTaxCode(product as unknown as Record<string, unknown>)
      if (excelTaxCode && !canManageTax) ignoredTaxCodes++
      const taxCode = canManageTax ? excelTaxCode : null
      const excelSku = `${(product as { SKU?: unknown }).SKU ?? ''}`.trim()

      return {
        idStore: '',
        ProPrice,
        ProDescuento: 0,
        ValueDelivery: 0,
        ProDescription,
        pName,
        ...(excelSku ? { pCode: excelSku } : {}),
        carProId: findEmptyCategory?.carProId ?? null,
        pState: 1,
        sTateLogistic: 1,
        ProStar: 0,
        stock,
        ProImage: '/images/placeholder-image.webp',
        vat,
        ...(taxCode ? { taxCode } : {}),
        ProBarCode: String(ProBarCode) || '',
        ProHeight: null,
        ProWeight: '',
        ProOutstanding: 0,
        ProDelivery: 0
      }
    })

    if (ignoredTaxCodes > 0) {
      sendNotification({ backgroundColor: 'warning', description: TAX_CODE_IGNORED_MESSAGE, title: 'Categoría de impuesto' })
    }
    try {
      const response = await updateMultipleProducts({ variables: { input: newProducts } })
      
      for (const { errors } of response.data.updateMultipleProducts) {
        
        if (errors) {
          sendNotification({
            backgroundColor:'error',
            description : errors[0].message ,
            title : 'Error'
          })
        }
      }
      
      return response.data.updateMultipleProducts

    } catch {
      sendNotification({
        backgroundColor:'error',
        description :'An error occurred while updating the products',
        title :'Error'
      })
      
      return []
    }
    
  }

  return {
    updateProducts, 
    data, 
    loading, 
    error
  }
}