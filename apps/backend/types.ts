import z from 'zod';

export const CreateOrderSchema = z.object({
  marketId: z.string(),
  side: z.enum(['yes', 'no']),
  type: z.enum(['buy', 'sell']),
  price: z.int(),
  qty: z.int(),
});

export type OrderBook =  {[key:string] : {
  availableQty : number,
  orders : {userId:string ,qty :number ,filledQty :number , originalOrderId :string,reverseOrder :boolean}[]
}}

export const  SplitSchema = z.object({
  marketId : z.string(),
  amount : z.number()

});

export const OnrampSchema = z.object({
  amount: z.number() // amount in USD (e.g., 100.50)
})

export const OfframpSchema = z.object({
  amount: z.number() // amount in USD (e.g., 100.50)
})