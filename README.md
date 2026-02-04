# GenAIPro Script-to-Voice + Video Builder

This lightweight front-end lets you paste multiple scripts, send each script to Gemini to generate a cinematic prompt, then create GenAIPro TTS audio and Veo video jobs in sequence.

## How it works
1. Paste your GenAIPro base URL, JWT token, and Gemini API key.
2. Choose a voice ID/model and video settings.
3. Add one script per line.
4. Click **Generate voice + video** to process each script.

## Run locally
Open `index.html` directly or serve the folder with a simple static server:

```bash
python -m http.server 5173
```

Then open `http://localhost:5173`.

## Notes
- Gemini prompt creation uses the `gemini-1.5-flash` model.
- GenAIPro endpoints are called directly from the browser, so keep your keys private.
- Video generation may stream SSE updates; the UI listens for progress updates when available.
