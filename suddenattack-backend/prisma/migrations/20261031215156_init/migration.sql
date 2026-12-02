-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateEnum
CREATE TYPE "user_type" AS ENUM ('admin_master', 'admin_full', 'admin', 'streamer', 'player');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('online', 'in-game', 'offline');

-- CreateEnum
CREATE TYPE "in_game_role" AS ENUM ('RIFLE', 'SNA');

-- CreateEnum
CREATE TYPE "team_role" AS ENUM ('CAPITAO', 'PLAYER', 'RESERVA', 'COACH');

-- CreateEnum
CREATE TYPE "roster_slot" AS ENUM ('LINEUP', 'RESERVA', 'FORA');

-- CreateEnum
CREATE TYPE "lineup_slot" AS ENUM ('LINEUP', 'RESERVA');

-- CreateEnum
CREATE TYPE "request_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "tournament_status" AS ENUM ('draft', 'open', 'active', 'finished');

-- CreateEnum
CREATE TYPE "tournament_structure" AS ENUM ('single_elim', 'double_elim', 'groups_single_elim', 'groups_double_elim', 'mix_single_elim');

-- CreateEnum
CREATE TYPE "match_format" AS ENUM ('MD1', 'MD3', 'MD5');

-- CreateEnum
CREATE TYPE "prize_tier_type" AS ENUM ('single', 'range');

-- CreateEnum
CREATE TYPE "match_stage" AS ENUM ('GROUP', 'BRACKET');

-- CreateEnum
CREATE TYPE "bracket_round" AS ENUM ('OITAVAS', 'QUARTAS', 'SEMIFINAL', 'FINAL', 'LB_R1', 'LB_R2', 'LB_R3', 'LB_R4', 'LB_R5', 'LB_R6', 'LB_FINAL', 'GRAND_FINAL');

-- CreateEnum
CREATE TYPE "bracket_side" AS ENUM ('winners', 'losers', 'grand');

-- CreateEnum
CREATE TYPE "match_status" AS ENUM ('SCHEDULED', 'LIVE', 'COMPLETED');

-- CreateEnum
CREATE TYPE "match_slot" AS ENUM ('TEAM1', 'TEAM2');

-- CreateEnum
CREATE TYPE "match_map_status" AS ENUM ('AVAILABLE', 'BANNED_TEAM1', 'BANNED_TEAM2', 'PICKED', 'NOT_PLAYED');

-- CreateEnum
CREATE TYPE "feed_link_provider" AS ENUM ('youtube', 'twitch', 'kick', 'vimeo', 'tiktok', 'web');

-- CreateEnum
CREATE TYPE "feed_link_kind" AS ENUM ('video', 'short', 'live', 'clip', 'channel', 'link');

-- CreateEnum
CREATE TYPE "report_reason" AS ENUM ('cheat', 'toxic', 'inappropriate', 'antigame', 'spam', 'other');

-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('pending', 'reviewed', 'dismissed');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('TEAM_INVITE', 'TEAM_JOIN_REQUEST', 'TEAM_REMOVED', 'FRIEND_REQUEST', 'REGISTRATION_CONFIRMED', 'MATCH_RELEASED', 'MATCH_ADMIN_CALLED', 'REPORT_RESOLVED');

-- CreateEnum
CREATE TYPE "upload_kind" AS ENUM ('avatar', 'banner', 'team_logo', 'team_banner', 'tournament_banner', 'map_image', 'feed_image', 'match_evidence', 'report_evidence');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nickname" CITEXT NOT NULL,
    "known_as" TEXT,
    "account_id" TEXT,
    "custom_url" CITEXT,
    "description" TEXT,
    "email" CITEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "avatar_url" TEXT,
    "banner_url" TEXT,
    "social_links" JSONB,
    "in_game_role" "in_game_role",
    "user_type" "user_type" NOT NULL DEFAULT 'player',
    "account_active" BOOLEAN NOT NULL DEFAULT true,
    "status" "user_status" NOT NULL DEFAULT 'offline',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "name" CITEXT NOT NULL,
    "tag" CITEXT NOT NULL,
    "logo_url" TEXT,
    "banner_url" TEXT,
    "description" TEXT,
    "social_links" JSONB,
    "max_members" INTEGER NOT NULL DEFAULT 10,
    "captain_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_memberships" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "team_role" NOT NULL DEFAULT 'PLAYER',
    "roster_slot" "roster_slot" NOT NULL DEFAULT 'FORA',
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(3),
    "kick_reason" TEXT,

    CONSTRAINT "team_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_invites" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "invited_by_id" TEXT NOT NULL,
    "status" "request_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(3),

    CONSTRAINT "team_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_join_requests" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "request_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(3),

    CONSTRAINT "team_join_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_maps" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "image_url" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "game_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournaments" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "description" TEXT,
    "banner_url" TEXT,
    "status" "tournament_status" NOT NULL DEFAULT 'draft',
    "structure" "tournament_structure" NOT NULL DEFAULT 'single_elim',
    "group_format" "match_format" NOT NULL DEFAULT 'MD1',
    "knockout_format" "match_format" NOT NULL DEFAULT 'MD3',
    "final_format" "match_format" NOT NULL DEFAULT 'MD5',
    "winners_final_format" "match_format",
    "losers_final_format" "match_format",
    "group_count" INTEGER,
    "qualify_per_group" INTEGER,
    "start_date" TIMESTAMPTZ(3) NOT NULL,
    "end_date" TIMESTAMPTZ(3) NOT NULL,
    "prize_pool" TEXT,
    "max_teams" INTEGER NOT NULL,
    "max_players" INTEGER,
    "server" TEXT,
    "champion_entry_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tournaments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_prize_tiers" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "type" "prize_tier_type" NOT NULL,
    "from_place" INTEGER NOT NULL,
    "to_place" INTEGER NOT NULL,
    "reward" TEXT NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "tournament_prize_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_rule_topics" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "items" TEXT[],
    "order" INTEGER NOT NULL,

    CONSTRAINT "tournament_rule_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_maps" (
    "tournament_id" TEXT NOT NULL,
    "map_id" TEXT NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "tournament_maps_pkey" PRIMARY KEY ("tournament_id","map_id")
);

-- CreateTable
CREATE TABLE "tournament_team_entries" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "team_id" TEXT,
    "seed" INTEGER,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "registered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_mix_team" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "tournament_team_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_entry_players" (
    "entry_id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "slot" "lineup_slot" NOT NULL,

    CONSTRAINT "tournament_entry_players_pkey" PRIMARY KEY ("entry_id","user_id")
);

-- CreateTable
CREATE TABLE "tournament_player_entries" (
    "tournament_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "registered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mix_team_entry_id" TEXT,

    CONSTRAINT "tournament_player_entries_pkey" PRIMARY KEY ("tournament_id","user_id")
);

-- CreateTable
CREATE TABLE "tournament_groups" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "tournament_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_group_teams" (
    "group_id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,

    CONSTRAINT "tournament_group_teams_pkey" PRIMARY KEY ("group_id","entry_id")
);

-- CreateTable
CREATE TABLE "tournament_results" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "placement" INTEGER NOT NULL,
    "prize_tier_id" TEXT,
    "points" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournament_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "stage" "match_stage" NOT NULL,
    "group_id" TEXT,
    "round" "bracket_round",
    "bracket_side" "bracket_side",
    "match_number" INTEGER NOT NULL,
    "team1_entry_id" TEXT,
    "team2_entry_id" TEXT,
    "team1_score" INTEGER NOT NULL DEFAULT 0,
    "team2_score" INTEGER NOT NULL DEFAULT 0,
    "winner_entry_id" TEXT,
    "status" "match_status" NOT NULL DEFAULT 'SCHEDULED',
    "wo" BOOLEAN NOT NULL DEFAULT false,
    "is_bye" BOOLEAN NOT NULL DEFAULT false,
    "scheduled_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "stream_url" TEXT,
    "format" "match_format" NOT NULL,
    "server" TEXT,
    "next_match_id" TEXT,
    "next_match_slot" "match_slot",
    "loser_next_match_id" TEXT,
    "loser_next_match_slot" "match_slot",
    "admin_called_at" TIMESTAMPTZ(3),
    "admin_called_by_id" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_maps" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "map_id" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "status" "match_map_status" NOT NULL DEFAULT 'AVAILABLE',
    "team1_score" INTEGER,
    "team2_score" INTEGER,

    CONSTRAINT "match_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_evidence" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "image_url" TEXT NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "uploaded_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_chat_messages" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "user_id" TEXT,
    "text" TEXT NOT NULL,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "friendships" (
    "user_a_id" TEXT NOT NULL,
    "user_b_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friendships_pkey" PRIMARY KEY ("user_a_id","user_b_id")
);

-- CreateTable
CREATE TABLE "friend_requests" (
    "id" TEXT NOT NULL,
    "from_id" TEXT NOT NULL,
    "to_id" TEXT NOT NULL,
    "status" "request_status" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMPTZ(3),

    CONSTRAINT "friend_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "direct_key" TEXT,
    "last_message_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_participants" (
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "last_read_at" TIMESTAMPTZ(3),
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_participants_pkey" PRIMARY KEY ("conversation_id","user_id")
);

-- CreateTable
CREATE TABLE "direct_messages" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "direct_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "link_previews" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "provider" "feed_link_provider" NOT NULL,
    "kind" "feed_link_kind" NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "thumbnail_url" TEXT,
    "embed_url" TEXT,
    "vertical" BOOLEAN NOT NULL DEFAULT false,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "link_previews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_posts" (
    "id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "link_preview_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "feed_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_post_images" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "feed_post_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_polls" (
    "post_id" TEXT NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "feed_polls_pkey" PRIMARY KEY ("post_id")
);

-- CreateTable
CREATE TABLE "feed_poll_options" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "order" INTEGER NOT NULL,

    CONSTRAINT "feed_poll_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_poll_votes" (
    "post_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "option_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_poll_votes_pkey" PRIMARY KEY ("post_id","user_id")
);

-- CreateTable
CREATE TABLE "feed_post_likes" (
    "post_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_post_likes_pkey" PRIMARY KEY ("post_id","user_id")
);

-- CreateTable
CREATE TABLE "feed_comments" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "parent_id" TEXT,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_comment_likes" (
    "comment_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comment_likes_pkey" PRIMARY KEY ("comment_id","user_id")
);

-- CreateTable
CREATE TABLE "player_reports" (
    "id" TEXT NOT NULL,
    "reporter_id" TEXT NOT NULL,
    "reported_id" TEXT NOT NULL,
    "reason" "report_reason" NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "evidence_url" TEXT,
    "status" "report_status" NOT NULL DEFAULT 'pending',
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMPTZ(3),
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "player_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "notification_type" NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uploads" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" "upload_kind" NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_nickname_key" ON "users"("nickname");

-- CreateIndex
CREATE UNIQUE INDEX "users_custom_url_key" ON "users"("custom_url");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_user_type_idx" ON "users"("user_type");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refresh_token_hash_key" ON "sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "teams_tag_active_key" ON "teams"("tag") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "teams_name_active_key" ON "teams"("name") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "teams_captain_active_key" ON "teams"("captain_id") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "team_memberships_team_id_left_at_idx" ON "team_memberships"("team_id", "left_at");

-- CreateIndex
CREATE UNIQUE INDEX "team_memberships_one_active_team_per_user" ON "team_memberships"("user_id") WHERE (left_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "team_memberships_one_captain_per_team" ON "team_memberships"("team_id") WHERE (left_at IS NULL AND role = 'CAPITAO');

-- CreateIndex
CREATE INDEX "team_invites_user_id_status_idx" ON "team_invites"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "team_invites_one_pending_key" ON "team_invites"("team_id", "user_id") WHERE (status = 'PENDING');

-- CreateIndex
CREATE INDEX "team_join_requests_team_id_status_idx" ON "team_join_requests"("team_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "team_join_requests_one_pending_key" ON "team_join_requests"("team_id", "user_id") WHERE (status = 'PENDING');

-- CreateIndex
CREATE UNIQUE INDEX "game_maps_name_key_key" ON "game_maps"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "tournaments_champion_entry_id_key" ON "tournaments"("champion_entry_id");

-- CreateIndex
CREATE INDEX "tournaments_status_start_date_idx" ON "tournaments"("status", "start_date");

-- CreateIndex
CREATE INDEX "tournaments_start_date_idx" ON "tournaments"("start_date");

-- CreateIndex
CREATE INDEX "tournament_prize_tiers_tournament_id_from_place_idx" ON "tournament_prize_tiers"("tournament_id", "from_place");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_rule_topics_tournament_id_order_key" ON "tournament_rule_topics"("tournament_id", "order");

-- CreateIndex
CREATE INDEX "tournament_maps_map_id_idx" ON "tournament_maps"("map_id");

-- CreateIndex
CREATE INDEX "tournament_team_entries_tournament_id_confirmed_idx" ON "tournament_team_entries"("tournament_id", "confirmed");

-- CreateIndex
CREATE INDEX "tournament_team_entries_team_id_idx" ON "tournament_team_entries"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_team_entries_id_tournament_id_key" ON "tournament_team_entries"("id", "tournament_id");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_team_entries_tournament_id_team_id_key" ON "tournament_team_entries"("tournament_id", "team_id");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_entry_players_tournament_id_user_id_key" ON "tournament_entry_players"("tournament_id", "user_id");

-- CreateIndex
CREATE INDEX "tournament_player_entries_mix_team_entry_id_idx" ON "tournament_player_entries"("mix_team_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_groups_tournament_id_name_key" ON "tournament_groups"("tournament_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_groups_tournament_id_order_key" ON "tournament_groups"("tournament_id", "order");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_group_teams_entry_id_key" ON "tournament_group_teams"("entry_id");

-- CreateIndex
CREATE INDEX "tournament_results_tournament_id_placement_idx" ON "tournament_results"("tournament_id", "placement");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_results_entry_id_tournament_id_key" ON "tournament_results"("entry_id", "tournament_id");

-- CreateIndex
CREATE INDEX "matches_tournament_id_stage_round_idx" ON "matches"("tournament_id", "stage", "round");

-- CreateIndex
CREATE INDEX "matches_tournament_id_status_idx" ON "matches"("tournament_id", "status");

-- CreateIndex
CREATE INDEX "matches_group_id_idx" ON "matches"("group_id");

-- CreateIndex
CREATE INDEX "matches_team1_entry_id_idx" ON "matches"("team1_entry_id");

-- CreateIndex
CREATE INDEX "matches_team2_entry_id_idx" ON "matches"("team2_entry_id");

-- CreateIndex
CREATE INDEX "matches_status_scheduled_at_idx" ON "matches"("status", "scheduled_at");

-- CreateIndex
CREATE UNIQUE INDEX "matches_tournament_id_match_number_key" ON "matches"("tournament_id", "match_number");

-- CreateIndex
CREATE INDEX "match_maps_map_id_idx" ON "match_maps"("map_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_maps_match_id_map_id_key" ON "match_maps"("match_id", "map_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_maps_match_id_order_key" ON "match_maps"("match_id", "order");

-- CreateIndex
CREATE INDEX "match_evidence_match_id_created_at_idx" ON "match_evidence"("match_id", "created_at");

-- CreateIndex
CREATE INDEX "match_chat_messages_match_id_created_at_idx" ON "match_chat_messages"("match_id", "created_at");

-- CreateIndex
CREATE INDEX "friendships_user_b_id_idx" ON "friendships"("user_b_id");

-- CreateIndex
CREATE INDEX "friend_requests_to_id_status_idx" ON "friend_requests"("to_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "friend_requests_one_pending_key" ON "friend_requests"("from_id", "to_id") WHERE (status = 'PENDING');

-- CreateIndex
CREATE UNIQUE INDEX "conversations_direct_key_key" ON "conversations"("direct_key");

-- CreateIndex
CREATE INDEX "conversation_participants_user_id_idx" ON "conversation_participants"("user_id");

-- CreateIndex
CREATE INDEX "direct_messages_conversation_id_created_at_id_idx" ON "direct_messages"("conversation_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "link_previews_url_key" ON "link_previews"("url");

-- CreateIndex
CREATE INDEX "feed_posts_timeline_idx" ON "feed_posts"("created_at" DESC, "id" DESC) WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "feed_posts_author_id_created_at_idx" ON "feed_posts"("author_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "feed_post_images_post_id_order_key" ON "feed_post_images"("post_id", "order");

-- CreateIndex
CREATE UNIQUE INDEX "feed_poll_options_id_post_id_key" ON "feed_poll_options"("id", "post_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_poll_options_post_id_order_key" ON "feed_poll_options"("post_id", "order");

-- CreateIndex
CREATE INDEX "feed_poll_votes_option_id_idx" ON "feed_poll_votes"("option_id");

-- CreateIndex
CREATE INDEX "feed_post_likes_user_id_idx" ON "feed_post_likes"("user_id");

-- CreateIndex
CREATE INDEX "feed_comments_post_id_created_at_idx" ON "feed_comments"("post_id", "created_at");

-- CreateIndex
CREATE INDEX "feed_comments_parent_id_idx" ON "feed_comments"("parent_id");

-- CreateIndex
CREATE INDEX "feed_comment_likes_user_id_idx" ON "feed_comment_likes"("user_id");

-- CreateIndex
CREATE INDEX "player_reports_status_created_at_idx" ON "player_reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "player_reports_reported_id_idx" ON "player_reports"("reported_id");

-- CreateIndex
CREATE UNIQUE INDEX "player_reports_one_pending_key" ON "player_reports"("reporter_id", "reported_id") WHERE (status = 'pending');

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_unread_idx" ON "notifications"("user_id") WHERE (read_at IS NULL);

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "uploads_key_key" ON "uploads"("key");

-- CreateIndex
CREATE INDEX "uploads_owner_id_created_at_idx" ON "uploads"("owner_id", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_join_requests" ADD CONSTRAINT "team_join_requests_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_join_requests" ADD CONSTRAINT "team_join_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_champion_entry_id_fkey" FOREIGN KEY ("champion_entry_id") REFERENCES "tournament_team_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_prize_tiers" ADD CONSTRAINT "tournament_prize_tiers_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_rule_topics" ADD CONSTRAINT "tournament_rule_topics_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_maps" ADD CONSTRAINT "tournament_maps_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_maps" ADD CONSTRAINT "tournament_maps_map_id_fkey" FOREIGN KEY ("map_id") REFERENCES "game_maps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_team_entries" ADD CONSTRAINT "tournament_team_entries_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_team_entries" ADD CONSTRAINT "tournament_team_entries_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_entry_players" ADD CONSTRAINT "tournament_entry_players_entry_id_tournament_id_fkey" FOREIGN KEY ("entry_id", "tournament_id") REFERENCES "tournament_team_entries"("id", "tournament_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_entry_players" ADD CONSTRAINT "tournament_entry_players_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_player_entries" ADD CONSTRAINT "tournament_player_entries_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_player_entries" ADD CONSTRAINT "tournament_player_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_player_entries" ADD CONSTRAINT "tournament_player_entries_mix_team_entry_id_fkey" FOREIGN KEY ("mix_team_entry_id") REFERENCES "tournament_team_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_groups" ADD CONSTRAINT "tournament_groups_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_group_teams" ADD CONSTRAINT "tournament_group_teams_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "tournament_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_group_teams" ADD CONSTRAINT "tournament_group_teams_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "tournament_team_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_entry_id_tournament_id_fkey" FOREIGN KEY ("entry_id", "tournament_id") REFERENCES "tournament_team_entries"("id", "tournament_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_prize_tier_id_fkey" FOREIGN KEY ("prize_tier_id") REFERENCES "tournament_prize_tiers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "tournament_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_team1_entry_id_fkey" FOREIGN KEY ("team1_entry_id") REFERENCES "tournament_team_entries"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_team2_entry_id_fkey" FOREIGN KEY ("team2_entry_id") REFERENCES "tournament_team_entries"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_winner_entry_id_fkey" FOREIGN KEY ("winner_entry_id") REFERENCES "tournament_team_entries"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_next_match_id_fkey" FOREIGN KEY ("next_match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_loser_next_match_id_fkey" FOREIGN KEY ("loser_next_match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_admin_called_by_id_fkey" FOREIGN KEY ("admin_called_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_maps" ADD CONSTRAINT "match_maps_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_maps" ADD CONSTRAINT "match_maps_map_id_fkey" FOREIGN KEY ("map_id") REFERENCES "game_maps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_evidence" ADD CONSTRAINT "match_evidence_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_evidence" ADD CONSTRAINT "match_evidence_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_chat_messages" ADD CONSTRAINT "match_chat_messages_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_chat_messages" ADD CONSTRAINT "match_chat_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_a_id_fkey" FOREIGN KEY ("user_a_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_user_b_id_fkey" FOREIGN KEY ("user_b_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_from_id_fkey" FOREIGN KEY ("from_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_to_id_fkey" FOREIGN KEY ("to_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_participants" ADD CONSTRAINT "conversation_participants_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_participants" ADD CONSTRAINT "conversation_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_link_preview_id_fkey" FOREIGN KEY ("link_preview_id") REFERENCES "link_previews"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_post_images" ADD CONSTRAINT "feed_post_images_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_polls" ADD CONSTRAINT "feed_polls_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_poll_options" ADD CONSTRAINT "feed_poll_options_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_polls"("post_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_poll_votes" ADD CONSTRAINT "feed_poll_votes_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_polls"("post_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_poll_votes" ADD CONSTRAINT "feed_poll_votes_option_id_post_id_fkey" FOREIGN KEY ("option_id", "post_id") REFERENCES "feed_poll_options"("id", "post_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_poll_votes" ADD CONSTRAINT "feed_poll_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_post_likes" ADD CONSTRAINT "feed_post_likes_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_post_likes" ADD CONSTRAINT "feed_post_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comment_likes" ADD CONSTRAINT "feed_comment_likes_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "feed_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comment_likes" ADD CONSTRAINT "feed_comment_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_reports" ADD CONSTRAINT "player_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_reports" ADD CONSTRAINT "player_reports_reported_id_fkey" FOREIGN KEY ("reported_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_reports" ADD CONSTRAINT "player_reports_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================================
-- CHECK constraints (não expressáveis no schema.prisma; o Prisma não as remove em
-- migrations futuras). Ao mudar uma regra destas, crie uma migration com --create-only.
-- =====================================================================================

ALTER TABLE "users" ADD CONSTRAINT "users_social_links_object_check"
  CHECK (social_links IS NULL OR jsonb_typeof(social_links) = 'object');

ALTER TABLE "teams" ADD CONSTRAINT "teams_social_links_object_check"
  CHECK (social_links IS NULL OR jsonb_typeof(social_links) = 'object');
ALTER TABLE "teams" ADD CONSTRAINT "teams_max_members_check"
  CHECK (max_members > 0);

ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_left_after_joined_check"
  CHECK (left_at IS NULL OR left_at >= joined_at);

ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_not_self_check"
  CHECK (user_id <> invited_by_id);

ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_dates_check"
  CHECK (end_date >= start_date);
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_max_teams_check"
  CHECK (max_teams >= 2);
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_max_players_check"
  CHECK (max_players IS NULL OR max_players > 0);
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_group_count_check"
  CHECK (group_count IS NULL OR group_count BETWEEN 2 AND 8);
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_qualify_per_group_check"
  CHECK (qualify_per_group IS NULL OR qualify_per_group >= 1);

ALTER TABLE "tournament_prize_tiers" ADD CONSTRAINT "tournament_prize_tiers_places_check"
  CHECK (
    from_place >= 1
    AND ((type = 'single' AND to_place = from_place) OR (type = 'range' AND to_place > from_place))
  );
ALTER TABLE "tournament_prize_tiers" ADD CONSTRAINT "tournament_prize_tiers_points_check"
  CHECK (points >= 0);

ALTER TABLE "tournament_team_entries" ADD CONSTRAINT "tournament_team_entries_mix_check"
  CHECK (is_mix_team = (team_id IS NULL));
ALTER TABLE "tournament_team_entries" ADD CONSTRAINT "tournament_team_entries_seed_check"
  CHECK (seed IS NULL OR seed >= 1);

ALTER TABLE "tournament_results" ADD CONSTRAINT "tournament_results_values_check"
  CHECK (placement >= 1 AND points >= 0);

ALTER TABLE "matches" ADD CONSTRAINT "matches_stage_check"
  CHECK (
    (stage = 'GROUP' AND group_id IS NOT NULL AND round IS NULL AND bracket_side IS NULL)
    OR (stage = 'BRACKET' AND group_id IS NULL AND round IS NOT NULL AND bracket_side IS NOT NULL)
  );
ALTER TABLE "matches" ADD CONSTRAINT "matches_distinct_teams_check"
  CHECK (team1_entry_id IS NULL OR team2_entry_id IS NULL OR team1_entry_id <> team2_entry_id);
ALTER TABLE "matches" ADD CONSTRAINT "matches_winner_is_participant_check"
  CHECK (winner_entry_id IS NULL OR winner_entry_id = team1_entry_id OR winner_entry_id = team2_entry_id);
ALTER TABLE "matches" ADD CONSTRAINT "matches_completed_has_winner_check"
  CHECK (status <> 'COMPLETED' OR winner_entry_id IS NOT NULL OR stage = 'GROUP' OR is_bye);
ALTER TABLE "matches" ADD CONSTRAINT "matches_wo_completed_check"
  CHECK (NOT wo OR status = 'COMPLETED');
ALTER TABLE "matches" ADD CONSTRAINT "matches_scores_check"
  CHECK (team1_score >= 0 AND team2_score >= 0);
ALTER TABLE "matches" ADD CONSTRAINT "matches_next_slot_check"
  CHECK ((next_match_id IS NULL) = (next_match_slot IS NULL) AND next_match_id <> id);
ALTER TABLE "matches" ADD CONSTRAINT "matches_loser_next_slot_check"
  CHECK ((loser_next_match_id IS NULL) = (loser_next_match_slot IS NULL) AND loser_next_match_id <> id);

ALTER TABLE "match_maps" ADD CONSTRAINT "match_maps_scores_check"
  CHECK ((team1_score IS NULL OR team1_score >= 0) AND (team2_score IS NULL OR team2_score >= 0));

ALTER TABLE "match_chat_messages" ADD CONSTRAINT "match_chat_messages_system_check"
  CHECK (system = (user_id IS NULL));

ALTER TABLE "friendships" ADD CONSTRAINT "friendships_ordered_pair_check"
  CHECK (user_a_id < user_b_id);

ALTER TABLE "friend_requests" ADD CONSTRAINT "friend_requests_not_self_check"
  CHECK (from_id <> to_id);

ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_text_check"
  CHECK (char_length(text) >= 1);

-- Limites do FeedContext do frontend: texto <= 1000, comentário <= 500, até 4 imagens,
-- enquete com até 4 opções de até 40 caracteres.
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_text_check"
  CHECK (char_length(text) <= 1000);
ALTER TABLE "feed_post_images" ADD CONSTRAINT "feed_post_images_order_check"
  CHECK ("order" BETWEEN 0 AND 3);
ALTER TABLE "feed_poll_options" ADD CONSTRAINT "feed_poll_options_check"
  CHECK ("order" BETWEEN 0 AND 3 AND char_length(text) BETWEEN 1 AND 40);
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_text_check"
  CHECK (char_length(text) BETWEEN 1 AND 500);

ALTER TABLE "player_reports" ADD CONSTRAINT "player_reports_not_self_check"
  CHECK (reporter_id <> reported_id);

ALTER TABLE "uploads" ADD CONSTRAINT "uploads_size_check"
  CHECK (size > 0);