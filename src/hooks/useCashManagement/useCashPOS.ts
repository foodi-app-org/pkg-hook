import {useApolloClient} from '@apollo/client'
import {useCallback,useEffect,useMemo,useRef,useSyncExternalStore} from 'react'

import {createCashStore,retainEqual} from './cash-realtime.store'
import * as Q from './queries'
import {ownShiftRegisterToAdopt} from './register-adoption'
import {POS_SESSION,type CashSignal,type CashTopic} from './subscriptions'
import {useCashRealtime} from './useCashRealtime'

import type {CashContext,CashRegister,CashSession,FinancialMethod} from './types'
export type CashPOSSession=Pick<CashSession,'id'|'registerId'|'status'|'openedBy'|'businessDate'|'roundingUnitMinor'|'roundingRule'>
const EMPTY_REGISTERS:CashRegister[]=[];const EMPTY_METHODS:FinancialMethod[]=[]
type Snapshot={access?:CashContext;registerId:string;registers:CashRegister[];methods:FinancialMethod[];session:CashPOSSession|null;known:boolean;connection:'connecting'|'live'|'offline';error?:Error}
const initial=():Snapshot=>({registerId:'',registers:EMPTY_REGISTERS,methods:EMPTY_METHODS,session:null,known:false,connection:'connecting'})
const rememberRegister=(storeId:string,actorId:string,id:string):void=>{try{window.sessionStorage.setItem(`pos:cash-register:${storeId}:${actorId}`,id)}catch{/* storage unavailable: the selection stays in memory */}}
/**
 * Estado de caja del punto de venta, sincronizado en tiempo real.
 * @param storeId Comercio activo.
 * @param enabled Activa la sincronización.
 * @param _poll Sin uso; se conserva por compatibilidad.
 * @returns Estado de la caja y sus acciones.
 */
export function useCashPOS(storeId:string,enabled=true,_poll=false){
 const client=useApolloClient()
 const store=useMemo(()=>createCashStore(initial()),[client,storeId,enabled])
 const state=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot)
 const control=useMemo(()=>({alive:false,connected:false,revision:0,busy:false,dirty:new Set<CashTopic>(),full:false,selected:'',manual:false,actorId:'',waiters:[] as Array<()=>void>}),[store])
 const scope=useRef(store);scope.current=store
 const valid=()=>control.alive&&scope.current===store
 const query=useCallback(async<T,>(document:any,variables?:Record<string,unknown>)=>{
  const result=await client.query<T>({query:document,variables,fetchPolicy:'no-cache',errorPolicy:'none',context:{queryDeduplication:false,cashScope:{storeId,actorId:control.actorId}}})
  if(result.errors?.length||!result.data)throw new Error('Respuesta de caja inválida');return result.data
 },[client,storeId,control])
 const run=useCallback(async()=>{
  if(control.busy||!control.alive||!control.connected)return
  control.busy=true
  try{while(control.alive&&control.connected&&(control.full||control.dirty.size)){
   const full=control.full,topics=new Set(control.dirty),rev=control.revision;let registerId=control.selected;control.full=false;control.dirty.clear()
   const previous=store.getSnapshot()
   try{
    const access=full||!previous.access?(await query<{cashManagementContext:CashContext}>(Q.CASH_CONTEXT)).cashManagementContext:previous.access
    if(!access||access.storeId!==storeId||!access.actorId||access.actorId!==control.actorId)throw new Error('El comercio u operador no coincide')
    const readable=access.enabled&&access.canRead
    const catalog=readable&&(full||topics.has('CATALOG'))
    const readAvailability=readable&&(catalog||topics.has('SESSION'))
    const [registers,methods]=await Promise.all([
     !readable?EMPTY_REGISTERS:readAvailability?query<{getCashRegisters:CashRegister[]}>(Q.CASH_REGISTERS).then(x=>x.getCashRegisters??EMPTY_REGISTERS):previous.registers,
     !readable?EMPTY_METHODS:catalog?query<{getFinancialPaymentMethods:FinancialMethod[]}>(Q.FINANCIAL_PAYMENT_METHODS).then(x=>x.getFinancialPaymentMethods??EMPTY_METHODS):previous.methods
    ])
    if(!control.alive||scope.current!==store||!control.connected||rev!==control.revision)continue
    // The operator's own shift may have been opened elsewhere (cash page, another window): follow it
    // unless a register was picked by hand here. The server decides OWN_SHIFT (session opened by this actor).
    const ownId=ownShiftRegisterToAdopt(registers,registerId,control.manual),adopted=ownId!==null
    if(ownId!==null){registerId=ownId;control.selected=ownId;rememberRegister(storeId,control.actorId,ownId)}
    const readSession=readable&&Boolean(registerId)&&(adopted||full||topics.has('SESSION')||topics.has('CATALOG'))
    const session=!readable||!registerId?null:readSession?(await query<{getCurrentCashSession:CashPOSSession|null}>(POS_SESSION,{registerId})).getCurrentCashSession:previous.session
    if(!control.alive||scope.current!==store||!control.connected||rev!==control.revision)continue
    if(session&&session.registerId!==registerId)throw new Error('Sesión de caja inválida')
    store.set({access:retainEqual(previous.access,access),registerId,registers:retainEqual(previous.registers,registers),methods:retainEqual(previous.methods,methods),session:retainEqual(previous.session,session),known:true,connection:'live'})
   }catch(e){if(control.alive&&scope.current===store&&control.connected&&rev===control.revision)store.set({...initial(),registerId,connection:'offline',error:e instanceof Error?e:new Error('No se pudo consultar caja')})}
  }}finally{control.busy=false;control.waiters.splice(0).forEach(fn=>fn())}
 },[control,query,store,storeId])
 const refresh=useCallback(async()=>{if(!control.alive||!control.connected)return;++control.revision;control.full=true;store.set({...store.getSnapshot(),known:false});const done=new Promise<void>(resolve=>control.waiters.push(resolve));void run();await done},[control,run,store])
 useEffect(()=>{control.alive=true;store.set({...initial(),registerId:control.selected});return()=>{control.alive=false;control.connected=false;++control.revision;control.waiters.splice(0).forEach(fn=>fn())}},[control,store,storeId])
 const onSignal=(event:CashSignal)=>{
  if(!valid())return
  if(event.kind==='READY'){
   if(control.actorId!==event.actorId){
    control.selected='';control.manual=false
    try{control.selected=window.sessionStorage.getItem(`pos:cash-register:${storeId}:${event.actorId}`)??''}catch{/* sin almacenamiento: no hay caja recordada */}
   }
   control.connected=true;control.actorId=event.actorId;++control.revision;control.full=true;store.set({...initial(),registerId:control.selected});void run();return}
  if(!control.connected)return
  if(event.actorId!==control.actorId){control.connected=false;++control.revision;store.set({...initial(),registerId:control.selected,connection:'offline',error:new Error('El operador de caja cambió')});return}
  if(event.kind==='HEARTBEAT'){
   if(!control.busy&&!store.getSnapshot().known){control.full=true;void run()}
   return
  }
  // PAYMENT/REPORT signals alone do not affect checkout eligibility.
  if(event.topics.includes('SESSION'))control.dirty.add('SESSION')
  if(event.topics.includes('CATALOG'))control.dirty.add('CATALOG')
  if(control.dirty.size){
   ++control.revision
   // If work is already in flight, its snapshot is no longer authoritative.
   if(control.busy)control.full=true
   store.set({...store.getSnapshot(),known:false})
   void run()
  }
 }
 useCashRealtime(storeId,enabled&&Boolean(storeId),onSignal,error=>{if(!valid())return;control.connected=false;++control.revision;control.full=false;control.dirty.clear();store.set({...initial(),registerId:control.selected,connection:'offline',error})})
 const selectRegister=useCallback((id:string)=>{if(scope.current!==store||!control.alive||id===control.selected)return;control.selected=id;control.manual=true;++control.revision;try{window.sessionStorage.setItem(`pos:cash-register:${storeId}:${control.actorId}`,id)}catch{/* sin almacenamiento: la selección queda en memoria */};store.set({...store.getSnapshot(),registerId:id,session:null,known:false});control.full=true;void run()},[control,store,storeId,run])
 const access=state.access,active=enabled&&access?.enabled===true,known=enabled?state.known:false,registerId=state.registerId,current=state.session
 const blocking=!enabled?'':state.error?`No se pudo sincronizar caja: ${state.error.message}`:!known?'Consultando la sesión de caja…':!active?'':!access?.canRead||!access.canCollect?'No tienes permiso de cobro.':!registerId?'Selecciona una caja.':!state.registers.some(r=>r.id===registerId&&r.active)?'Selecciona una caja activa.':!current||current.registerId!==registerId?'Abre un turno en la caja seleccionada.':current.openedBy!==access.actorId?'Esta caja física está ocupada por otro operador. Selecciona una caja libre o tu propio turno.':current.status!=='OPEN'?'Tu turno ya no admite cobros. Completa el cierre para abrir otro.':''
 return useMemo(()=>({enabled:active,known,access,registerId,selectRegister,registers:state.registers,session:current,methods:state.methods,blocking,refresh,client,error:state.error,connection:state.connection}),[active,known,access,registerId,selectRegister,state.registers,current,state.methods,blocking,refresh,client,state.error,state.connection])
}
