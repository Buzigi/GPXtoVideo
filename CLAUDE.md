# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TrailReplay is a browser-based GPX trail visualization and video export application. The entire pipeline—GPX parsing, 3D map rendering, playback animation, and video export—runs client-side with no backend data storage. A production build powers [trailreplay.com](https://trailreplay.com).

## Commands

```bash
npm install          # Install dependencies
npm run dev          # Start dev server at http://localhost:3000 (auto-opens browser)
npm run build        # Production build to dist/ (also copies strava-callback.html)
npm run preview      # Preview production build
npm test             # Run Jest tests
```

## Architecture

### Entry Points
- `app.html` - Main editor/application page
- `index.html` - Landing page
- `src/index.js` - JavaScript entry point
- `src/core/TrailReplayApp.js` - Composition root that wires all controllers and state

### Controller Pattern
The app uses a controller-based architecture where each controller receives the main `TrailReplayApp` instance and manages a specific domain:

- **FileController** - GPX file ingestion, drag-and-drop, HEIC photo support
- **MapController** - MapLibre GL wrapper, delegates to `MapRenderer` and sub-controllers
- **PlaybackController** - Animation playback, scrubbing, speed control
- **JourneyController** - Multi-track journey building, segment reordering
- **StatsController** - Live/end stats display, kilometre splits
- **ExportController** - Image/data export
- **VideoExportController** - WebM/MP4 recording via MediaRecorder
- **AnnotationController** - Text/picture annotations on timeline
- **IconController** - Marker icon changes during playback
- **TimelineController** - Timeline UI for annotations and icon changes
- **ProgressController** - Progress bar interactions
- **URLController** - Strava/Wikiloc URL handling

### Map Layer (`src/map/`)
- `MapRenderer.js` - Core MapLibre GL setup, styles, terrain
- `CameraController.js` - Standard and follow-behind camera modes
- `FollowBehindCamera.js` - Cinematic terrain-aware camera
- `AnimationController.js` - Frame-by-frame trail animation
- `TrackManager.js` - Track line rendering, heart-rate coloring
- `TerrainController.js` - 3D terrain (Mapzen/OpenTopography)
- `ComparisonController.js` - Side-by-side GPX comparison mode

### Journey System (`src/journey/`)
Handles multi-segment journeys with transportation hops and custom routing:
- `JourneyBuilder.js` - Main orchestrator
- `JourneyCore.js` - Core data model
- `JourneyTiming.js` - Timing calculations
- `JourneyRouteManager.js` - OSRM/ORS/Mapbox routing integration
- `JourneySegmentsUI.js` / `JourneyTracksUI.js` - UI components

### Key Utilities
- `src/gpxParser.js` - GPX XML parsing
- `src/routingService.js` - Multi-provider routing (OSRM default, ORS/Mapbox optional)
- `src/translations.js` - i18n (English/Spanish)
- `src/utils/heartRateColors.js` - HR zone coloring

## Testing

Tests use Jest with jsdom environment. Test files are in `__tests__/` directories:
```bash
npm test                           # Run all tests
npm test -- --testPathPattern=MapRenderer  # Run specific test file
```

## Runtime State

The app exposes runtime state on `window.app` for debugging:
- `window.app.map.mapRenderer` - Direct MapLibre access
- `window.app.playback` - Playback controls
- `window.setTrackColors()` - Debug helper for track coloring
- `window.forceSyntheticTimeData()` - Debug helper for time data

## Project Conventions

1. **Dev server port**: Always run on port 3000
2. **Trail color**: Always use green for trail color
3. **Map size**: Always use mobile size for the map

## Key Patterns

1. **Zoom Nudge**: After loading GPX, call `renderer.scheduleZoomNudge()` to ensure MapLibre receives a synthetic wheel event that unlocks scroll controls.

2. **Heart Rate Mode**: Toggle recolors trail, completed path, and stats using adaptive HR zones. Colors auto-load from Strava exports.

3. **Terrain Guard**: The follow-behind camera includes terrain-aware guards to prevent the camera from diving into mountains.

4. **Client-Side Only**: All file processing, rendering, and video export happens in-browser. Network requests are only for map tiles and optional routing APIs.
