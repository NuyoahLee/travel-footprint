-- CreateTable
CREATE TABLE "Footprint" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT,
    "note" TEXT,
    "visitedAt" TEXT,
    "placeName" TEXT NOT NULL,
    "address" TEXT,
    "province" TEXT,
    "city" TEXT,
    "district" TEXT,
    "lng" REAL NOT NULL,
    "lat" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Photo" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "filename" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "footprintId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Photo_footprintId_fkey" FOREIGN KEY ("footprintId") REFERENCES "Footprint" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Footprint_createdAt_idx" ON "Footprint"("createdAt");

-- CreateIndex
CREATE INDEX "Footprint_visitedAt_idx" ON "Footprint"("visitedAt");

-- CreateIndex
CREATE INDEX "Photo_footprintId_sortOrder_idx" ON "Photo"("footprintId", "sortOrder");
