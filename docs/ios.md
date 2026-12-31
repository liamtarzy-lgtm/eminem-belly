# SongRanker for iPhone

Open [SongRanker.xcodeproj](../ios/SongRanker.xcodeproj) with Xcode and run the SongRanker scheme on iOS 17 or later. The target uses automatic signing and the bundle ID `com.songranker.ios`. Build 0.1.0 (2) is for internal testing.

## Try account sync

1. Tap **Sign in** and use the Google account you use at [SongRanker](https://songranker.com). Check the email on the confirmation screen before connecting.
2. Open **My lists**, pick an artist and compare its ranking with the one on the website. Use **Keep ranking** to resume the same comparison. A tie, vote or undo updates the account on the server. Refresh the website to see the change.
3. Make a pick on the website. Pull down on the list on iPhone to refresh. If another device already answered a matchup, tap **Reload** to get the current question.
4. Open **All songs** to compare songs from different artist lists. These rankings are separate from the per-artist rankings. Sign out in **My lists** to remove account access on this phone.

Account lists require a connection. The app uses the same song lists, comparison history, artist selections and list visibility as the website. New lists follow the website's default audience. Review privacy settings on the website before adding picks. This build focuses on songs.

## Guest play

Guest lists stay on the device, including after sign-in. They remain accessible in **My lists** and never overwrite a website list. The 12 featured artists use [bundled metadata](../mobile/artists.json). Guest search and artwork use Deezer. Removing the app can erase local lists.

## Server and release checks

The app opens the website in an iOS authentication session. After account approval, the server returns a single-use code tied to a random verifier. The code expires after 90 seconds. The phone exchanges it for a 30-day session stored in the device Keychain. The server stores credential digests in `mobile_sessions`, created on first approval. Online sign-out revokes the session. Offline sign-out removes local access immediately and the server session expires on schedule.

The production website must serve `/mobile/connect`, `/api/mobile/session` and `/api/mobile/rankings`. Run `npm test` and `npm run build` before deploying. The tests create disposable databases and check account isolation, code reuse, concurrent picks, undo and website changes. No database credentials belong in the iOS project.

Run `./ios/check.sh --model`, `./ios/check.sh --ui <simulator-UDID>` and `./ios/check.sh --device` for local checks. UI tests use isolated sample accounts. Archive the Release configuration for a generic iOS device, then select **TestFlight Internal Only** in Xcode Organizer. Before wider distribution, check real-device sign-in, offline guest play, catalog and image rights, and the app's privacy disclosures.
