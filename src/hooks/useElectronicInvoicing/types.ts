export type FiscalEnvironment = 'TEST' | 'PRODUCTION'
export type FiscalDocumentType = 'INVOICE' | 'POS' | 'CREDIT_NOTE' | 'POS_ADJUSTMENT' | 'SUPPORT' | 'SUPPORT_ADJUSTMENT'
/** UNCERTAIN: se envió y no se conoce el resultado; se consulta a la DIAN. No es error ni éxito. */
export type FiscalDocumentStatus = 'READY' | 'SENDING' | 'UNCERTAIN' | 'ACCEPTED' | 'REJECTED'
export type FiscalIntentStatus = 'PENDING' | 'ISSUED' | 'SKIPPED' | 'BLOCKED'
export type FiscalSaleDocument = 'INVOICE' | 'POS'
export type FiscalPerson = 'NATURAL' | 'JURIDICA'
export type FiscalCourtesyPolicy = 'UNSET' | 'REFERENCE_PRICE_WITHOUT_TAX'
export type FiscalRangeAlert = 'EXHAUSTED' | 'LOW' | 'EXPIRED' | 'EXPIRING'

export interface FiscalAddress {
  municipalityCode: string
  municipality: string
  department: string
  postalCode?: string | null
  line: string
}

/** Identificación fiscal con códigos de la DIAN (tabla 13.2.1 para el documento), no las siglas de terceros. */
export interface FiscalParty {
  person: FiscalPerson
  documentCode: string
  documentNumber: string
  /** Lo calcula el servidor para el NIT. */
  verificationDigit?: string | null
  legalName: string
  tradeName?: string | null
  responsibilities: string[]
  taxScheme: string
  economicActivity?: string | null
  email?: string | null
  phone?: string | null
  address?: FiscalAddress | null
}

export interface FiscalSettings {
  enabled: boolean
  environment: FiscalEnvironment
  activatedAt: string | null
  defaultDocument: FiscalSaleDocument
  courtesyPolicy: FiscalCourtesyPolicy
  issuer: FiscalParty | null
  softwareId: string | null
  softwareName: string | null
  manufacturerId: string | null
  manufacturerName: string | null
  testSetId: string | null
  /** Enviar al cliente por correo cada factura validada en producción. */
  emailDelivery: boolean
}

export type FiscalSettingsInput = Partial<Omit<FiscalSettings, 'enabled' | 'activatedAt'>>

export interface FiscalReadinessCheck { code: string, label: string, done: boolean }

export interface FiscalReadiness {
  ready: boolean
  checks: FiscalReadinessCheck[]
  /** Titular y vencimiento del certificado; nunca su contenido. */
  certificate: string | null
  /** Solo en desarrollo: las respuestas son de un simulador local, no de la DIAN. */
  simulated: boolean
  /** El servidor tiene con qué enviar correos. */
  mailConfigured: boolean
}

export interface FiscalRangeInput {
  docType: FiscalDocumentType
  resolution: string
  prefix: string
  fromNumber: string
  toNumber: string
  validFrom: string
  validTo: string
}

export interface FiscalRange extends FiscalRangeInput {
  id: string
  environment: FiscalEnvironment
  nextNumber: string
  active: boolean
  alerts: FiscalRangeAlert[]
}

export interface FiscalReason { code: string, message: string, rule: string | null }

/** Obligación de una venta o devolución: existe antes que el documento y explica por qué aún no lo hay. */
export interface FiscalIntent {
  id: string
  sourceKind: 'SALE' | 'REFUND'
  /** Venta o devolución que origina la obligación. */
  sourceId: string
  environment: FiscalEnvironment
  /** Solo devoluciones: el sistema no va a expedir la nota y se puede registrar una emitida fuera. */
  manualNoteAllowed: boolean
  reference: string
  status: FiscalIntentStatus
  reasons: FiscalReason[]
  createdAt: string
  cursor: string
}

export interface FiscalTransmission {
  id: string
  operation: string
  outcome: string
  statusCode: string | null
  messages: string[]
  startedAt: string
  endedAt: string
}

/** Importes como texto decimal: no se convierten a número para calcular. */
export interface FiscalDocument {
  id: string
  docType: FiscalDocumentType
  environment: FiscalEnvironment
  number: string
  code: string
  status: FiscalDocumentStatus
  contingency: boolean
  saleId: string | null
  reference: string
  payable: string
  taxes: string
  messages: string[]
  statusCode: string | null
  attempts: number
  nextAttemptAt: string | null
  issuedAt: string
  acceptedAt: string | null
  /** El servidor admite expedir otro documento en su lugar (consume un número nuevo). */
  reissuable: boolean
  /** El archivo del cliente se puede descargar o enviar: validado, o factura en contingencia aún sin validar. */
  deliverable: boolean
  /** Validado, pero no se sabe si la DIAN tiene la versión normal (01) o la de contingencia (04). */
  versionUnconfirmed: boolean
  cursor: string
}

/** Entrega al cliente por correo. SENDING que no avanza: no se sabe si salió. */
export interface FiscalDelivery {
  id: string
  source: 'AUTO' | 'MANUAL'
  /** Enmascarado si el rol no puede consultar los datos del cliente. */
  recipient: string
  status: 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED'
  message: string | null
  createdAt: string
  endedAt: string | null
}

export interface FiscalDocumentDetail extends FiscalDocument { transmissions: FiscalTransmission[], deliveries: FiscalDelivery[] }

/** Archivo para entregar al cliente: el documento y la validación de la DIAN, firmados y comprimidos. */
export interface FiscalPackage { fileName: string, content: string }

export interface FiscalRepresentationParty { name: string, tradeName: string | null, id: string, address: string | null, responsibilities: string[] | null }

export interface FiscalRepresentationLine {
  code: string
  description: string
  quantity: number
  gross: string
  discount: string
  net: string
  free: boolean
  tax: string | null
  taxName: string | null
  taxRate: string | null
}

/** Representación gráfica derivada solo del documento guardado. `notice` es lo único que se puede afirmar sobre su validez. */
export interface FiscalRepresentation {
  title: string
  number: string
  codeName: string
  code: string
  issueDate: string
  issueTime: string
  verificationUrl: string
  reference: string
  notice: string
  authorization: { resolution: string, prefix: string, validFrom: string, validTo: string, from: string, to: string } | null
  issuer: FiscalRepresentationParty
  customer: FiscalRepresentationParty & { email: string | null }
  lines: FiscalRepresentationLine[]
  taxes: Array<{ name: string, rate: string | null, base: string, amount: string }>
  charges: Array<{ reason: string, amount: string }>
  subtotal: string
  discountTotal: string
  taxTotal: string
  total: string
  corrects: { number: string, code: string, reason: string | null } | null
  payment: { form: string, means: string, dueDate: string }
  /** Programa con que se expidió; null en documentos anteriores a este dato. */
  software: { name: string, manufacturer: string, manufacturerId: string } | null
  pos: { register: string, cashier: string } | null
}

export interface FiscalSaleState {
  enabled: boolean
  intent: FiscalIntent | null
  /** Obligación de cada devolución de la venta. */
  adjustments: FiscalIntent[]
  documents: FiscalDocument[]
}

/** Lo que alguien debe atender, para avisar fuera de la bandeja. */
export interface FiscalAttention {
  blocked: number
  rejected: number
  /** Numerados hace más de una hora que aún no llegan a la DIAN. */
  unsent: number
  unsentSince: string | null
  unsentReason: string | null
  /** Sin entrega confirmada al cliente. */
  deliveryFailed: number
  /** Rango o certificado agotado, vencido o por vencer. */
  alerts: FiscalReason[]
}

export interface FiscalPeriodTotal {
  docType: FiscalDocumentType
  environment: FiscalEnvironment
  status: FiscalDocumentStatus
  documents: number
  payable: string
  taxes: string
}

export interface ReceivedFiscalDocument {
  kind: string
  /** Código DIAN del tipo: 01 factura, 05 documento soporte, 20 tiquete POS; null en notas. */
  typeCode: string | null
  number: string
  prefix: string | null
  code: string
  issueDate: string
  dueDate: string | null
  currency: string
  supplier: { documentNumber: string, name: string }
  customer: { documentNumber: string, name: string }
  lines: Array<{ code: string | null, description: string, quantity: string, unit: string | null, unitPrice: string, net: string, taxes: Array<{ scheme: string, rate: string | null, amount: string }> }>
  subtotal: string
  taxTotal: string
  total: string
  /** Lo que adjuntó quien lo envía: no prueba que la DIAN lo validara. */
  declaredValidated: boolean
  warnings: string[]
}

export interface FiscalResult { success: boolean, message: string, code: string | null }
/** `grant`: permiso de un solo uso para cargar una credencial en el equipo servidor. */
export interface FiscalGrant extends FiscalResult { grant: string | null }
