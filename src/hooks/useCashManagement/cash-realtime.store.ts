const serializeError=(_key:string,v:unknown)=>v instanceof Error?{name:v.name,message:v.message}:v
/**
 * Almacén externo mínimo para `useSyncExternalStore`; solo avisa si el valor cambia.
 * @param initial Valor inicial.
 * @returns Lectura, suscripción y escritura del almacén.
 */
export function createCashStore<T>(initial:T){
 let value=initial;const listeners=new Set<()=>void>()
 return {getSnapshot:()=>value,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn)}},set(next:T){if(JSON.stringify(value,serializeError)===JSON.stringify(next,serializeError))return;value=next;listeners.forEach(fn=>fn())}}
}
/**
 * Conserva la referencia anterior cuando el contenido es igual.
 * @param previous Valor anterior.
 * @param next Valor nuevo.
 * @returns Valor anterior si son iguales; si no, el nuevo.
 */
export function retainEqual<T>(previous:T,next:T):T{return JSON.stringify(previous)===JSON.stringify(next)?previous:next}
