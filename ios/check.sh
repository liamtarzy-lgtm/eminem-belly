#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p ios/build

plutil -lint ios/SongRanker.xcodeproj/project.pbxproj ios/SongRanker/Info.plist ios/SongRanker/PrivacyInfo.xcprivacy
xcrun --sdk macosx swiftc -swift-version 5 -warnings-as-errors \
    -module-cache-path ios/build/ModelCache \
    ios/SongRanker/{Ranking,Catalog}.swift ios/Verification/ModelTests.swift \
    -o ios/build/ModelTests
ios/build/ModelTests mobile/artists.json

args=(-project ios/SongRanker.xcodeproj -scheme SongRanker -derivedDataPath ios/build -quiet)
case "${1:-}" in
    --model) exit 0 ;;
    --device)
        xcodebuild "${args[@]}" -configuration Release -destination "generic/platform=iOS" CODE_SIGNING_ALLOWED=NO build
        ;;
    --ui)
        xcodebuild "${args[@]}" -configuration Debug -destination "platform=iOS Simulator,id=${2:?Supply an iPhone simulator UDID}" -parallel-testing-enabled NO test
        ;;
    "")
        xcodebuild "${args[@]}" -configuration Debug -destination "generic/platform=iOS Simulator" build
        ;;
    *) echo "Usage: $0 [--model | --device | --ui SIMULATOR_UDID]" >&2; exit 2 ;;
esac
