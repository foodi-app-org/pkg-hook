import {minor,formatMinor} from 'exact-cart-totals'

import type {CashSession,FinancialKind} from './types'
/**
 * Pesos legibles desde unidades menores ("89900" → "$899").
 * @param value Importe en unidades menores.
 * @returns Importe formateado.
 */
const pesos=(value:bigint):string=>{const text=formatMinor(value);return `$${text.endsWith('.00')?text.slice(0,-3):text}`}

/**
 * Explica por qué el total no se puede pagar exacto en efectivo y qué importes sí.
 * Ej.: total $899 con moneda mínima $50 → admite $850 o $900.
 * @param total Total en unidades menores.
 * @param unit Denominación mínima de la caja en unidades menores.
 * @returns Mensaje para el cajero.
 */
const notRepresentable=(total:bigint,unit:bigint):string=>{
 const lower=total-(total%unit)
 return `El total ${pesos(total)} no se puede pagar exacto en efectivo (la moneda mínima es ${pesos(unit)}; admite ${pesos(lower)} o ${pesos(lower+unit)}). Cobra con otro medio o ajusta el precio.`
}

/**
 *
 * @param session
 * @param kind
 * @param total
 * @param received
 */
export function verifyPhysicalCheckout(session:Pick<CashSession,'roundingUnitMinor'|'roundingRule'>|null,kind:FinancialKind|undefined,total:unknown,received:unknown):string {
 if(!kind||kind==='UNKNOWN')return 'Clasifica el medio de pago en Finanzas.'
 if(kind!=='CASH')return ''
 if(!session)return 'Abre la caja antes de cobrar.'
 try{const unit=BigInt(session.roundingUnitMinor);if(session.roundingRule!=='REJECT'||unit<=BigInt(0))return 'Política de efectivo incompatible. Revisa configuración.';if(minor(total)%unit!==BigInt(0))return notRepresentable(minor(total),unit);if(received!=null&&minor(received)%unit!==BigInt(0))return 'El efectivo recibido no coincide con las denominaciones disponibles.'}catch{return 'Importe de cobro inválido.'}return ''
}
export const canonicalMoney=(x:unknown)=>formatMinor(minor(x))
