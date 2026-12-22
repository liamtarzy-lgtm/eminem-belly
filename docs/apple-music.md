# Apple Music for SongRanker

SongRanker uses [MusicKit on the web](https://developer.apple.com/musickit/) for listener authorization. A signed-in SongRanker account can open Replay from the rank page or create a private playlist from a ranked, saved, or shared song list. The controls stay hidden when server credentials are absent.

## Configuration

Use the SongRanker Media ID with MusicKit enabled and its associated Media Services key. See [Apple's setup guide](https://developer.apple.com/help/account/capabilities/create-a-media-identifier-and-private-key/) and [developer tokens](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens).

| Server variable | Value |
| --- | --- |
| `APPLE_MUSIC_TEAM_ID` | Apple Developer team ID |
| `APPLE_MUSIC_KEY_ID` | Media Services key ID |
| `APPLE_MUSIC_PRIVATE_KEY` | Complete private key PEM including both boundary lines. Actual line breaks and escaped newlines work. |
| `APPLE_MUSIC_PRIVATE_KEY_PATH` | Local alternative to the inline PEM. Absolute path to the private file outside the repository. Ignored on Vercel. |

For local development, use the path option in the ignored `.env.local` and restrict file access to the owner. Keep a private backup of the one-time download. For the production project, configure the first three variables in [Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables) for Production only. Use the Secret type for the private key. Never put key material in source control, client variables, screenshots, or logs.

Deploy after configuring the variables. No database migration is required. The token endpoint accepts the SongRanker production origins and local loopback during local testing. It requires a signed-in viewer and returns an origin-bound token with private, uncached responses. Apple manages listener authorization in the browser. SongRanker resolves only a selected Replay song against its catalog. The normal list sharing rules apply to completed rankings.

## Release checks

1. Run `npm test` and `npm run build`. Anonymous calls to `/api/apple-music/token` should return 401 when enabled and 404 when disabled.
2. Sign in, choose **Rank your Apple Music Replay**, and authorize a test listener. Confirm the [latest eligible Replay](https://developer.apple.com/documentation/applemusicapi/get-the-user%27s-replay-data) or the empty state. Choose a song and cancel the comparison to check that the filter stays in place. Verify a completed pick changes only the selected list.
3. On **Your list**, review a short playlist. Confirm order and unmatched songs before explicitly choosing **Create private playlist**. Verify it in [Apple Music](https://developer.apple.com/documentation/applemusicapi/create-a-new-library-playlist). Check the library before repeating an interrupted export to avoid duplicates.
4. Disconnect and confirm a different SongRanker viewer cannot reuse the first listener's Replay.
