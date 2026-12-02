-- AlterTable
ALTER TABLE "match_maps" ADD COLUMN     "picked_by" "match_slot";

-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "admin_call_resolved_at" TIMESTAMPTZ(3),
ADD COLUMN     "admin_call_resolved_by_id" TEXT;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_admin_call_resolved_by_id_fkey" FOREIGN KEY ("admin_call_resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =====================================================================================
-- CHECK constraints
-- =====================================================================================

-- match_maps guarda só decisões do veto; mapa sem linha = disponível.
DELETE FROM "match_maps" WHERE "status" = 'AVAILABLE';
ALTER TABLE "match_maps" ADD CONSTRAINT "match_maps_decision_check"
  CHECK (status <> 'AVAILABLE');
ALTER TABLE "match_maps" ADD CONSTRAINT "match_maps_picked_by_check"
  CHECK (picked_by IS NULL OR status = 'PICKED');
ALTER TABLE "match_maps" ADD CONSTRAINT "match_maps_order_check"
  CHECK ("order" >= 1);

ALTER TABLE "matches" ADD CONSTRAINT "matches_admin_call_resolved_check"
  CHECK (admin_call_resolved_at IS NULL OR admin_called_at IS NOT NULL);
ALTER TABLE "matches" ADD CONSTRAINT "matches_admin_call_resolver_check"
  CHECK ((admin_call_resolved_by_id IS NULL) OR (admin_call_resolved_at IS NOT NULL));
