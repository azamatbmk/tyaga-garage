-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "branches" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "ogrn" TEXT NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "initials" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "password_hash" TEXT,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drivers" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "full_name" TEXT NOT NULL,
    "initials" TEXT NOT NULL,
    "license_category" TEXT NOT NULL,
    "license_series" TEXT NOT NULL,
    "license_number" TEXT NOT NULL,
    "license_issued_at" TEXT NOT NULL,
    "license_expires_at" TEXT NOT NULL,
    "medical_exam_expires_at" TEXT NOT NULL,
    "snils" TEXT NOT NULL,

    CONSTRAINT "drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "driver" TEXT NOT NULL,
    "initials" TEXT NOT NULL,
    "driver_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "fuel" DOUBLE PRECISION NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "capacity" TEXT NOT NULL,
    "inspection_expires_at" TEXT NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requests" (
    "id" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "start_hour" DOUBLE PRECISION NOT NULL,
    "end_hour" DOUBLE PRECISION NOT NULL,
    "urgent" BOOLEAN NOT NULL,
    "branch_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "preferred_vehicle_id" TEXT,
    "preferred_plate" TEXT,
    "assigned_vehicle_id" TEXT,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waybills" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "driver_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "valid_from" TEXT NOT NULL,
    "valid_to" TEXT NOT NULL,
    "issuer_name" TEXT NOT NULL,
    "issuer_address" TEXT NOT NULL,
    "issuer_phone" TEXT NOT NULL,
    "issuer_ogrn" TEXT NOT NULL,
    "vehicle_type" TEXT NOT NULL,
    "vehicle_brand_model" TEXT NOT NULL,
    "vehicle_plate" TEXT NOT NULL,
    "tech_control_at" TEXT NOT NULL,
    "tech_control_result" TEXT NOT NULL,
    "tech_controller_name" TEXT NOT NULL,
    "departure_at" TEXT NOT NULL,
    "return_at" TEXT,
    "odometer_start" INTEGER NOT NULL,
    "odometer_end" INTEGER,
    "driver_name" TEXT NOT NULL,
    "license_series" TEXT NOT NULL,
    "license_number" TEXT NOT NULL,
    "license_issued_at" TEXT NOT NULL,
    "license_category" TEXT NOT NULL,
    "snils" TEXT NOT NULL,
    "medical_exam_at" TEXT NOT NULL,
    "medical_exam_result" TEXT NOT NULL,
    "medic_name" TEXT NOT NULL,
    "carriage_kind" TEXT NOT NULL,
    "message_kind" TEXT NOT NULL,
    "request_id" INTEGER,
    "request_title" TEXT,
    "number" INTEGER,

    CONSTRAINT "waybills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "start_hour" DOUBLE PRECISION NOT NULL,
    "end_hour" DOUBLE PRECISION NOT NULL,
    "tone" TEXT NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "sort_order" INTEGER NOT NULL,
    "time" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "branch_id" TEXT,

    CONSTRAINT "events_pkey" PRIMARY KEY ("sort_order")
);

-- CreateTable
CREATE TABLE "timesheet" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "driver_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "request_id" INTEGER,
    "hours" DOUBLE PRECISION NOT NULL,
    "type" TEXT NOT NULL,
    "note" TEXT NOT NULL,

    CONSTRAINT "timesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fuelings" (
    "id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "fueled_at" TEXT NOT NULL,
    "liters" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL,
    "amount" DOUBLE PRECISION,

    CONSTRAINT "fuelings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "expires_at" TEXT NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" SERIAL NOT NULL,
    "staff_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schema_meta" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "schema_meta_pkey" PRIMARY KEY ("key")
);
