-- CreateEnum
CREATE TYPE "RoundStatus" AS ENUM ('PREP', 'BETTING', 'ROLLING', 'RESULT', 'SETTLED');

-- CreateEnum
CREATE TYPE "BetPosition" AS ENUM ('P1', 'P2', 'P3', 'P4');

-- CreateEnum
CREATE TYPE "BetResult" AS ENUM ('WIN', 'LOSS', 'PUSH');

-- CreateTable
CREATE TABLE "BestOfFiveRound" (
    "id" TEXT NOT NULL,
    "roundNumber" SERIAL NOT NULL,
    "roundId" TEXT NOT NULL,
    "status" "RoundStatus" NOT NULL DEFAULT 'PREP',
    "winningPositions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dealerHand" TEXT,
    "cardsSnapshot" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "BestOfFiveRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BestOfFiveBet" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "position" "BetPosition" NOT NULL,
    "combination" TEXT,
    "winAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netGain" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "result" "BetResult",
    "isWin" BOOLEAN NOT NULL DEFAULT false,
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BestOfFiveBet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BestOfFiveRound_roundNumber_key" ON "BestOfFiveRound"("roundNumber");

-- CreateIndex
CREATE UNIQUE INDEX "BestOfFiveRound_roundId_key" ON "BestOfFiveRound"("roundId");

-- CreateIndex
CREATE INDEX "BestOfFiveBet_roundId_userId_idx" ON "BestOfFiveBet"("roundId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "BestOfFiveBet_roundId_userId_position_key" ON "BestOfFiveBet"("roundId", "userId", "position");

-- AddForeignKey
ALTER TABLE "BestOfFiveBet" ADD CONSTRAINT "BestOfFiveBet_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "BestOfFiveRound"("roundId") ON DELETE RESTRICT ON UPDATE CASCADE;
