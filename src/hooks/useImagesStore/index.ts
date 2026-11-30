import { type ApolloCache, type Reference, useMutation } from '@apollo/client'
import {
  useEffect,
  useRef,
  useState
} from 'react'

import {
  CREATE_BANNER_STORE,
  CREATE_LOGO,
  DELETE_ONE_BANNER_STORE,
  DELETE_ONE_LOGO_STORE
} from '../useProductsFood/queriesStore'

import { color } from './utils'

import type { SendNotificationFn } from 'typesdefs'
export * from './queries'

type UseImageStoreProps = {
  idStore?: string
  sendNotification?: SendNotificationFn
}

const MAX_BANNER_BYTES = 5 * 1024 * 1024

/**
 * Writes a field of the store (e.g. `Image` = logo, `banner`) into every cached
 * `getStore` result, so every view that reads it updates at once without refetch.
 * @param cache - Apollo cache.
 * @param field - Store field to overwrite.
 * @param value - New file name, or '' when the image was removed.
 */
const writeStoreField = (cache: ApolloCache<unknown>, field: 'Image' | 'banner', value: string): void => {
  const refs: Reference[] = []
  cache.modify({
    fields: {
      getStore (existing: unknown, { isReference }) {
        if (isReference(existing)) {
          refs.push(existing)
          return existing
        }
        return existing != null && typeof existing === 'object' ? { ...(existing as Record<string, unknown>), [field]: value } : existing
      }
    }
  })
  for (const ref of refs) {
    cache.modify({ id: cache.identify(ref), fields: { [field]: () => value } })
  }
}

const writeStoreImage = (cache: ApolloCache<unknown>, image: string): void => writeStoreField(cache, 'Image', image)

export const useImageStore = ({
  idStore,
  sendNotification = () => {}
}: UseImageStoreProps = {}) => {
  // STATES
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const initialState = { alt: '/images/DEFAULTBANNER.png', src: '/images/DEFAULTBANNER.png' }
  const initialStateLogo = { altLogo: '/images/DEFAULTLOGO.png', srcLogo: '/images/DEFAULTLOGO.png' }
  const [{ altLogo, srcLogo }, setPreviewImgLogo] = useState(initialStateLogo)
  const [{ alt, src }, setPreviewImg] = useState(initialState)
  const fileInputRefLogo = useRef<HTMLInputElement | null>(null)
  /** Local preview (blob:) of the banner being uploaded; revoked when replaced. */
  const bannerBlobRef = useRef<string | null>(null)
  const [isUpdatingBanner, setIsUpdatingBanner] = useState(false)

  const releaseBannerBlob = () => {
    if (bannerBlobRef.current) URL.revokeObjectURL(bannerBlobRef.current)
    bannerBlobRef.current = null
  }
  useEffect(() => releaseBannerBlob, [])

  // HOOKS
  const [registerBanner] = useMutation(CREATE_BANNER_STORE, {
    // The response has no file name: refresh getStore so `store.banner` (and every
    // view using it) points to the new file; awaited so the spinner covers it.
    refetchQueries: ['getStore'],
    awaitRefetchQueries: true
  })
  const [registerLogo] = useMutation(CREATE_LOGO, {
    onCompleted: (data) => {
      const { registerLogo } = data || {}
      const { message = '', success = false } = registerLogo ?? {
        message: 'Error al subir logo',
        success: false,
        data: null
      }
      if (!success) {
        setPreviewImgLogo(initialStateLogo)
        return
      }

      sendNotification({
        title: success ? 'Logo creado con éxito' : color.error,
        description: message,
        backgroundColor: success ? color.success : color.error
      })
    }
  })
  const [deleteOneBanner] = useMutation(DELETE_ONE_BANNER_STORE, {
    update (cache, { data }) {
      if (data?.deleteOneBanner?.success === true) writeStoreField(cache, 'banner', '')
    }
  })
  const [deleteALogoStore] = useMutation(DELETE_ONE_LOGO_STORE, {
    onCompleted: (data) => {
      const { deleteALogoStore } = data || {}
      const { message = '', success = false } = deleteALogoStore || {}
      sendNotification({
        title: success ? 'Logo Eliminado' : 'Error al eliminar el logo',
        description: message,
        backgroundColor: success ? color.success : color.error
      })
      setPreviewImgLogo(initialStateLogo)
    },
    update (cache, { data }) {
      if (data?.deleteALogoStore?.success === true) writeStoreImage(cache, '')
    }
  })
  //   HANDLESS
  const handleDeleteLogo = () => {
    return deleteALogoStore({
      variables: {
        Image: ''
      }
    })
  }

  /**
   * Uploads a new banner. Shows the local preview at once (optimistic), keeps a
   * busy state until the server and the cache are in sync, and restores the
   * previous banner if anything fails.
   * @param event - Change event of the banner file input.
   */
  const handleUpdateBanner = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    // Allow picking the same file again later.
    input.value = ''
    if (!file || isUpdatingBanner) return

    if (!file.type.startsWith('image/')) {
      sendNotification({ title: 'Archivo no válido', description: 'Selecciona una imagen (JPG, PNG o WebP).', backgroundColor: color.error })
      return
    }
    if (file.size > MAX_BANNER_BYTES) {
      sendNotification({ title: 'Imagen muy pesada', description: 'El banner debe pesar máximo 5 MB.', backgroundColor: color.error })
      return
    }

    const previous = { alt, src }
    releaseBannerBlob()
    const blobUrl = URL.createObjectURL(file)
    bannerBlobRef.current = blobUrl
    setPreviewImg({ src: blobUrl, alt: file.name })
    setIsUpdatingBanner(true)

    try {
      const { data } = await registerBanner({ variables: { input: { bnImage: file, idStore } } })
      const { success = false, message = '' } = data?.registerBanner ?? {}
      if (!success) throw new Error(message || 'No se pudo subir el banner')
      sendNotification({ title: 'Banner actualizado', description: message, backgroundColor: color.success })
    } catch (error) {
      releaseBannerBlob()
      setPreviewImg(previous)
      sendNotification({
        title: 'Error al subir banner',
        description: error instanceof Error ? error.message : 'Intenta de nuevo',
        backgroundColor: color.error
      })
    } finally {
      setIsUpdatingBanner(false)
    }
  }
  /**
   * Handle store logo upload and update cache Image field
   * @param event
   */
  const handleInputChangeLogo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const { files } = event.target

    if (!files || files.length === 0) {
      sendNotification({
        title: 'Debes seleccionar un archivo',
        description: color.error,
        backgroundColor: color.error
      })
      return
    }

    const file = files[0]

    const result = await registerLogo({
      variables: { logo: file, idStore },
      // The side menu and every other view read Store.Image from the cache: update it now.
      update (cache, { data }) {
        const uploaded = data?.registerLogo
        if (uploaded?.success === true && typeof uploaded.data === 'string' && uploaded.data !== '') writeStoreImage(cache, uploaded.data)
      }
    })
    const {
      data: {
        registerLogo: {
          success = false,
          data: url = ''
        } = {}
      } = {}
    } = result ?? {
      data: '',
      success: false,
      message: ''
    }
    if (!success) {
      setPreviewImgLogo(initialStateLogo)
      return
    }
    setPreviewImgLogo({
      srcLogo: URL.createObjectURL(file),
      altLogo: url
    })
  }

  /** Removes the banner optimistically; restores it if the server rejects it. */
  const HandleDeleteBanner = async () => {
    if (isUpdatingBanner) return
    const previous = { alt, src }
    setPreviewImg(initialState)
    setIsUpdatingBanner(true)
    try {
      const { data } = await deleteOneBanner({ variables: { idStore } })
      const { success = false, message = '' } = data?.deleteOneBanner ?? {}
      if (!success) throw new Error(message || 'No se pudo eliminar el banner')
      releaseBannerBlob()
      sendNotification({ title: 'Banner eliminado', description: message, backgroundColor: color.success })
    } catch (error) {
      setPreviewImg(previous)
      sendNotification({
        title: 'Error al eliminar banner',
        description: error instanceof Error ? error.message : 'Intenta de nuevo',
        backgroundColor: color.error
      })
    } finally {
      setIsUpdatingBanner(false)
    }
  }
  const onTargetClickLogo = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (fileInputRefLogo.current) {
      fileInputRefLogo.current.click()
    }
  }
  const onTargetClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (fileInputRef.current) {
      fileInputRef.current.click()
    }
  }

  return {
    /** A real logo is set (not the default placeholder): only then offer "Eliminar logo". */
    hasLogo: srcLogo !== initialStateLogo.srcLogo && srcLogo !== '',
    /** Uploading or deleting the banner: show a busy overlay and block actions. */
    isUpdatingBanner,
    fileInputRefLogo,
    src,
    alt,
    initialState,
    srcLogo,
    altLogo,
    fileInputRef,
    handleDeleteLogo,
    setPreviewImgLogo,
    setPreviewImg,
    onTargetClick,
    onTargetClickLogo,
    HandleDeleteBanner,
    handleInputChangeLogo,
    handleUpdateBanner
  }
}
