import XCTest

final class RankingSmoke: XCTestCase {
    @MainActor
    func testAccountAndLocalListsStaySeparate() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["RANKING_TEST_ID"] = UUID().uuidString
        app.launchEnvironment["RANKING_TEST_ACCOUNT"] = "1"
        app.launch()

        func tap(_ id: String) {
            let button = app.buttons[id]
            XCTAssertTrue(button.waitForExistence(timeout: 6), "Missing \(id)\n\(app.debugDescription)")
            button.tap()
        }
        func back() {
            app.navigationBars.buttons.element(boundBy: 0).tap()
        }

        tap("account")
        XCTAssertTrue(app.staticTexts["Taylor"].waitForExistence(timeout: 4))
        XCTAssertTrue(app.buttons["list-0"].exists)
        tap("list-13")
        XCTAssertTrue(app.staticTexts["2 songs ranked"].waitForExistence(timeout: 4))
        tap("rank-online")
        XCTAssertTrue(app.buttons["challenger"].waitForExistence(timeout: 4))
        XCTAssertEqual(app.buttons["challenger"].label, "Choose Stan")
        tap("challenger")
        XCTAssertTrue(app.staticTexts["3 songs ranked"].waitForExistence(timeout: 4))
        tap("undo-last")
        XCTAssertTrue(app.buttons["challenger"].waitForExistence(timeout: 4))
        tap("challenger")
        XCTAssertTrue(app.staticTexts["3 songs ranked"].waitForExistence(timeout: 4))
        back()
        XCTAssertTrue(app.buttons["rank-online"].waitForExistence(timeout: 4))
        XCTAssertTrue(app.staticTexts["3 songs ranked"].waitForExistence(timeout: 4))
        back()
        tap("sign-out")
        tap("Sign out")
        XCTAssertTrue(app.buttons["sign-in"].waitForExistence(timeout: 4))
        XCTAssertFalse(app.buttons["list-13"].exists)
        XCTAssertFalse(app.buttons["resume-13"].exists)
        tap("sign-in")
        XCTAssertTrue(app.buttons["Continue with Google"].waitForExistence(timeout: 4))
        tap("Cancel")
        XCTAssertTrue(app.buttons["sign-in"].exists)
    }

    @MainActor
    func testRoundAndResume() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["RANKING_TEST_ID"] = UUID().uuidString
        app.launch()

        func tap(_ id: String) {
            let button = app.buttons[id]
            XCTAssertTrue(button.waitForExistence(timeout: 6), "Missing \(id)\n\(app.debugDescription)")
            button.tap()
        }
        func capture(_ name: String) {
            let picture = XCTAttachment(screenshot: app.screenshot())
            picture.name = name
            picture.lifetime = .keepAlways
            add(picture)
        }

        XCTAssertTrue(app.buttons["artist-13"].waitForExistence(timeout: 8))
        capture("Pick an artist")
        tap("artist-13")
        XCTAssertTrue(app.buttons["challenger"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["undo"].isEnabled)
        XCTAssertTrue(app.staticTexts["0 of 10 ranked"].exists)
        capture("First comparison")
        tap("tie")
        XCTAssertTrue(app.buttons["opponent"].exists)
        tap("undo")
        tap("challenger")
        tap("standings")
        XCTAssertTrue(app.staticTexts["Your list so far"].waitForExistence(timeout: 4))
        tap("Done")
        app.terminate()
        app.launch()
        tap("resume-13")
        XCTAssertTrue(app.staticTexts["2 of 10 ranked"].waitForExistence(timeout: 5))
        // The second placed song is the midpoint. Losing to it appends the next song.
        tap("opponent")
        for _ in 0..<7 { tap("tie") }
        XCTAssertTrue(app.buttons["share"].waitForExistence(timeout: 4))
        capture("Ranking")
        app.swipeUp()
        tap("undo-last")
        tap("tie")
        XCTAssertTrue(app.buttons["share"].waitForExistence(timeout: 4))
        app.swipeUp()
        tap("Start over")
        tap("Clear and restart")
        XCTAssertTrue(app.buttons["challenger"].waitForExistence(timeout: 4))
        XCTAssertFalse(app.buttons["undo"].isEnabled)
    }
}
