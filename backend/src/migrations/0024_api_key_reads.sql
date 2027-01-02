CREATE TABLE "api_key_reads" (
	"api_key_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_key_reads_api_key_id_document_id_pk" PRIMARY KEY("api_key_id","document_id")
);
--> statement-breakpoint
ALTER TABLE "api_key_reads" ADD CONSTRAINT "api_key_reads_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_key_reads" ADD CONSTRAINT "api_key_reads_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_key_reads_document_id_idx" ON "api_key_reads" USING btree ("document_id");