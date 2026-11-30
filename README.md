# Scavenger Hunt

An installable app for running scavenger hunts, built to keep working with no signal. Teams join with a code, solve clues and challenges at each stop, and their phones sync when they can. Organisers build routes and run hunts in the browser.

- **Route**: a reusable set of stops, challenges and settings, e.g. *Around Perth*.
- **Hunt**: one playing of a route, e.g. *Around Perth, Nov 2026*. Teams, players, progress and results belong to the hunt, so one route can be used for many.
- **Version**: publishing a route takes a snapshot. A hunt keeps its version, so later edits never change past hunts.

## Set up your own

You need free [Supabase](https://supabase.com) and [Netlify](https://netlify.com) accounts.

1. **Copy the repo**: fork it on GitHub, then clone your fork and run `npm install`.
2. **Database**: create a Supabase project, then:
   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npm run db:push
   ```
3. **Supabase settings** (Authentication):
   - Sign In / Providers: turn on **Allow anonymous sign-ins** (how players join).
   - URL Configuration: set the Site URL to your site's address, and add that address followed by `/**` to Redirect URLs (for password resets).
   - Rate Limits: raise **anonymous sign-ins**. Everyone on one Wi-Fi network counts together, and the default is 30 an hour.
4. **Site**: create a Netlify site from your fork with these variables, then deploy:

   | Variable | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Your project URL |
   | `VITE_SUPABASE_KEY` | Your publishable (anon) key. Never the secret one. |
   | `VITE_APP_NAME` | Name on the home screen (optional) |

5. **Claim it straight away**: open `/admin` and create an account. The first account becomes the owner. Invite others under People.

### Organiser password resets

Organisers can reset their own password from **Forgot your password?** on `/admin`. Players never have passwords. For it to work on your site:

1. **Redirect URL**: under Authentication › URL Configuration, add `https://your-site/**`, or the link in the email won't be allowed to open your site.
2. **Email**: Supabase's built-in email only sends to people on your Supabase project's team, and only a few an hour. If anyone else organises, add an SMTP provider (Resend, Postmark, Brevo…) under Authentication › Emails › SMTP Settings. The same goes for account confirmation emails.

Without SMTP, the project owner can set someone's password in the Supabase dashboard under Authentication › Users.

Supabase pauses free projects after about a week without use, so check it's awake before an event.

## Run a hunt

1. Edit a route, **Preview** it, then **Publish**.
2. Create a **hunt** from it, add teams, and print the team and stop QR codes.
3. Ask everyone to join and add the app to their home screen. **Open the hunt while they still have signal**, as that's when phones download it.
4. Watch progress, review photos, send messages and help stuck teams.
5. End the hunt, wait for phones to finish syncing, then publish the results.
6. Teams can save their photos from the app, and you can download them all from Photos. Once they have, delete photos, locations and messages under Settings. Names, teams and scores stay.

A hunt's **start time** hides everything until then, even on phones that have already downloaded it. Its **finish time** is a guide to when to be back, and nobody is cut off.

## Match stops to players

A route or hunt can build each team's stops from what its players choose (Settings › Match stops to players).

- Players pick **interests** (food, history…) and **needs** (child friendly, low walking…). Each route has its own editable lists.
- On each stop, tick the interests it matches and the needs it suits, and set its place and how long to allow. Saved locations fill these in from their tags.
- Suitable stops are ranked by shared interests, up to the number you set, and must-dos are included. If too few clearly suit a team, others are offered as **optional**, saying what may not suit, and the team decides.
- Stops are kept within a set distance of a middle one, chosen to fit must-dos and suit the team. There's one limit for teams on foot (2 km by default) and one for teams who are all happy to drive (5 km).
- Each team's stops are put in a short order (you can turn this off). Distances are straight lines, so allow for rivers, ferries and hills. Stops with no coordinates come last.
- Stops settle when the team starts, or after you approve them. Teams are ranked by percentage of their own possible points. Passing on an optional stop costs nothing.
- Needs can be personal: teammates only get the team's combined choices. Organisers can see each player's.

Branching routes can't be matched.

**Ideas, and places with several branches:** a location or stop can be just an idea ("an escape room") or list several places it could be. Each hunt settles where on its Places tab: it recommends one of the listed places, nearest the area you set, or else the one that fits the route best, and you can pick another or somewhere else. Opening a hunt fixes the choices.

**Several points in one place:** a park might have a lookout, a memorial and a fountain. Add them as points, and set challenges at each. *Add from your locations* can also add just one point, or just one of several places, as a stop of its own.

**Leaving things out:** on the Places tab, untick any stop or point this hunt shouldn't use (except on branching routes). The route and other hunts aren't affected.

**Finding places:** search by name or address when editing a location or stop, or use **I'm there now** on your phone. Searches go to OpenStreetMap's free service, so whatever is typed is sent to them. *Add from your locations* turns several saved places into stops at once.

To let teams sign themselves up, use Teams › **Let teams sign up** and share the code or the QR code on the Print page.

## Share routes

- **Share link**: copies the route as it is now to a public address. Paste it under Routes › Add a route on any install.
- **File**: the same thing as a download.
- **Template**: put a route file in `templates/` and it ships with every deploy. Add `"autoInstall": true` at the top level to add it to new installs automatically.

All three include images **and answers**, so only share with people who won't be playing. `/private` is ignored by git and is a good place for your own files.

## How it works

Vite, React and TypeScript, with Dexie (IndexedDB) on the phone and Supabase behind it.

| Folder | What's there |
| --- | --- |
| `src/domain` | The rules: route format, ciphers, answer checking, scoring. No UI or network. |
| `src/lib` | Local database, sync, Supabase |
| `src/player`, `src/admin` | The two halves of the app |
| `supabase/migrations` | Tables, permissions and storage |

Everything a team does is an event that's only ever added. Phones save events locally first, then exchange them, and each works out progress from the same list. If teammates do the same thing offline, the earliest counts, including branch choices. Work on a branch the team didn't end up taking doesn't score.

Answers must be checkable offline, so they're on players' phones as salted hashes (numbers are only lightly hidden). Route text is on the phone too. That stops peeking, not a determined cheat.

## Development

Needs Docker.

```sh
npm install
npm run db:start          # prints the local URL and publishable key
cp .env.example .env.local # paste the key in
npm run dev
npm run db:reset && npm test           # rules, plus database permissions if it's running
npm run db:reset && npm run test:e2e   # wipes the LOCAL database
```

Tests also run on GitHub for pull requests and `prod`.

What's left to build is in [TODO.md](TODO.md). On every push to `prod`, unticked items and `TODO:` or `FIXME:` comments become GitHub issues labelled `todo`, which close once the item is ticked or removed. Rewording an item closes its issue and opens a new one. An issue closed by hand stays closed. Forks need Issues turned on in their settings.
