ALTER TABLE "vehicles" ADD COLUMN "mileage" INTEGER, ADD COLUMN "inspection_id" TEXT;
ALTER TABLE "timesheet" ADD COLUMN "work_date" TEXT, ADD COLUMN "branch_id" TEXT, ADD COLUMN "driver_name" TEXT;

-- В существующем парке берём показание последнего выданного листа.
UPDATE "vehicles" AS v SET "mileage" = (
  SELECT COALESCE(w."odometer_end", w."odometer_start")
  FROM "waybills" AS w WHERE w."vehicle_id" = v."id"
  ORDER BY w."sort_order", w."id" LIMIT 1
);

UPDATE "timesheet" AS t SET "branch_id" = r."branch_id"
FROM "requests" AS r WHERE r."id" = t."request_id";

UPDATE "timesheet" AS t SET "driver_name" = d."full_name"
FROM "drivers" AS d WHERE d."id" = t."driver_id";

CREATE TABLE "inspection_files" (
  "id" TEXT PRIMARY KEY,
  "vehicle_id" TEXT NOT NULL UNIQUE,
  "content" BYTEA NOT NULL,
  "mime" TEXT NOT NULL,
  "uploaded_by" TEXT NOT NULL,
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- На пустой базе подразделения создаются при первом запуске API.
INSERT INTO "branches" ("id", "sort_order", "name", "legal_name", "address", "phone", "ogrn")
SELECT 'b-gup', max("sort_order") + 1, 'ГУП', 'ГУП РПВВ', '', '', '1021500532109'
FROM "branches" HAVING count(*) > 0
ON CONFLICT ("id") DO NOTHING;
