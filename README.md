# Finance and Food — live family deck

Presenter deck plus a phone audience page. Guests scan a QR code, join with an optional first name, and answer the question that is open on the big screen.

## Event

Hagen · 1. Januar 2027 / 1 January 2027. Venue and the other personal `[EDIT: …]` notes are still placeholders.

## Hosting

- **Live event host:** Vercel project `food-and-finance` → https://food-and-finance.vercel.app
- **GitHub Pages stays up** as the previous static deck URL: https://yashbora9.github.io/food-finance-deck/  
  Phone answers need the Vercel URL, because GitHub Pages cannot run the session API.

## Presenter

1. Open `https://food-and-finance.vercel.app/?present=PRESENTER_KEY`
2. The deck creates a session and shows a QR on the join slide.
3. Press **Q** or **Show join QR** to bring the code back.
4. Polls, the save-for question, quiz, and price guesses open automatically when you land on those slides.
5. **Close answers**, **Reset answers**, **Kind filter**, and **New session** are on the presenter bar.

The presenter key is the Vercel environment variable `PRESENTER_KEY`. It is not in the QR and not in this repo.

A new event in the series: click **New session**. Old sessions expire after 8 hours.

## Storage

Shared answers use the private Vercel Blob store `food-finance-live` (`BLOB_READ_WRITE_TOKEN`).  
If you later add Upstash Redis from the Vercel Marketplace, the app will use `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` automatically.

Local fallback, with no cloud store: in-memory, one process only.

```bash
npm install
PRESENTER_KEY=local-presenter npm start
```

Then open http://127.0.0.1:8787/?present=local-presenter

## What guests share

Optional nickname only. No accounts. Text answers go through a kid-safe word filter that the presenter can turn off.
