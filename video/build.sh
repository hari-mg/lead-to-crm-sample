#!/bin/sh
# Builds video/mkvideo from video/mkvideo.m. The newest SDK on this Mac is newer than its linker, so the 26.5 SDK is named (the same fault as the Swift lesson in CLAUDE.md).
set -e
cd "$(dirname "$0")"
SDK="${MKVIDEO_SDK:-/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk}"
clang -isysroot "$SDK" -fobjc-arc -Wno-deprecated-declarations -framework AVFoundation -framework CoreMedia -framework CoreVideo -framework CoreGraphics -framework CoreText -framework ImageIO -framework Foundation mkvideo.m -o mkvideo
echo "built video/mkvideo"
