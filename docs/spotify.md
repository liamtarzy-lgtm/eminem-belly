# Spotify on SongRanker

## Available without an API connection

Ranked and saved song rows open a Spotify search for the song and artist. Apple Music opens a known track directly or searches by name. On a ranked, saved or shared list, **Export to Spotify** lets the listener copy songs in order and paste them into [Tune My Music](https://www.tunemymusic.com/transfer/freetext-to-spotify). SongRanker sends no list or account data to that site. Review the matches there before transferring. [Apple Music](apple-music.md) keeps its existing direct connection and has its own text fallback.

## Direct linking is opt-in

The direct connection is disabled until all server settings below are present. It supports rearranging songs from a Spotify playlist in this browser and creating a new private playlist. **Export to Spotify** on your own list checks songs in the displayed order, shows missed matches, and waits for **Create private playlist**. Export from another person's shared page uses the text transfer. No changes are made to the original playlist.

Check the proposed deployment with Spotify before enabling it. The [access tiers](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) limit Personal use to the Premium owner and up to five invited listeners for noncommercial projects. Public access requires a verified registered business and integration approval. Spotify [removed the old 250,000 monthly user minimum](https://developer.spotify.com/blog/2026-12-08-updates-to-spotify-for-developers).

The [developer policy, section III](https://developer.spotify.com/policy) restricts games, combining content from other services and analysis of Spotify content. The Spotify page handles playlist metadata separately from music playback, games, public rankings and taste cards. That separation does not establish eligibility. Include the site's other features and the proposed playlist workflow in the review.

## Configuration

Register the [exact callback](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri) in the Spotify developer dashboard. Configure these variables on the server only. Restart the app after changing them.

| Variable | Value |
| --- | --- |
| `SPOTIFY_CLIENT_ID` | Spotify application client ID |
| `SPOTIFY_REDIRECT_URI` | `https://songranker.com/api/spotify/callback` or the exact local callback, e.g. `http://127.0.0.1:3000/api/spotify/callback` |
| `SPOTIFY_ACCOUNT_IDS` | Comma-separated SongRanker user IDs. Add testers to Spotify’s own access list separately. Reserve `*` for an approved public integration. |
| `AUTH_SECRET` | Existing Auth.js secret for this deployment |

Use the same origin for signing in and connecting. Local testing needs a numeric loopback address and the corresponding Google sign-in redirect. [Authorization code with PKCE](https://developer.spotify.com/personal/documentation/web-api/concepts/authorization-code-pkce-flow) requires no Spotify client secret. The export asks for `playlist-modify-private`. Opening the library also requests `playlist-read-private`.

SongRanker uses an encrypted, HTTP-only cookie tied to the signed-in viewer for up to an hour. It discards refresh tokens. Only ordered track IDs are saved in the browser for a playlist, scoped by SongRanker account and playlist. **Disconnect Spotify** clears the connection and the current account’s local Spotify orders. After expiry use **Clear local Spotify orders** under **How your Spotify data is used**. Access can also be [revoked at Spotify](https://www.spotify.com/account/apps/).

## Verification

1. Run `npm test` and `npm run build`. Automated tests use fake accounts and mocked responses. No schema migration is needed.
2. Check that guests and unlisted accounts cannot open the direct connection. With an authorized tester, cancel consent, then reconnect. Verify that the browser returns to the intended list without a code in the URL.
3. On the rank page open **Spotify**, choose a playlist, and drag or enter a new position. Reload and reopen it on this device. Check the original in Spotify. Some playlists, including Spotify editorial playlists, [are unavailable through the API](https://developer.spotify.com/personal/documentation/web-api/reference/get-playlists-items).
4. Export a short selection from **Your list**. Check the order and skipped songs before explicitly approving creation. Confirm the new playlist is private. If a write is interrupted, check Spotify before retrying.
5. Disconnect and confirm the previous connection cannot write from another tab.

The white logo in `public/spotify-logo.svg` comes from [Spotify’s official logo kit](https://developer.spotify.com/images/guidelines/design/2024-spotify-full-logo.zip). Follow the [branding guidelines](https://developer.spotify.com/personal/documentation/design) for attribution.
