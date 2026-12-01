import { getListSetupError, resolveSelectionRule } from '../../utils/optionalSelection'
import {
  useState,
  useEffect
} from 'react'


import { MockData } from '../../mock'
import { RandomCode, updateCacheMod } from '../../utils'
import { useUpdateExtProductFoodsOptional } from '../updateExtProductFoodsOptional'
import { useDeleteSubProductOptional } from '../useDeleteSubProductOptional'
import { useEditSubProductOptional } from '../useEditSubProductOptional'
import { useRemoveExtraProductFoodsOptional } from '../useRemoveExtraProductFoodsOptional'
import { GET_EXTRAS_PRODUCT_FOOD_OPTIONAL } from '../useRemoveExtraProductFoodsOptional/queries'
import { useUpdateExtProductFoodsSubOptional } from '../useUpdateExtProductFoodsSubOptional'

import { transformDataToDessert } from './helpers'

import type { SendNotificationFn } from 'typesdefs'

interface UseDessertProps {
  pId?: string | null
  initialData?: any
  sendNotification?: SendNotificationFn
}
export const useDessert = ({
  pId = null,
  initialData = null,
  sendNotification = (args) => { return args }
}: UseDessertProps) => {
  const [selectedExtra, setSelectedExtra] = useState({})
  const [openModalEditExtra, setOpenModalEditExtra] = useState(false)
  const [selectedItem, setSelectedItem] = useState({})

  // Initialize state variables using the useState hook
  const [setCheck, setChecker] = useState<{ exState: boolean }>({
    exState: false
  }) // State for checkboxes
  // eslint-disable-next-line
  const [check, setCheckState] = useState<{ exState: boolean }>({ exState: false }) // Correct destructuring
  const [valueItems, setValueItems] = useState('') // State for input values
  const [title, setTitle] = useState('') // State for title input value
  // Define a type for the lists object with an index signature
  type ListType = {
    id: string
    title: string
    numberLimit: number
    /** Mínimo de opciones que el cliente debe elegir (0 = opcional). */
    minLimit?: number
    required: number
    value: string
    cards: any[]
  }
  type DataType = {
    listIds: string[]
    lists: { [key: string]: ListType }
  }

  // Initialize the data state with the transformedData or MockData
  const [data, setData] = useState<DataType>(MockData)
  const handleCleanData = () => {
    setData(MockData)
  }
  const dataListIds = data?.listIds?.filter(x => {return x !== '01list'})

  /**
   * Primer problema de configuración de las listas: cada lista necesita al
   * menos `max(1, mínimo)` opciones creadas para que el cliente pueda cumplir
   * su regla. El máximo NO limita cuántas opciones se crean.
   */
  const listSetupError = (dataListIds ?? []).reduce<string | null>((error, listID) => {
    if (error) return error
    const list = data?.lists?.[listID]
    if (!list) return null
    const rule = resolveSelectionRule({ min: list.minLimit, max: list.numberLimit, required: list.required })
    return getListSetupError(list.title || 'la lista', list.cards?.length ?? 0, rule)
  }, null)

  const isCompleteRequired = listSetupError === null

  // Use useEffect to update the data state when the initialData prop changes
  useEffect(() => {
    if (initialData) {
      // Only update the data state if it's different from initialData
      if (JSON.stringify(data) !== JSON.stringify(transformDataToDessert(initialData))) {
        const transformedInitialData = transformDataToDessert(initialData)
        // Ensure 'required' is a number, not boolean
        const fixedLists = Object.fromEntries(
          Object.entries(transformedInitialData.lists).map(([key, list]) => [
            key,
            {
              ...list,
              required: typeof list.required === 'boolean' ? (list.required ? 1 : 0) : list.required
            }
          ])
        )
        setData({
          ...transformedInitialData,
          lists: fixedLists
        })
      }
    }
  }, [initialData]) // Include data as a dependency

  // Filter the 'listIds' from 'data' and store the filtered result in 'dataListIds'
  // Here, it seems to exclude a specific list ID ('01list') from the listIds.

  //  HOOKS
  const { handleMutateExtProductFoodsSubOptional } = useUpdateExtProductFoodsSubOptional({
    sendNotification
  })
  const { handleUpdateExtProduct } = useUpdateExtProductFoodsOptional({
    sendNotification
  })
  const { DeleteExtProductFoodsOptional } = useRemoveExtraProductFoodsOptional({
    sendNotification
  })
  const [DeleteExtFoodSubsOptional] = useDeleteSubProductOptional()
  const [editExtFoodSubsOptional, { loading: loadingEditSubOptional }] = useEditSubProductOptional()


  // HANDLESS
  /**
   * Handles checkbox changes and updates the setCheck state accordingly.
   * @param {Event} e - The checkbox change event object.
   */
  const handleCheck = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Extract the 'name' and 'checked' properties from the event target (checkbox)
    const { name, checked } = e.target

    // Update the setCheck state with the new value for the checkbox identified by the 'name' property
    setChecker({ ...setCheck, [name]: checked })
  }

  /**
   * Handles the removal of a list from the data state and performs additional operations if needed.
   * @param {number} i - The index of the list to be removed.
   * @param {string} listID - The ID of the list to be removed (optional).
   * @throws {Error} Will throw an error if the provided index (i) is not a non-negative number.
   * @throws {Error} Will throw an error if the provided index (i) is out of range.
   * @throws {Error} Will throw an error if the provided listID is invalid (optional validation).
   */
  const handleRemoveList = (i: number, listID?: string) => {
    // Validate that the provided index (i) is a non-negative number
    if (typeof i !== 'number' || i < 0) {
      throw new Error('Invalid index provided. The index must be a non-negative number.')
    }

    // Make a copy of the listIds array from the data state
    const listIdsCopy = [...data.listIds]

    // Validate that the provided index (i) is within the range of the listIds array
    if (i >= listIdsCopy.length) {
      throw new Error('Invalid index provided. The index is out of range.')
    }

    // Remove the list with the specified index from the listIdsCopy array
    const Lines = data?.listIds.filter((_, index) => {return index !== i})?.filter(x => {return x !== '01list'})
    // Update the data state with the modified listIdsCopy array
    setData({
      listIds: listID ? Lines.filter((subItem) => { return subItem !== listID }) : Lines,
      lists: {
        ...data.lists
      }
    })

    // Perform additional operations if a valid listID is provided
    if (listID) {
      try {
        // Assuming DeleteExtProductFoodsOptional is a function that deletes an external product
        // Call the function to delete the external product using the provided listID
        DeleteExtProductFoodsOptional({
          variables: {
            state: 1,
            opExPid: listID,
            isCustomOpExPid: true
          },
          update: (cache, { data: { ExtProductFoodsOptionalAll } }) => {
            updateCacheMod({
              cache,
              query: GET_EXTRAS_PRODUCT_FOOD_OPTIONAL,
              nameFun: 'ExtProductFoodsOptionalAll',
              dataNew: ExtProductFoodsOptionalAll,
              type: 2 
            })
          }
        })
      } catch (error) {
        // Handle any errors that may occur during the deletion process
        throw new Error('An error occurred while deleting the external product.')
      }
    }
  }

  /**
   * Removes a specific item from a list within the data state.
   * @param {Object} params - The parameters for removing the item.
   * @param {string} params.listID - The ID of the list from which the item will be removed.
   * @param {string} params.id - The ID of the item to be removed.
   * @param params.isCustomSubOpExPid
   * @throws {Error} Will throw an error if the provided listID does not exist in the data state.
   * @throws {Error} Will throw an error if the provided listID exists but the corresponding list does not have a cards array.
   */
  const removeOneItem = ({
    listID = '',
    id = '',
    isCustomSubOpExPid = false
  }) => {
    try {
      const forRemove = Boolean(listID && id)
      if (forRemove) {
        if (typeof DeleteExtFoodSubsOptional === 'function') {
          DeleteExtFoodSubsOptional({
            variables: {
              isCustomSubOpExPid: isCustomSubOpExPid ?? false,
              opSubExPid: id,
              state: 1
            }
          }).then((response: any) => {
            const { DeleteExtFoodSubsOptional: result } = response?.data || {}
            const { success, message } = result || { success: false, message: '' }
            sendNotification({
              title: success ? 'Opción eliminada' : 'No se pudo eliminar',
              description: message || (success ? 'La opción se eliminó.' : 'Intenta de nuevo.'),
              backgroundColor: success ? 'success' : 'error'
            })
          }).catch((error: any) => {
            console.error(error)
            sendNotification({
              title: 'No se pudo eliminar',
              description: error?.message || 'Error de conexión. Intenta de nuevo.',
              backgroundColor: 'error'
            })
          })
        }
      }
      // Ensure the provided listID exists in the data state
      if (!data.lists[listID]) {
        throw new Error(`List with ID "${listID}" does not exist.`)
      }

      // Ensure the list has a cards array
      if (!Array.isArray(data.lists[listID].cards)) {
        throw new TypeError(`List with ID "${listID}" does not have a valid cards array.`)
      }

      // Get the current list from the data state using the provided listID
      const currentList = data.lists[listID]

      // Filter out the item with the specified ID from the current list's cards array
      const filteredCart = currentList?.cards?.filter((cart) => {return cart.id !== id})

      // Update the current list's cards with the filtered array to remove the specified item
      setData({
        listIds: [...data.listIds],
        lists: {
          ...data.lists,
          [listID]: {
            ...currentList,
            cards: filteredCart
          }
        }
      })
    } catch (error) {
      console.error(error)
    }
  }

  /**
   * Edits a single item within a list.
   *
   * The `editOneItem` function is responsible for editing the title of a specific item in a list.
   * It first updates the state of the selected item, then searches for the item in the current list
   * using its ID, and compares the existing title with the new title provided. If the title is
   * different and not null, it makes an API call (`editExtFoodSubsOptional`) to update the
   * title in the database. If the update is successful, a success notification is sent, and
   * the local state is updated to reflect the changes in the item. The function handles errors
   * internally and logs them to the console.
   *
   * @param {Object} params - Parameters for editing an item.
   * @param {string} params.listID - The ID of the list containing the item to be edited.
   * @param {string} params.id - The ID of the specific item to be edited.
   * @param {string|null} [params.title=null] - The new title for the item. If null, no
   *                                            update is performed.
   */
  const editOneItem = ({
    listID = '',
    id = '',
    title = null,
    isCustomSubOpExPid = false
  }) => {
    try {
      setSelectedItem(() => {
        return { listID, id }
      })
      const currentList = data.lists[listID]
      const findItem = currentList?.cards?.find(item => { return item.id === id })
      const checkDifferentText = findItem?.title !== title
      if (title && checkDifferentText) {
        if (typeof editExtFoodSubsOptional === 'function') {
          editExtFoodSubsOptional({
            variables: {
              isCustomSubOpExPid: isCustomSubOpExPid ?? false,
              opSubExPid: id,
              OptionalSubProName: title
            }
          }).then((response: any) => {
            const { editExtFoodSubsOptional } = response?.data || {}
            const { success, message } = editExtFoodSubsOptional || { success: false, message: '' }
            sendNotification({
              title: success ? 'Opción actualizada' : 'No se pudo actualizar',
              description: message || (success ? 'La opción se actualizó.' : 'Intenta de nuevo.'),
              backgroundColor: success ? 'success' : 'error'
            })
            if (success) {
              const currentList = data.lists[listID]
              const updatedCards = currentList?.cards?.map((card) => {
                if (card.id === id) {
                  return {
                    ...card,
                    title
                  }
                }
                return card
              })
              setData({
                listIds: [...data.listIds],
                lists: {
                  ...data.lists,
                  [listID]: {
                    ...currentList,
                    cards: updatedCards
                  }
                }
              })
            }
          }).catch((error: any) => {
            console.error(error)
            sendNotification({
              title: 'No se pudo actualizar',
              description: error?.message || 'Error de conexión. Intenta de nuevo.',
              backgroundColor: 'error'
            })
          })
        }
      }
    } catch (error) {
      console.error(error)
    }
  }

  const updateListById = (listId: string, updatedFields: Partial<ListType>) => {
    setData((prevData) => {
      const updatedLists = {
        ...prevData.lists,
        [listId]: {
          ...prevData.lists[listId],
          ...updatedFields
        }
      }

      return {
        ...prevData,
        lists: updatedLists
      }
    })
  }
  /**
   * Edit a extra.
   * @async
   * @param {Object} options - Opciones para la edición del extra.
   * @param {string} options.id - ID del extra.
   * @param {number|null} options.numberLimit - Límite de número para el extra.
   * @param {string} options.title - Título del extra.
   * @param {boolean|number} options.required - Indica si el extra es requerido.
   * @throws {Error} Se lanza un error si no se proporciona un ID válido.
   * @returns {Promise<void>}
   */
  const editOneExtra = async ({
    id = '',
    numberLimit = null,
    minLimit,
    title,
    required = false
  }: {
    id?: string
    numberLimit?: number | null
    minLimit?: number | null
    title: string
    required?: boolean | number
  }) => {
    try {
      if (id) {
        const rule = resolveSelectionRule({ min: minLimit, max: numberLimit, required })
        const response = await handleUpdateExtProduct({
          pId: pId ?? '', // Ensure pId is provided as required by the mutation
          opExPid: id,
          code: id,
          OptionalProName: title,
          required: rule.required ? 1 : 0,
          numbersOptionalOnly: rule.max,
          numbersOptionalMin: rule.min
        })
        // El hook ya notificó el error con el mensaje del servidor.
        if (!response?.updateExtProductOptional?.success) return
        const { success } = response?.updateExtProductOptional || {}
        if (success) {
          setSelectedExtra({})
          setOpenModalEditExtra(false)
          return updateListById(id, {
            title,
            numberLimit: rule.max,
            minLimit: rule.min,
            required: rule.required ? 1 : 0
          })
        }
      }

      if (!id) {
        return sendNotification({
          description: 'Ocurrió un error, intenta de nuevo',
          title: 'Error',
          backgroundColor: 'warning'
        })
      }
    } catch (error: any) {
      if (error instanceof Error) {
        return sendNotification({
          description: error.message,
          title: 'Error',
          backgroundColor: 'warning'
        })
      }
      setSelectedExtra({})
      setOpenModalEditExtra(false)
      sendNotification({
        description: 'Ocurrió un error, intenta de nuevo',
        title: 'Error',
        backgroundColor: 'warning'
      })
    }
  }

  const addCard = async (title: string, listId: string) => {
    const id = RandomCode(9)
    const newCard = {
      id,
      title,
      value: '',
      required: 0
    }
    const list = data.lists[listId]
    list.cards = [...list.cards, newCard]
    setData({
      ...data,
      lists: {
        ...data.lists,
        [listId]: list
      }
    })
    setTitle('')
    // Si el servidor la rechaza (p. ej. repetida desde otro dispositivo), se quita.
    const saved = await handleMutateExtProductFoodsSubOptional({
      pId: String(pId),
      title,
      listId,
      id,
      state: 1
    })
    if (!saved) {
      setData(prev => {
        const current = prev.lists[listId]
        if (!current) return prev
        return {
          ...prev,
          lists: { ...prev.lists, [listId]: { ...current, cards: current.cards.filter(card => card.id !== id) } }
        }
      })
    }
  }
  const handleAdd = ({ listId }: { listId: string }) => {
    if (valueItems.length < 2) return sendNotification({
        description: 'El nombre del item debe tener al menos 2 caracteres',
        title: 'Error',
        backgroundColor: 'warning'
      })
       if (valueItems.length >= 255) return sendNotification({
        description: 'El nombre del item debe tener como máximo 255 caracteres',
        title: 'Error',
        backgroundColor: 'warning'
      })
    // Evita opciones repetidas en la misma lista (sin distinguir mayúsculas ni espacios).
    const normalized = valueItems.trim().toLowerCase()
    const isDuplicate = (data.lists[listId]?.cards ?? [])
      .some(card => String(card?.title ?? '').trim().toLowerCase() === normalized)
    if (isDuplicate) {
      return sendNotification({
        description: `«${valueItems.trim()}» ya está en esta lista.`,
        title: 'Opción repetida',
        backgroundColor: 'warning'
      })
    }
    if (valueItems !== '' && valueItems.trim() !== '') {
      addCard(valueItems.trim(), listId)
    }
    setValueItems('')
    // Reset the value of all lists in dataListIds to 0 in a single setData call
    setData(prevData => {
      const updatedLists = Object.fromEntries(
        Object.entries(prevData.lists).map(([listId, list]) => {
          if (dataListIds.includes(listId)) {
            return [listId, { ...list, value: '' }]
          }
          return [listId, list]
        })
      )
      return {
        ...prevData,
        lists: updatedLists
      }
    })
  }

  /**
   * Handles the addition of a new list with the given title and number limit.
   * @param {Object} params - The parameters for adding the new list.
   * @param {string} params.title - The title of the new list.
   * @param {number} params.numberLimit - The number limit for the new list.
   */
  const handleAddList = async ({ title, numberLimit, minLimit }: { title: string; numberLimit: number; minLimit?: number }) => {
    // Check if the title is not empty
    if (title.trim() === '') {
      sendNotification({
        description: 'El titulo no debe estar vacío',
        title: 'Error',
        backgroundColor: 'warning'
      })
      return // Termina la función si el título está vacío
    }

    // Generate a new list ID using the RandomCode function (must be implemented elsewhere)
    const newListId = RandomCode(9)

    // Obligatoria = mínimo >= 1. Sin mínimo explícito se usa el check heredado.
    const rule = resolveSelectionRule({ min: minLimit, max: numberLimit, required: setCheck.exState })
    const required = rule.required ? 1 : 0

    // Add the new list to the beginning of the data state
    setData(prevData => {return {
      listIds: [newListId, ...prevData.listIds], // Agrega el nuevo ID al principio del array
      lists: {
        ...prevData.lists,
        [newListId]: {
          id: newListId,
          title,
          required,
          numberLimit: rule.max,
          minLimit: rule.min,
          value: '',
          cards: []
        }
      }
    }})

    // Update the external product with the information of the new list
    if (pId === null) return
    // Se limpia de inmediato (respuesta optimista); si falla se restaura para reintentar.
    setTitle('')
    let saved = false
    try {
      const result = await handleUpdateExtProduct({
        opExPid: newListId,
        pId,
        code: newListId,
        OptionalProName: title,
        required,
        numbersOptionalOnly: rule.max,
        numbersOptionalMin: rule.min
      })
      saved = Boolean(result?.updateExtProductOptional?.success)
    } catch {
      // El hook ya notificó el error.
    }
    if (saved) return

    // El backend no la guardó: se quita la lista optimista para no dejar una tarjeta huérfana.
    setData(prevData => {
      const { [newListId]: _removed, ...lists } = prevData.lists
      return {
        listIds: prevData.listIds.filter(id => id !== newListId),
        lists
      }
    })
    setTitle(title)
  }

  /**
   * Handles the change of items in a specific list.
   * @param {Object} params - The parameters for handling the change.
   * @param {string} params.listID - The ID of the list where the change is happening.
   * @param {Object} params.value - The event object containing the new value for the list items.
   */
  const handleChangeItems = ({ listID, value: e }: { listID: string; value: React.ChangeEvent<HTMLInputElement> }) => {
    const value = e.target.value
    setValueItems(value)

    // Get the current list from the data state using the provided listID
    const currentList = data.lists[listID]

    // Update the value of the current list with the new value
    setData({
      listIds: [...data.listIds],
      lists: {
        ...data.lists,
        [listID]: {
          ...currentList,
          value
        }
      }
    })

    // Note: The return statement seems to be unnecessary, and the map function doesn't serve a purpose here.
    // If you want to map through dataListIds for some other reason, you should use it separately from this function.
  }

  return {
    addCard,
    data,
    dataListIds,
    loadingEditSubOptional,
    isCompleteRequired,
    listSetupError,
    handleAdd,
    handleAddList,
    handleChangeItems,
    handleCheck,
    handleRemoveList,
    removeOneItem,
    editOneExtra,
    editOneItem,
    setCheck,
    selectedItem,
    setData,
    handleCleanData,
    setTitle,
    title,
    selectedExtra,
    openModalEditExtra,
    setSelectedExtra,
    setOpenModalEditExtra
  }
}
