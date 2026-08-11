import express from "express";
import cors from 'cors';
import { middleware } from './middleware';
import { prisma } from 'db';
import { CreateOrderSchema, type OrderBook } from "./types";
const app = express();
app.use(express.json());
app.use(cors());

app.post("/buy",middleware,async (req,res) => {
  const {success,data} = CreateOrderSchema.safeParse(req.body);
  const userId:string = req.userId;

  if(!success) {
    return res.status(411).json({
      message : "Invalid request body",
    })
    return;
  }

  await prisma.$transaction(async(tx) => {
    const response = await tx.$queryRaw<{yesOrdBook :string,NoOrdBook  : string,id : string,totalQty : number}[]>`SELECT * FROM Market WHERE id = ${data.marketId} FOR UPDATE`;

    const userResponse = await tx.$queryRaw<{id:string,address:string,usd_bal:number}[]>`SELECT * FROM Market WHERE id = ${userId} FOR UPDATE`;

    const user = userResponse[0];
    if(!user){
      throw new Error("User not Found");
    }

    const market = response[0];
    if(!market){
      throw new Error("Market Not found");
    }

    const yesOrdBook:OrderBook = JSON.parse(market!.yesOrdBook);
    const NoOrdBook:OrderBook = JSON.parse(market!.NoOrdBook);

    if(data.side === "yes"){
      const usd = data.qty * data.price;
      if(user.usd_bal < usd){
        res.status(403).json({
          message:" You Dont have Enough $ balance in your account"
        })
        return;
      }

      let leftQty = data.qty;

      const prices =  Object.keys(yesOrdBook).sort((a:string,b:string) =>Number(a)-Number(b))
      prices.map(price => {
        if(Number(price) > data.price){
          return;
        }
        const { availableQty , orders } = yesOrdBook[price]!;


        // for(const order of orders){

        // }

        await Promise.all(orders.map(async order => {
          if(order.qty >= leftQty){
            order.qty -= leftQty;
            leftQty = 0;
            await prisma.positions.update({
              where:{
                userId : order.userId
              }
            })
          }
        }))
      })
    }

  })

  
  

   
  
});



app.post("/sell",middleware,(req,res) => {
  
});

app.post("/split",middleware,(req,res) => {
  
});

app.post("/merge",middleware,(req,res) => {
  
});

app.get("/balance",middleware,(req,res) => {
  
});

app.get("/positions",middleware,(req,res) => {
  
});

app.post("/history",middleware,(req,res) => {
  
});

app.listen(3000);