# Lehisha Player

Cross-platform React Native + Expo audio player for Lehisha encounters.

The app is designed to be opened via a URL containing a `code` parameter. It fetches the corresponding audio track from the Lehisha Studio backend and presents playback controls.

## How It Works

1. **URL Deep Link** - The app opens from a URL with a `code` query parameter
2. **API Call** - It calls the Studio API (`/api/play?code=...`) to get encounter metadata and the MP3 URL
3. **Audio Playback** - Displays a full-screen player with play/pause, seek forward/backward, and a progress bar

## Code Format

The `code` parameter uses the format: `{encounterId}_{partnerNumber}`

- `partnerNumber` is `1` or `2` (which partner's audio track to play)

Example: `abc123_1` plays Partner 1's track for encounter `abc123`.

## URL Schemes

| Platform | URL Format |
|----------|-----------|
| Custom scheme | `lehisha-player://?code=ENCOUNTER_ID_1` |
| Expo Go (local) | `exp://192.168.x.x:8081/--/?code=ENCOUNTER_ID_1` |
| Web (local) | `http://localhost:8081/?code=ENCOUNTER_ID_1` |

## Setup

### Prerequisites

- Node.js 18+
- Expo CLI (`npm install -g expo-cli`, or use `npx expo`)
- The Studio backend running locally on port 9002 (or deployed)

### Install Dependencies

```bash
cd player
npm install
```

### Configure API URL

Edit `App.tsx` and update `API_BASE_URL`:

- **Development**: Defaults to `http://localhost:9002` (iOS/web) or `http://10.0.2.2:9002` (Android emulator)
- **Production**: Replace with your deployed Studio URL

### Run

```bash
# Start Expo dev server
npm start

# Or target a specific platform
npm run ios
npm run android
npm run web
```

### Test with a Code

1. Make sure the Studio backend is running (`cd ../studio && npm run dev`)
2. Open in browser: `http://localhost:8081/?code=YOUR_ENCOUNTER_ID_1`
3. Or use Expo Go deep link: `exp://localhost:8081/--/?code=YOUR_ENCOUNTER_ID_1`

## Studio Backend API

The player relies on the Studio project's `/api/play` endpoint:

```
GET /api/play?code={encounterId}_{1|2}

Response:
{
  "title": "Encounter Title",
  "description": "Description...",
  "audioUrl": "https://firebasestorage.googleapis.com/...",
  "partner": 1,
  "duration": "15 min",
  "icon": "🔥",
  "image": ""
}
```

## Features

- Deep link / URL parameter handling
- Audio streaming from Firebase Storage
- Play / Pause / Seek (15s forward/backward)
- Progress bar with seek-to-position
- Background audio playback (iOS)
- Dark theme UI matching Studio branding
- Loading states and error handling with retry
- Cross-platform: iOS, Android, Web
