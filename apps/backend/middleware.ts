import { createClient } from "@supabase/supabase-js";
import { prisma } from "db";
import type { NextFunction, Request, Response } from "express";

const supabase = createClient(
  "https://iehohsndkywvjkweobfx.supabase.co",
  process.env.SUPABASE_SECRET_KEY!
);

function getAuthToken(authHeader: string | undefined): string | null {
  if (!authHeader) {
    return null;
  }

  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length);
  }

  return authHeader;
}

export async function middleware(req: Request, res: Response, next: NextFunction) {
  const token = getAuthToken(req.headers.authorization);

  if (!token) {
    return res.status(403).json({ msg: "No token" });
  }

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      return res.status(403).json({ msg: "Incorrect credentials" });
    }

    const address = user.user_metadata?.custom_claims?.address as string | undefined;

    if (!address) {
      return res.status(403).json({ msg: "Incorrect credentials" });
    }

    const userDb = await prisma.user.upsert({
      where: { address },
      update: { address },
      create: {
        address,
        usd_bal: 0,
      },
    });

    req.userId = userDb.id;
    next();
  } catch {
    return res.status(403).json({ msg: "Incorrect Credentials" });
  }
}
