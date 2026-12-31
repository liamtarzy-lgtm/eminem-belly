# Apple Music for SongRanker

SongRanker uses [MusicKit on the web](https://developer.apple.com/musickit/) for listener authorization. A signed-in listener can open Apple Music from the rank page to browse Replay artists, playlists and songs. They can also create a private playlist from a ranked, saved, or shared song list. Preview builds and local copies without credentials hide the controls.

## Ranking an existing playlist

Connect the same Apple Music library on each device and sign in to the same SongRanker account. Open **Playlists** and choose the playlist. Saved rankings appear first among loaded playlists. A comparison resumes with the same pair and previous choices, even if Apple has reordered tracks. A change that removes a required song can invalidate an unfinished comparison. Completed tracks that remain in the playlist keep their order.

Progress is private. SongRanker stores the playlist ID, ordered track IDs, ties, comparison steps and a version number for each account and playlist. Apple credentials, playlist names and artwork stay out of these records. Ranking doesn't edit the playlist or contribute to other rankings or taste cards.

After ranking at least two songs, drag a ranked track or tap its handle to choose a position. Clear any search filter first. Moving a track out of a tie keeps the remaining tracks together. **Undo** restores the previous order.

Opening an older browser-only ranking on its original device imports it into an empty account slot. Pending saves can retry when the listener returns. Two conflicting versions require a choice before one replaces the other.

For existing databases run `node --import tsx scripts/migrate-apple-playlists.ts` with the target database environment. This creates the private progress table if needed. The first account lookup also handles a missing table. Run the script with `--env-file=.env.local` before the script path for local development.

## Playlist selection

Ranked lists suggest the top quarter, rounded to the nearest five, with a minimum of 10 and a maximum of 25. Lists under 10 songs and saved lists start with every song selected. Listeners can use a preset, enter any count up to the list size, or choose all. Shared top 10 previews offer those ten songs until the listener opens the full ranking.

Review checks only the selected songs in order. If a catalog ID and text search fail, SongRanker looks up the public Deezer track’s recording code (ISRC). The browser checks that code against Apple’s search results and, if necessary, [Apple’s catalog by ISRC](https://developer.apple.com/documentation/applemusicapi/get-multiple-catalog-songs-by-isrc). An exact code can resolve a duration discrepancy. Song title, version, artist and playback checks still apply.

The listener confirms the matched songs before SongRanker writes a playlist. The confirmation lists skipped songs by title and artist. Lower-ranked tracks never replace a missing song, and zero matches leave the library unchanged.

After Apple confirms creation, **Open in Apple Music** links to the playlist even if a later batch of songs fails. When Apple omits a URL, SongRanker uses the private library ID from the [creation response](https://developer.apple.com/documentation/applemusicapi/create-a-new-library-playlist) to open `https://music.apple.com/library/playlist/{id}`. The listener must use the same Apple Music account. If the playlist is still syncing, they can tap the link again without repeating the export.

## Production

The website uses [Vercel OIDC with a custom audience](https://vercel.com/docs/oidc/api) to call the separate `songranker-musickit` Vercel project. That project holds the MusicKit credentials. Its function verifies the production project identity, accepts only the two SongRanker origins, and issues one-hour developer tokens. Both the web client and the server catalog lookup use origin-bound tokens. The signer receives no listener identity, history, playlist, or Music User Token.

The application deploys from Git. The signing service in `services/music` has its own lockfile and deploys independently. Run `npm ci` and `npm test` in that directory. To update it, deploy only the reviewed service files to the linked `songranker-musickit` project with the Other framework preset and the `public` output directory. Verify the project owner and production alias first. If the app moves teams or changes its project name, update the verified issuer and subject and rerun the identity tests before switching over.

## Configuration

Use the SongRanker Media ID with MusicKit enabled and its associated Media Services key. See [Apple's setup guide](https://developer.apple.com/help/account/capabilities/create-a-media-identifier-and-private-key/) and [developer tokens](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens).

| Server variable | Value |
| --- | --- |
| `APPLE_MUSIC_TEAM_ID` | Apple Developer team ID |
| `APPLE_MUSIC_KEY_ID` | Media Services key ID |
| `APPLE_MUSIC_PRIVATE_KEY` | Complete private key PEM including both boundary lines. Actual line breaks and escaped newlines work. |
| `APPLE_MUSIC_PRIVATE_KEY_PATH` | Local alternative to the inline PEM. Absolute path to the private file outside the repository. Ignored on Vercel. |

For local development, use the path option in the ignored `.env.local` and restrict file access to the owner. Keep a private backup of the one-time download. For the signing service, configure the first three variables in [Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables) for Production only. Use the Secret type for the private key. Never put key material in source control, client variables, screenshots, or logs.

Deploy after configuring the variables. The token endpoint accepts the SongRanker production origins and local loopback during local testing. Its GET handler requires a signed-in viewer and returns an origin-bound token with private, uncached responses. Apple manages listener authorization in the browser. The normal list sharing rules apply to artist and All songs rankings.

## Release checks

1. Run `npm test` and `npm run build`. A HEAD request to the production token endpoint tests signing and returns only a status, 204 on success or 503 on failure. The check shares its result for up to one minute per instance. Anonymous GET requests to `/api/apple-music/token` should return 401 when enabled and 404 when disabled.
2. Sign in, choose **Apple Music**, and authorize a test listener. Confirm the [latest eligible Replay](https://developer.apple.com/documentation/applemusicapi/get-the-user%27s-replay-data) or the empty state. Choose a song and cancel the comparison to check that the filter stays in place. Verify a completed pick changes only the selected list.
3. On **Your list**, review a short playlist. Confirm order and unmatched songs before explicitly choosing **Create private playlist**. Verify it in [Apple Music](https://developer.apple.com/documentation/applemusicapi/create-a-new-library-playlist). Check the library before repeating an interrupted export to avoid duplicates.
4. Stop midway through a playlist comparison, wait for **Saved to SongRanker**, and finish it in another browser. Confirm the first device picks up the saved ranking after returning to Playlists.
5. Disconnect and confirm a different SongRanker viewer cannot reuse the first listener's Replay or playlist progress.
