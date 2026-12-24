import { Cookies } from '../../cookies'
import { getCurrentDomain } from '../../utils'
import { cookieSecure } from '../../utils/posRuntime'

export const useSetSession = () => {
  const handleSession = async (props:{ cookies: { name: string; value: string; domain?: string }[] }) => {
    try {
      const { cookies } = props
      let domain = getCurrentDomain() as string | undefined

      // Si estás en entorno local, usa 'localhost' como dominio
      if (domain === 'localhost') {
        domain = undefined // Esto permitirá la cookie en 'localhost'
      }

      if (!Array.isArray(cookies)) {
        throw new TypeError('Las cookies deben ser un array.')
      }

      for (const { name, value, domain: incomingDomain } of cookies) {
        if (value) {
          const expirationTime = new Date()
          expirationTime.setTime(expirationTime.getTime() + 8 * 60 * 60 * 1000)

          const formattedDomain = incomingDomain || domain

          // HTTPS-only only when the app is served over https: browsers drop
          // `secure` cookies on http:// (closed POS deployments on the LAN).
          // Never on a host that is also served over http (see cookieSecure).
          const secure = cookieSecure()
          await Cookies.set(name, value, {
            domain: formattedDomain,
            path: '/',
            secure,
            sameSite: secure ? 'none' : 'lax',
            expires: expirationTime
          })
        }
      }

    } catch (error) {
      console.error('Error al guardar las cookies:', error)
      throw new Error('Error al guardar las cookies.')
    }
  }

  return [handleSession]
}
