/*
  Warnings:

  - A unique constraint covering the columns `[userId,marketId,type]` on the table `Positions` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `qty` to the `Positions` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Positions" ADD COLUMN     "qty" INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Positions_userId_marketId_type_key" ON "Positions"("userId", "marketId", "type");

-- CreateIndex
CREATE INDEX "User_address_idx" ON "User"("address");
