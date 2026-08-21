import express from "express";
import {uuid} from "uuidv4";
import cors from 'cors';
import { middleware } from './middleware';
import { prisma } from 'db';
import { CreateOrderSchema, OfframpSchema, OnrampSchema, SplitSchema, type OrderBook } from "./types";

const app = express();
app.use(express.json());
app.use(cors());


function parseOrderbook(orderbook: unknown): OrderBook {
  if (typeof orderbook === "string") {
      return JSON.parse(orderbook);
  }
  if (orderbook && typeof orderbook === "object") {
      return orderbook as OrderBook;
  }
  return {};
}

function formatMarket(market: {
  id: string;
  title: string;
  description: string;
  resolutionDesc: string;
  yesOrdBook: unknown;
  NoOrdBook: unknown;
  totalQty: number;
}) {
  return {
    id: market.id,
    title: market.title,
    description: market.description,
    resolutionDescription: market.resolutionDesc,
    yesOrderbook: market.yesOrdBook,
    noOrderbook: market.NoOrdBook,
    totalQty: market.totalQty,
  };
}

async function listMarkets() {
  const markets = await prisma.market.findMany({
    orderBy: { title: "asc" },
  });
  return markets.map(formatMarket);
}

app.post("/order",middleware,async (req,res) => {
  const {success,data} = CreateOrderSchema.safeParse(req.body);
  const userId:string = req.userId;

  if(!success) {
    return res.status(411).json({
      message : "Invalid request body",
    })
    return;
  }
  const originalOrderId = uuid();
  try {
    await prisma.$transaction(async tx => {
        const response = await tx.$queryRaw<{ yesOrdBook: string, NoOrdBook: string, id: string, totalQty: number }[]>`SELECT * FROM "Market" WHERE id=${data.marketId} FOR UPDATE;`;
        const userResponse = await tx.$queryRaw<{ id: string, address: string, usd_bal: number }[]>`SELECT * FROM "User" WHERE id=${userId} FOR UPDATE;`;

        const user = userResponse[0];
        if (!user) {
            throw new Error("User not found");
        }
        const market = response[0];
        if (!market) {
            throw new Error("Market not found");
        }

        const yesOrdBook: OrderBook = JSON.parse(market.yesOrdBook);
        const NoOrdBook: OrderBook = JSON.parse(market.NoOrdBook);

        if (data.side == "yes" && data.type == "buy") {
            const usd = data.qty * data.price;
            if (user.usd_bal < usd) {
                throw new Error("Insufficient USD balance");
            }

            let leftQty = data.qty;

            const prices = Object.keys(yesOrdBook).sort((a: string, b: string) => Number(a) - Number(b));

            for (const price of prices) {
                if (Number(price) > data.price) {
                    continue;
                }
                const { orders } = yesOrdBook[price]!;

                for (const order of orders) {
                    if (leftQty <= 0) break;

                    const matchedQty = order.qty >= leftQty ? leftQty : order.qty;
                    const reverseOrder = order.reverseOrder;
                    if (!reverseOrder) {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "Yes"
                                }
                            },
                            data: {
                                qty: {
                                    decrement: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    increment: Number(price) * matchedQty
                                }
                            }
                        })
                    } else {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "No"
                                }
                            },
                            data: {
                                qty: {
                                    increment: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    decrement: (100 - Number(price)) * matchedQty
                                }
                            }
                        })
                    }
                    await tx.positions.upsert({
                        where: {
                            userId_marketId_type: {
                                userId,
                                marketId: data.marketId,
                                type: "Yes"
                            }
                        },
                        update: {
                            qty: {
                                increment: matchedQty
                            }
                        },
                        create: {
                            userId,
                            marketId: data.marketId,
                            type: "Yes",
                            qty: matchedQty
                        }
                    })

                    await tx.user.update({
                        where: {
                            id: userId
                        },
                        data: {
                            usd_bal: {
                                decrement: Number(price) * matchedQty
                            }
                        }
                    })

                    leftQty -= matchedQty;
                    order.filledQty += matchedQty;
                    yesOrdBook[price]!.availableQty -= matchedQty;
                }
            }

            if (leftQty > 0) {
                const oppPrice = 100 - data.price;
                if (!NoOrdBook[oppPrice]) {
                    NoOrdBook[oppPrice] = { availableQty: 0, orders: [] };
                }

                NoOrdBook[oppPrice]!.availableQty += leftQty;
                NoOrdBook[oppPrice]!.orders.push({ qty: leftQty, userId, filledQty: 0, originalOrderId, reverseOrder: true });
            }
        }

        if (data.side == "yes" && data.type == "sell") {
            const buyPrice = 100 - data.price;

            const userPosition = await tx.positions.findFirst({
                where: {
                    userId: userId,
                    marketId: data.marketId,
                    type: "Yes"
                }
            });

            if (!userPosition || userPosition.qty < data.qty) {
                throw new Error("Insufficient Yes position");
            }

            let leftQty = data.qty;

            const prices = Object.keys(NoOrdBook).sort((a: string, b: string) => Number(a) - Number(b));

            for (const price of prices) {
                if (Number(price) > buyPrice) {
                    continue;
                }
                const { orders } = NoOrdBook[price]!;

                for (const order of orders) {
                    if (leftQty <= 0) break;

                    const matchedQty = order.qty >= leftQty ? leftQty : order.qty;
                    const reverseOrder = order.reverseOrder;
                    if (!reverseOrder) {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "No"
                                }
                            },
                            data: {
                                qty: {
                                    decrement: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    increment: Number(price) * matchedQty
                                }
                            }
                        })
                    } else {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "Yes"
                                }
                            },
                            data: {
                                qty: {
                                    increment: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    decrement: (100 - Number(price)) * matchedQty
                                }
                            }
                        })
                    }
                    await tx.positions.update({
                        where: {
                            userId_marketId_type: {
                                userId,
                                marketId: data.marketId,
                                type: "Yes"
                            }
                        },
                        data: {
                            qty: {
                                decrement: matchedQty
                            }
                        },
                    })

                    await tx.user.update({
                        where: {
                            id: userId
                        },
                        data: {
                            usd_bal: {
                                increment: Number(price) * matchedQty
                            }
                        }
                    })

                    leftQty -= matchedQty;
                    order.filledQty += matchedQty;
                    NoOrdBook[price]!.availableQty -= matchedQty;
                }
            }

            if (leftQty > 0) {
                if (!yesOrdBook[data.price]) {
                    yesOrdBook[data.price] = { availableQty: 0, orders: [] };
                }

                yesOrdBook[data.price]!.availableQty += leftQty;
                yesOrdBook[data.price]!.orders.push({ qty: leftQty, userId, filledQty: 0, originalOrderId, reverseOrder: false });
            }
        }

        if (data.side == "no" && data.type == "buy") {
            const usd = data.qty * data.price;
            if (user.usd_bal < usd) {
                throw new Error("Insufficient USD balance");
            }

            let leftQty = data.qty;

            const prices = Object.keys(NoOrdBook).sort((a: string, b: string) => Number(a) - Number(b));

            for (const price of prices) {
                if (Number(price) > data.price) {
                    continue;
                }
                const { orders } = NoOrdBook[price]!;

                for (const order of orders) {
                    if (leftQty <= 0) break;

                    const matchedQty = order.qty >= leftQty ? leftQty : order.qty;
                    const reverseOrder = order.reverseOrder;
                    if (!reverseOrder) {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "No"
                                }
                            },
                            data: {
                                qty: {
                                    decrement: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    increment: Number(price) * matchedQty
                                }
                            }
                        })
                    } else {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "Yes"
                                }
                            },
                            data: {
                                qty: {
                                    increment: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    decrement: (100 - Number(price)) * matchedQty
                                }
                            }
                        })
                    }
                    await tx.positions.upsert({
                        where: {
                            userId_marketId_type: {
                                userId,
                                marketId: data.marketId,
                                type: "No"
                            }
                        },
                        update: {
                            qty: {
                                increment: matchedQty
                            }
                        },
                        create: {
                            userId,
                            marketId: data.marketId,
                            type: "No",
                            qty: matchedQty
                        }
                    })

                    await tx.user.update({
                        where: {
                            id: userId
                        },
                        data: {
                            usd_bal: {
                                decrement: Number(price) * matchedQty
                            }
                        }
                    })

                    leftQty -= matchedQty;
                    order.filledQty += matchedQty;
                    NoOrdBook[price]!.availableQty -= matchedQty;
                }
            }

            if (leftQty > 0) {
                const oppPrice = 100 - data.price;
                if (!yesOrdBook[oppPrice]) {
                    yesOrdBook[oppPrice] = { availableQty: 0, orders: [] };
                }

                yesOrdBook[oppPrice]!.availableQty += leftQty;
                yesOrdBook[oppPrice]!.orders.push({ qty: leftQty, userId, filledQty: 0, originalOrderId, reverseOrder: true });
            }
        }

        if (data.side == "no" && data.type == "sell") {
            const buyPrice = 100 - data.price;

            const userPosition = await tx.positions.findFirst({
                where: {
                    userId: userId,
                    marketId: data.marketId,
                    type: "No"
                }
            });

            if (!userPosition || userPosition.qty < data.qty) {
                throw new Error("Insufficient No position");
            }

            let leftQty = data.qty;

            const prices = Object.keys(yesOrdBook).sort((a: string, b: string) => Number(a) - Number(b));

            for (const price of prices) {
                if (Number(price) > buyPrice) {
                    continue;
                }
                const { orders } = yesOrdBook[price]!;

                for (const order of orders) {
                    if (leftQty <= 0) break;

                    const matchedQty = order.qty >= leftQty ? leftQty : order.qty;
                    const reverseOrder = order.reverseOrder;
                    if (!reverseOrder) {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "Yes"
                                }
                            },
                            data: {
                                qty: {
                                    decrement: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    increment: Number(price) * matchedQty
                                }
                            }
                        })
                    } else {
                        await tx.positions.update({
                            where: {
                                userId_marketId_type: {
                                    userId: order.userId,
                                    marketId: data.marketId,
                                    type: "No"
                                }
                            },
                            data: {
                                qty: {
                                    increment: matchedQty
                                }
                            },
                        })
                        await tx.user.update({
                            where: {
                                id: order.userId
                            },
                            data: {
                                usd_bal: {
                                    decrement: (100 - Number(price)) * matchedQty
                                }
                            }
                        })
                    }
                    await tx.positions.update({
                        where: {
                            userId_marketId_type: {
                                userId,
                                marketId: data.marketId,
                                type: "No"
                            }
                        },
                        data: {
                            qty: {
                                decrement: matchedQty
                            }
                        },
                    })

                    await tx.user.update({
                        where: {
                            id: userId
                        },
                        data: {
                            usd_bal: {
                                increment: Number(price) * matchedQty
                            }
                        }
                    })

                    leftQty -= matchedQty;
                    order.filledQty += matchedQty;
                    yesOrdBook[price]!.availableQty -= matchedQty;
                }
            }

            if (leftQty > 0) {
                if (!NoOrdBook[data.price]) {
                    NoOrdBook[data.price] = { availableQty: 0, orders: [] };
                }

                NoOrdBook[data.price]!.availableQty += leftQty;
                NoOrdBook[data.price]!.orders.push({ qty: leftQty, userId, filledQty: 0, originalOrderId, reverseOrder: false });
            }
        }

        await tx.orderHistory.create({
            data: {
                id: originalOrderId,
                ordertype: data.type === "buy" ? "buy" : "sell",
                userId,
                price: data.price,
                qty: data.qty,
                marketId: data.marketId
            }
        })
        await tx.market.update({
            data: {
                yesOrdBook: JSON.stringify(yesOrdBook),
                NoOrdBook: JSON.stringify(NoOrdBook)
            },
            where: {
                id: data.marketId
            }
        })
    })
    res.json({
        message: "Order executed successfully"
    })
} catch (error: any) {
    console.error("Error executing order:", error);
    if (error.message === "Insufficient USD balance") {
        res.status(403).json({
            message: "Sorry you dont have enough $ in your account"
        })
    } else if (error.message === "Insufficient Yes position" || error.message === "Insufficient No position") {
        res.status(403).json({
            message: "Sorry you dont have enough position"
        })
    } else {
        res.status(500).json({
            message: "Error executing order"
        })
    }
}

});

app.get("/markets", async (_req, res) => {
  res.json({ markets: await listMarkets() });
});

app.get("/market", async (req, res) => {
  const marketId = req.query.marketId as string | undefined;

  if (!marketId) {
    return res.json({ markets: await listMarkets() });
  }

  const market = await prisma.market.findFirst({
    where: { id: marketId },
  });

  res.json({
    market: market ? formatMarket(market) : null,
  });
});

app.post("/split",middleware,async (req,res) => {
  const {data,success} = SplitSchema.safeParse(req.body);
  const userId : string = req.userId;
  if(!success){
    res.status(411).json({
      msg : "incorrect Inputs"
      
    })
    return; 
  }

  const marketId = data.marketId;

  await prisma.$transaction(async tx => {
    const userResponse = await tx.$queryRaw<{ id: string, address: string, usd_bal: number }[]>`SELECT * FROM "User" WHERE id=${userId} FOR UPDATE;`;
    const user = userResponse[0];
        if (!user) {
            throw new Error("User not found");
        }
        
        if(user.usd_bal < data.amount){
          res.status(403).json({msg : "Insuff funds"});
          return;
        }

        await tx.user.update({
          where :{
            id : userId
          },
          data :{
            usd_bal :{
              decrement: data.amount
            }
          }
      })

      await tx.positions.upsert({
        where:{
          userId_marketId_type:{
            marketId,
            userId,
            type:"Yes"
          }
          
        },
        create:{
          marketId,
            userId,
            type:"Yes",
            qty : data.amount
        },
        update:{
          qty : {
            increment:data.amount
          }
        }

      })

      await tx.positions.upsert({
        where:{
          userId_marketId_type:{
            marketId,
            userId,
            type:"No"
          }
          
        },
        create:{
          marketId,
            userId,
            type:"No",
            qty : data.amount
        },
        update:{
          qty : {
            increment:data.amount
          }
        }

      })
      await tx.orderHistory.create({
        data: {
            
            ordertype: "split",
            userId,
            price: 0,
            qty: data.amount,
            marketId: data.marketId
        }
    })
  })
});

app.post("/merge",middleware,async (req,res) => {
  const { data, success } = SplitSchema.safeParse(req.body);
const userId: string = req.userId;
if (!success) {
    res.status(411).json({ message: "Incorrect inputs" });
    return
}
const marketId = data?.marketId;
try {
    await prisma.$transaction(async tx => {
        const userResponse = await tx.$queryRaw<{ id: string, address: string, usd_bal: number }[]>`SELECT * FROM "User" WHERE id=${userId} FOR UPDATE;`;
        const user = userResponse[0];
        if (!user) {
            throw new Error("User not found");
        }

        const yesPosition = await tx.positions.findFirst({
            where: {
                userId,
                marketId,
                type: "Yes"
            }
        });
        const noPosition = await tx.positions.findFirst({
            where: {
                userId,
                marketId,
                type: "No"
            }
        });
        if (!yesPosition || yesPosition.qty < data.amount) {
            throw new Error("Insufficient Yes position");
        }
        if (!noPosition || noPosition.qty < data.amount) {
            throw new Error("Insufficient No position");
        }
        await tx.positions.update({
            where: {
                userId_marketId_type: {
                    userId,
                    marketId,
                    type: "Yes"
                }
            },
            data: {
                qty: {
                    decrement: data.amount
                }
            }
        })
        await tx.positions.update({
            where: {
                userId_marketId_type: {
                    userId,
                    marketId,
                    type: "No"
                }
            },
            data: {
                qty: {
                    decrement: data.amount
                }
            }
        })
        await tx.user.update({
            where: {
                id: userId
            },
            data: {
                usd_bal: {
                    increment: data.amount
                }
            }
        })
        await tx.orderHistory.create({
            data: {
                ordertype: "merge",
                userId,
                price: 0,
                qty: data.amount,
                marketId: data.marketId
            }
        })

        await tx.orderHistory.create({
          data: {
              
              ordertype: "merge",
              userId,
              price: 0,
              qty: data.amount,
              marketId: data.marketId
          }
      })
    })
    res.json({
        message: "Merge successful"
    })
} catch (error: any) {
    console.error("Error merging:", error);
    if (error.message === "Insufficient Yes position" || error.message === "Insufficient No position") {
        res.status(403).json({
            message: "Sorry you dont have enough position"
        })
    } else {
        res.status(500).json({
            message: "Error merging"
        })
    }
}
});

app.get("/balance", middleware, async (req, res) => {
  const userId: string = req.userId as string;
  const user = await prisma.user.findFirst({
      where: {
          id: userId
      }
  })
  res.json({
      balance: user?.usd_bal
  })
})
app.get("/positions", middleware, async (req, res) => {
  const userId: string = req.userId as string;
  const positions = await prisma.positions.findMany({
      where: {
          userId
      }
  })
  res.json({
      positions
  })
})
app.post("/history", middleware, async (req, res) => {
  const userId: string = req.userId as string;
  const history = await prisma.orderHistory.findMany({
      where: {
          userId
      }
  })
  res.json({
      history
  })
})
app.post("/onramp", middleware, async (req, res) => {
  const { success, data } = OnrampSchema.safeParse(req.body);
  const userId: string = req.userId;
  if (!success) {
      res.status(411).json({
          message: "Incorrect inputs"
      })
      return;
  }
  try {
      await prisma.$transaction(async tx => {
          const userResponse = await tx.$queryRaw<{ id: string, address: string, usd_bal: number }[]>`SELECT * FROM "User" WHERE id=${userId} FOR UPDATE;`;
          const user = userResponse[0];
          if (!user) {
              throw new Error("User not found");
          }
          // Convert USD amount to cents (integer) for storage
          const amountInCents = Math.round(data.amount * 100);
          await tx.user.update({
              where: {
                  id: userId
              },
              data: {
                  usd_bal: {
                      increment: amountInCents
                  }
              }
          });
      });
      res.json({
          message: "Onramp successful",
          amount: data.amount
      });
  } catch (error: any) {
      console.error("Error processing onramp:", error);
      res.status(500).json({
          message: "Error processing onramp"
      });
  }
});
app.post("/offramp", middleware, async (req, res) => {
  const { success, data } = OfframpSchema.safeParse(req.body);
  const userId: string = req.userId;
  if (!success) {
      res.status(411).json({
          message: "Incorrect inputs"
      })
      return;
  }
  try {
      await prisma.$transaction(async tx => {
          const userResponse = await tx.$queryRaw<{ id: string, address: string, usd_bal: number }[]>`SELECT * FROM "User" WHERE id=${userId} FOR UPDATE;`;
          const user = userResponse[0];
          if (!user) {
              throw new Error("User not found");
          }
          // Convert USD amount to cents (integer) for storage
          const amountInCents = Math.round(data.amount * 100);
          if (user.usd_bal < amountInCents) {
              throw new Error("Insufficient USD balance");
          }
          await tx.user.update({
              where: {
                  id: userId
              },
              data: {
                  usd_bal: {
                      decrement: amountInCents
                  }
              }
          });
      });
      res.json({
          message: "Offramp successful",
          amount: data.amount
      });
  } catch (error: any) {
      console.error("Error processing offramp:", error);
      if (error.message === "Insufficient USD balance") {
          res.status(403).json({
              message: "Insufficient USD balance for offramp"
          });
      } else {
          res.status(500).json({
              message: "Error processing offramp"
          });
      }
  }
});

app.listen(3000, () => {
  console.log("Backend listening on http://localhost:3000");
});