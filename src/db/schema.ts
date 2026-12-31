import {
  check,
  foreignKey,
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import type { PlaylistProgress } from "../lib/apple/playlist-ranking";
import type { MatchupItem } from "../lib/matchups/types";

// ─── Auth.js tables (Drizzle adapter shape) ────────────────────────────
export const users = sqliteTable("users", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: integer("emailVerified", { mode: "timestamp_ms" }),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

export const activityDays = sqliteTable(
  "activity_days",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
    action: text("action").notNull(),
    kind: text("kind").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day, t.action, t.kind] })],
);

export const accounts = sqliteTable(
  "accounts",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

// Short-lived codes become separate, revocable mobile sessions in place.
// A null challenge denotes a redeemed session. Store only credential hashes.
export const mobileSessions = sqliteTable(
  "mobile_sessions",
  {
    digest: text("digest").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    challenge: text("challenge"),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("mobile_sessions_expiry_idx").on(t.expiresAt)],
);

// ─── App tables ────────────────────────────────────────────────────────

// Private Apple Music comparisons never participate in public list queries.
export const applePlaylistProgress = sqliteTable(
  "apple_playlist_progress",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    playlistId: text("playlist_id").notNull(),
    version: integer("version").notNull(),
    progress: text("progress", { mode: "json" }).$type<PlaylistProgress>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.playlistId] })],
);

// Opt-in profile fields stay separate from the Google sign-in identity.
export const userProfiles = sqliteTable("user_profiles", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  bio: text("bio").notNull().default(""),
  avatar: text("avatar").notNull().default("google"),
  photo: text("photo"),
  shareToken: text("share_token").unique(),
});

// One setting per profile or list. A missing setting is public for new
// accounts and lists. migrate-visibility preserves pre-existing audiences.
export const rankingVisibility = sqliteTable(
  "ranking_visibility",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    audience: text("audience", { enum: ["public", "private", "unlisted"] }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.scope] }),
    check("valid_audience", sql`${t.audience} IN ('public', 'private', 'unlisted')`),
  ],
);

export const friendInvites = sqliteTable(
  "friend_invites",
  {
    // SHA-256 digest. Only the sender gets the actual invitation token.
    id: text("id").primaryKey(),
    suffix: text("suffix").notNull(),
    senderId: text("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listKey: text("list_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    expiresAt: integer("expires_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch() + 604800)`),
    // The first browser reserves the invitation, even before signing in.
    openerHash: text("opener_hash"),
    recipientId: text("recipient_id"),
    usedAt: integer("used_at", { mode: "timestamp" }),
  },
  (t) => [index("friend_invites_sender_idx").on(t.senderId, t.usedAt, t.expiresAt)],
);

// One row for both directions. Keep the original list handy for the recipient.
export const friendships = sqliteTable(
  "friendships",
  {
    userA: text("user_a")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userB: text("user_b")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    senderId: text("sender_id").notNull(),
    listKey: text("list_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    primaryKey({ columns: [t.userA, t.userB] }),
    check("friendships_ordered", sql`${t.userA} < ${t.userB}`),
    check("friendships_sender", sql`${t.senderId} IN (${t.userA}, ${t.userB})`),
    index("friendships_user_b_idx").on(t.userB),
  ],
);

// One pending request per pair, with a fresh ID on every new request so a
// stale accept or cancel can't act on a replacement.
export const friendRequests = sqliteTable(
  "friend_requests",
  {
    id: text("id").primaryKey(),
    userA: text("user_a")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userB: text("user_b")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    senderId: text("sender_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    uniqueIndex("friend_requests_pair_uq").on(t.userA, t.userB),
    index("friend_requests_user_b_idx").on(t.userB),
    check("friend_requests_ordered", sql`${t.userA} < ${t.userB}`),
    check("friend_requests_sender", sql`${t.senderId} IN (${t.userA}, ${t.userB})`),
  ],
);

// Snapshot the two public cards. A share outlives the comparison session,
// and an unplaced book or show might never get a permanent catalog row.
export const matchups = sqliteTable(
  "matchups",
  {
    token: text("token").primaryKey(),
    senderId: text("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["songs", "movies", "shows", "books"] }).notNull(),
    items: text("items", { mode: "json" }).$type<[MatchupItem, MatchupItem]>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
  },
  (t) => [index("matchups_sender_idx").on(t.senderId, t.token)],
);

// Each answer is also the sender's notification. Retrying a submission
// cannot create a second alert or change an answer the sender already saw.
export const matchupAnswers = sqliteTable(
  "matchup_answers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    token: text("token").notNull().references(() => matchups.token, { onDelete: "cascade" }),
    responderId: text("responder_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    choice: text("choice", { enum: ["left", "right", "tie"] }).notNull(),
    answeredAt: integer("answered_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
    readAt: integer("read_at", { mode: "timestamp" }),
  },
  (t) => [
    uniqueIndex("matchup_answers_once_uq").on(t.token, t.responderId),
    index("matchup_answers_inbox_idx").on(t.token, t.readAt),
    check("matchup_answers_choice", sql`${t.choice} IN ('left', 'right', 'tie')`),
  ],
);

export const viewedReplies = sqliteTable("viewed_replies", {
  answerId: integer("answer_id").primaryKey().references(() => matchupAnswers.id, { onDelete: "cascade" }),
});

// Only titles actually placed in a ranking have a catalog row. The external
// identifiers for movies and shows can overlap, so the kind is part of the key.
export const screenTitles = sqliteTable(
  "screen_titles",
  {
    kind: text("kind", { enum: ["shows", "movies", "books"] }).notNull(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    year: integer("year"),
    author: text("author"),
    poster: text("poster"),
    genres: text("genres", { mode: "json" }).$type<string[]>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.id] }),
    check("screen_titles_kind", sql`${t.kind} IN ('shows', 'movies', 'books')`),
  ],
);

// Genres filter one ordered list per person and kind.
export const screenRankings = sqliteTable(
  "screen_rankings",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["shows", "movies", "books"] }).notNull(),
    titleId: text("title_id").notNull(),
    position: integer("position").notNull(),
    // Adjacent members share a display rank and keep unique storage positions.
    tieGroup: text("tie_group"),
    // This is personal metadata. Never select it into public lists or the catalog.
    goodreadsRating: integer("goodreads_rating"),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.titleId] }),
    foreignKey({ columns: [t.kind, t.titleId], foreignColumns: [screenTitles.kind, screenTitles.id] }),
    check("ranked_stars", sql`${t.goodreadsRating} IS NULL OR (${t.kind} = 'books' AND ${t.goodreadsRating} BETWEEN 1 AND 5)`),
    uniqueIndex("screen_rankings_position_uq").on(t.userId, t.kind, t.position),
    index("screen_rankings_title_idx").on(t.kind, t.titleId),
  ],
);

// Unplaced items survive pauses without contributing to public rankings.
export const screenQueue = sqliteTable(
  "screen_queue",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["shows", "movies", "books"] }).notNull(),
    titleId: text("title_id").notNull(),
    goodreadsRating: integer("goodreads_rating"),
  },
  (t) => [
    foreignKey({ columns: [t.kind, t.titleId], foreignColumns: [screenTitles.kind, screenTitles.id] }),
    uniqueIndex("screen_queue_item_uq").on(t.userId, t.kind, t.titleId),
    index("screen_queue_title_idx").on(t.kind, t.titleId),
  ],
);

// Artists discovered through a public artist page or chosen for a ranking.
export const artists = sqliteTable("artists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deezerArtistId: integer("deezer_artist_id").notNull().unique(),
  name: text("name").notNull(),
  pictureUrl: text("picture_url"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
});

// Which artists a user has picked to rank (drives the list switcher).
export const userArtists = sqliteTable(
  "user_artists",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    artistId: integer("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.artistId] })],
);

export const songs = sqliteTable(
  "songs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    musicbrainzId: text("musicbrainz_id").unique(),
    title: text("title").notNull(),
    primaryArtist: text("primary_artist").notNull(),
    featuredArtists: text("featured_artists", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    album: text("album"),
    releaseDate: text("release_date"),
    artUrl: text("art_url"),
    previewUrl: text("preview_url"),
    deezerTrackId: integer("deezer_track_id"),
    appleMusicTrackId: integer("apple_music_track_id"),
    durationMs: integer("duration_ms"),
    // Manually-curated 2-second windows within the song's preview that
    // contain Eminem actually rapping. Used by the "Guess the Song" game
    // so we never play a hook, intro, skit, or instrumental snippet.
    // Each entry: { start, end } in seconds (relative to the preview).
    validatedRapSegments: text("validated_rap_segments", { mode: "json" })
      .$type<Array<{ start: number; end: number; confidence?: string }>>()
      .notNull()
      .default(sql`'[]'`),
    eminemRole: text("eminem_role", { enum: ["primary", "feature"] }).notNull(),
    // Set for songs in a hand-curated catalog (Eminem). Null for songs cached
    // on demand from Deezer when someone ranks them.
    catalogArtistId: integer("catalog_artist_id").references(() => artists.id),
  },
  (t) => [
    index("songs_title_idx").on(t.title),
    index("songs_eminem_role_idx").on(t.eminemRole),
  ],
);

export const rankings = sqliteTable(
  "rankings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    songId: integer("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    // Which list this ranking belongs to: "a:<artists.id>" or "all".
    listKey: text("list_key").notNull(),
    position: integer("position").notNull(),
    // Set to a sibling song id when the user marked them as "too tough" /
    // tied. Tie groups are derived transitively at read time.
    tiedWithSongId: integer("tied_with_song_id").references(() => songs.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [
    uniqueIndex("rankings_user_list_song_uq").on(t.userId, t.listKey, t.songId),
    uniqueIndex("rankings_user_list_position_uq").on(
      t.userId,
      t.listKey,
      t.position,
    ),
  ],
);

export const savedSongs = sqliteTable(
  "saved_songs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    songId: integer("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [uniqueIndex("saved_songs_user_song_uq").on(t.userId, t.songId)],
);

// One row per (song, album) appearance. A song that ships on multiple
// releases (e.g. Lose Yourself on 8 Mile + Curtain Call) gets one row per
// album, with `isPrimary=1` on the canonical/original album.
export const songAlbums = sqliteTable(
  "song_albums",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    songId: integer("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    albumName: text("album_name").notNull(),
    albumArtUrl: text("album_art_url"),
    albumReleaseDate: text("album_release_date"),
    isPrimary: integer("is_primary", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (t) => [
    uniqueIndex("song_albums_song_album_uq").on(t.songId, t.albumName),
    index("song_albums_album_idx").on(t.albumName),
  ],
);

export const comparisons = sqliteTable(
  "comparisons",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    winnerSongId: integer("winner_song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    loserSongId: integer("loser_song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    sessionId: integer("session_id").references(() => insertionSessions.id, {
      onDelete: "set null",
    }),
    listKey: text("list_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [index("comparisons_user_idx").on(t.userId)],
);

export const insertionSessions = sqliteTable(
  "insertion_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetSongId: integer("target_song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    listKey: text("list_key").notNull(),
    // Set when the list was empty: the first question compares two unranked
    // songs (target vs pair); the winner becomes #1, the loser #2.
    pairSongId: integer("pair_song_id").references(() => songs.id, {
      onDelete: "cascade",
    }),
    low: integer("low").notNull(),
    high: integer("high").notNull(),
    skippedOpponentIds: text("skipped_opponent_ids", { mode: "json" })
      .$type<number[]>()
      .notNull()
      .default(sql`'[]'`),
    status: text("status", { enum: ["active", "completed", "abandoned", "queued"] })
      .notNull()
      .default("active"),
    isRecompare: integer("is_recompare", { mode: "boolean" })
      .notNull()
      .default(false),
    questionsAsked: integer("questions_asked").notNull().default(0),
    maxQuestions: integer("max_questions").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    completedAt: integer("completed_at", { mode: "timestamp" }),
  },
  (t) => [
    index("insertion_sessions_user_status_idx").on(t.userId, t.status),
  ],
);

// Public song traits are shared across listeners. No user or ranking keys.
export const fanArtistCache = sqliteTable("fan_artist_cache", {
  artistId: integer("artist_id").notNull(),
  version: integer("version").notNull(),
  payload: text("payload"),
  leaseToken: text("lease_token"),
  retryAt: integer("retry_at").notNull().default(0),
}, t => [primaryKey({ columns: [t.artistId, t.version] })]);

export const fanDailyUsage = sqliteTable("fan_daily_usage", {
  day: text("day").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
});

export const screenTasteCache = sqliteTable("screen_taste_cache", {
  kind: text("kind").notNull(),
  itemId: text("item_id").notNull(),
  version: integer("version").notNull(),
  payload: text("payload"),
  leaseToken: text("lease_token"),
  retryAt: integer("retry_at").notNull().default(0),
}, t => [primaryKey({ columns: [t.kind, t.itemId, t.version] })]);

export const screenTasteUsage = sqliteTable("screen_taste_usage", {
  day: text("day").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
});

export type User = typeof users.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Song = typeof songs.$inferSelect;
export type NewSong = typeof songs.$inferInsert;
export type Ranking = typeof rankings.$inferSelect;
export type Comparison = typeof comparisons.$inferSelect;
export type InsertionSession = typeof insertionSessions.$inferSelect;
export type SavedSong = typeof savedSongs.$inferSelect;
export type SongAlbum = typeof songAlbums.$inferSelect;
export type Artist = typeof artists.$inferSelect;
