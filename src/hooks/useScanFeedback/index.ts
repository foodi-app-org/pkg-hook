import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Clave de preferencia para activar/desactivar el sonido de escaneo.
 * Se persiste en localStorage y se lee tras el montaje para evitar mismatches
 * de hidratación en SSR (no se accede a window/localStorage durante el render
 * inicial del servidor).
 */
const SCAN_SOUND_PREF_KEY = 'pos:scan-sound-enabled'

/** Frecuencia del pitido de lectura (Hz): la zona donde el oído y los altavoces pequeños rinden más. */
export const SCANNER_BEEP_HZ = 2800

export interface ScanTone { freq: number; start: number; duration: number; gain?: number; type?: OscillatorType }

/** Lectura correcta: una nota aguda de onda cuadrada (timbre de zumbador), a ganancia máxima. */
export const SCANNER_BEEP: ScanTone[] = [{ freq: SCANNER_BEEP_HZ, start: 0, duration: 0.16, gain: 1, type: 'square' }]

/** Lectura fallida: dos zumbidos graves, inconfundibles con el pitido de acierto. */
export const SCAN_ERROR_BUZZ: ScanTone[] = [
  { freq: 220, start: 0, duration: 0.14, gain: 0.7, type: 'square' },
  { freq: 220, start: 0.2, duration: 0.2, gain: 0.7, type: 'square' }
]

/**
 * Programa una secuencia de tonos en un AudioContext. Un limitador a la salida permite
 * ganancias altas sin recortar; el volumen final lo fija el dispositivo.
 *
 * @param ctx - Contexto de audio ya creado.
 * @param tones - Tonos a reproducir.
 * @returns Nada.
 */
export const scheduleTones = (ctx: AudioContext, tones: ScanTone[]): void => {
  let output: AudioNode = ctx.destination
  try {
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.setValueAtTime(-3, ctx.currentTime)
    limiter.knee.setValueAtTime(0, ctx.currentTime)
    limiter.ratio.setValueAtTime(20, ctx.currentTime)
    limiter.attack.setValueAtTime(0.001, ctx.currentTime)
    limiter.release.setValueAtTime(0.05, ctx.currentTime)
    limiter.connect(ctx.destination)
    output = limiter
  } catch {
    output = ctx.destination
  }

  const now = ctx.currentTime
  for (const tone of tones) {
    try {
      const oscillator = ctx.createOscillator()
      const gainNode = ctx.createGain()
      oscillator.type = tone.type ?? 'sine'
      oscillator.frequency.setValueAtTime(tone.freq, now + tone.start)

      const peak = tone.gain ?? 0.08
      gainNode.gain.setValueAtTime(0.0001, now + tone.start)
      gainNode.gain.exponentialRampToValueAtTime(peak, now + tone.start + 0.004)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.duration)

      oscillator.connect(gainNode)
      gainNode.connect(output)
      oscillator.start(now + tone.start)
      oscillator.stop(now + tone.start + tone.duration + 0.02)
    } catch {
      // ignore un tono que falle; no debe romper el flujo de venta
    }
  }
}

type AudioContextConstructor = typeof AudioContext

const getAudioContextCtor = (): AudioContextConstructor | null => {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    AudioContext?: AudioContextConstructor
    webkitAudioContext?: AudioContextConstructor
  }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

export interface UseScanFeedbackOptions {
  /** Estado inicial del sonido antes de leer la preferencia persistida. */
  defaultEnabled?: boolean
}

export interface UseScanFeedback {
  /** Si el sonido está activo (tras leer la preferencia persistida). */
  soundEnabled: boolean
  /** Activa/desactiva el sonido y persiste la preferencia. */
  setSoundEnabled: (enabled: boolean) => void
  /** Alterna el sonido. */
  toggleSound: () => void
  /** Pitido de lector de caja: agudo, seco y a volumen alto. */
  playSuccess: () => void
  /** Doble zumbido grave: lectura inválida o producto no encontrado. */
  playError: () => void
  /** Vibración opcional (si el dispositivo la soporta). No falla si no existe. */
  vibrate: (pattern?: number | number[]) => void
}

/**
 * Retroalimentación de escaneo mediante Web Audio API.
 *
 * - Genera los tonos con un oscilador (sin archivos de audio externos).
 * - Respeta el estado de activación (`soundEnabled`), persistido en localStorage.
 * - Reutiliza un único AudioContext y lo "resume" bajo demanda para cumplir con
 *   las políticas de autoplay de los navegadores (requieren interacción previa).
 * - No lanza errores si AudioContext o navigator.vibrate no están disponibles.
 *
 * @param options - Opciones del hook (p. ej. `defaultEnabled`).
 * @returns API de retroalimentación: soundEnabled, setSoundEnabled, toggleSound,
 *   playSuccess, playError y vibrate.
 */
export const useScanFeedback = (
  options: UseScanFeedbackOptions = {}
): UseScanFeedback => {
  const { defaultEnabled = true } = options
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(defaultEnabled)
  const audioCtxRef = useRef<AudioContext | null>(null)

  // Lee la preferencia persistida tras montar (evita mismatch de hidratación).
  useEffect(() => {
    try {
      const raw = globalThis.localStorage?.getItem(SCAN_SOUND_PREF_KEY)
      if (raw !== null && raw !== undefined) {
        setSoundEnabledState(raw === 'true')
      }
    } catch {
      // ignore: sin acceso a localStorage, se queda con el default
    }
  }, [])

  // Libera el AudioContext al desmontar para no dejar recursos de audio vivos.
  useEffect(() => {
    return () => {
      try {
        void audioCtxRef.current?.close()
      } catch {
        // ignore
      }
      audioCtxRef.current = null
    }
  }, [])

  const persistPref = useCallback((enabled: boolean) => {
    try {
      globalThis.localStorage?.setItem(SCAN_SOUND_PREF_KEY, String(enabled))
    } catch {
      // ignore
    }
  }, [])

  const setSoundEnabled = useCallback(
    (enabled: boolean) => {
      setSoundEnabledState(enabled)
      persistPref(enabled)
    },
    [persistPref]
  )

  const toggleSound = useCallback(() => {
    setSoundEnabledState((prev) => {
      const next = !prev
      persistPref(next)
      return next
    })
  }, [persistPref])

  /** Obtiene (o crea perezosamente) el AudioContext compartido. */
  const getContext = useCallback((): AudioContext | null => {
    if (audioCtxRef.current) return audioCtxRef.current
    const Ctor = getAudioContextCtor()
    if (!Ctor) return null
    try {
      audioCtxRef.current = new Ctor()
      return audioCtxRef.current
    } catch {
      return null
    }
  }, [])

  // Los navegadores móviles solo dejan sonar tras un gesto: el primer toque o tecla prepara el
  // audio, así el pitido suena aunque la lectura llegue después sin interacción.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const unlock = (): void => {
      const ctx = getContext()
      if (ctx?.state === 'suspended') {
        void ctx.resume().catch(() => { })
      }
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [getContext])

  /**
   * Reproduce una secuencia de tonos. Cada tono: { freq, start, duration }.
   * Encadena osciladores con una envolvente de ganancia corta para que el
   * sonido sea nítido y no "clipee".
   */
  const playTones = useCallback(
    (tones: ScanTone[]) => {
      if (!soundEnabled) return
      const ctx = getContext()
      if (!ctx) return

      // Autoplay policy: reanudar el contexto si quedó suspendido.
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => { })
      }

      scheduleTones(ctx, tones)
    },
    [soundEnabled, getContext]
  )

  const playSuccess = useCallback(() => {
    // Pitido de lector de tienda: una sola nota aguda de onda cuadrada (timbre de zumbador
    // piezoeléctrico), ataque inmediato y ganancia máxima. El volumen final lo fija el dispositivo.
    playTones(SCANNER_BEEP)
  }, [playTones])

  const playError = useCallback(() => {
    // Dos zumbidos graves: inconfundible con el pitido de lectura correcta.
    playTones(SCAN_ERROR_BUZZ)
  }, [playTones])

  const vibrate = useCallback((pattern: number | number[] = 40) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern)
      }
    } catch {
      // ignore: vibración no soportada
    }
  }, [])

  return {
    soundEnabled,
    setSoundEnabled,
    toggleSound,
    playSuccess,
    playError,
    vibrate
  }
}
