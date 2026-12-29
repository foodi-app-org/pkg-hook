import { gql } from '@apollo/client'
export const REGISTER_SALE_WITH_CASH = gql`
mutation registerSalesStore($input:[IShoppingCart],$id:ID,$tableId:ID, $tableSessionId: ID, $expectedTableSessionVersion: Int,$pendingSaleId:ID,$expectedPendingSaleVersion:Int,$discount:DiscountInput,$idStore:ID,$pCodeRef:String,$change:Float,$shoppingCartRefCode:String,$payId:ID,$pickUp:Int,$totalProductsPrice:Float,$valueDelivery:Float,$tip:Float,$idSubArray:IID_SUB_ITEMS,$delivery:QuoteSaleDeliveryInput!,$expectedCheckoutTotal:String!,$cashSessionId:ID,$paymentInput:SalePaymentInput,$paymentInputs:[SalePaymentInput!]) {
 registerSalesStore(input:$input,id:$id,tableId:$tableId, tableSessionId: $tableSessionId, expectedTableSessionVersion: $expectedTableSessionVersion,pendingSaleId:$pendingSaleId,expectedPendingSaleVersion:$expectedPendingSaleVersion,discount:$discount,shoppingCartRefCode:$shoppingCartRefCode,idStore:$idStore,pCodeRef:$pCodeRef,change:$change,payId:$payId,pickUp:$pickUp,totalProductsPrice:$totalProductsPrice,valueDelivery:$valueDelivery,tip:$tip,idSubArray:$idSubArray,delivery:$delivery,expectedCheckoutTotal:$expectedCheckoutTotal,cashSessionId:$cashSessionId,paymentInput:$paymentInput,paymentInputs:$paymentInputs) {
 success message errors { path message type context { key label } }
 data { pCodeRef idStore }
 }
}`

