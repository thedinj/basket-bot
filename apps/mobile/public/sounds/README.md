# Sound Effects Directory

Place sound effect files in this directory for use with overlay animations.

## Expected Files

One file per munition, named after its CSS class. Each is timed to its animation from the first
frame and rendered from the raw clips in `scripts/strike-sounds/` by `scripts/render-strike-sounds.py`, which holds the timings.

## File Format

Supported formats: MP3, WAV, OGG
Recommended: MP3 (best compatibility across platforms)

## Usage

Sound files are referenced in the animation effects library (`src/animations/effects.ts`) with
paths like `/sounds/filename.mp3`, and are fetched and decoded ahead of use by
`src/animations/strikeAudio.ts`. A missing file is not fatal: playback rejects, the hook warns
and falls back to haptics, and the visual still plays.
