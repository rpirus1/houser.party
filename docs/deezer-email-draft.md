# Draft: email to Deezer (not sent)

Ruslan decides whether to send this. Nothing here has been sent. Find the right address first (Deezer's developer / partnerships contact); the public API FAQ only says previews are allowed and doesn't settle the points below.

**To:** _(Deezer developer relations or partnerships; address to confirm)_
**Subject:** Houser: using 30-second previews in an ear-training game

Hello,

I'm building Houser, a free web app that teaches people to tell house-music subgenres apart by ear. Each lesson page and a daily "Name this subgenre" game plays Deezer's public 30-second track previews, and every track links back to Deezer.

How we use the API, so you can tell us if any of it is a problem:

- We read `preview` from `GET /track/{id}` at play time and let the user's browser stream it directly from your CDN. We never download, store, re-host or proxy audio.
- Requests are batched and cached for under 10 minutes (previews expire after ~15 minutes), and we stay well below 50 requests per 5 seconds.
- We send a descriptive `User-Agent` with a contact address.
- Previews are used in a quiz/game: the user hears a clip and guesses its subgenre. Nothing is sold; the site has no ads today.

Three questions:

1. Is using previews in a quiz or game like this covered by your terms? Is there anything we should change?
2. We may later add affiliate links to buy or stream the full track. Is there an affiliate programme or an approved way to do that?
3. Is there a stable, supported way to get the preview URL, or a recommended API change we should plan for? Our code sits behind an interface so we can follow it.

Thank you for your time. I'm happy to share the site and the code that calls your API.

Ruslan
Houser, https://houser.party
