CREATE TYPE "public"."comparison_status" AS ENUM('queued', 'resolving', 'starting', 'capturing', 'completed', 'failed', 'stopped');--> statement-breakpoint
CREATE TABLE "comparison" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"job_id" uuid,
	"repository_url" text NOT NULL,
	"pull_request_url" text NOT NULL,
	"status" "comparison_status" DEFAULT 'queued' NOT NULL,
	"progress" text DEFAULT 'Waiting for the comparison worker' NOT NULL,
	"error" text,
	"result" jsonb,
	"stop_requested" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comparison" ADD CONSTRAINT "comparison_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comparison" ADD CONSTRAINT "comparison_job_id_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."job"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comparison_organization_created_idx" ON "comparison" USING btree ("organization_id","created_at");