# To do

What's left to build. Tick things off (`[x]`) or remove them as they land. Once this is on `prod`, each unticked item becomes a GitHub issue, and the issue closes when the item is ticked or removed. So do `TODO:` comments in the code.

## Before a real hunt

- [ ] Create the Supabase project and Netlify site, and do a test deploy
- [ ] Set up SMTP so organisers other than the owner can reset their password (see README)
- [ ] Try on real iPhones and Android phones: install, QR scanning, camera, saving photos, location sharing, offline
- [ ] Write the first real route: clues, challenges, addresses, coordinates
- [ ] Tag the imported places with regions, durations and which needs they suit

## Interests and needs

Players pick what they enjoy and what they need, and each team's stops follow from that.

- Suitable stops are ranked by how many interests they match, up to a number set per hunt, plus must-do stops
- If there aren't enough, teams get optional stops flagged with what may not suit, and decide for themselves
- A stop not tagged for a need counts as possibly unsuitable
- Stops settle automatically when the team starts, or the organiser approves them first (set per hunt)
- Teams are ranked on the percentage of their own possible points
- Several regions only if everyone on the team doesn't mind driving
- Branching routes ignore interests

Still to build:

- [ ] Interests, needs, regions and durations on locations and stops
- [ ] Players choose their interests and needs when joining
- [ ] Build each team's stops from their choices, with optional flagged stops
- [ ] Organiser can check, change and approve a team's stops
- [ ] Players can register their own team with a sign-up code

## Worth adding

- [ ] Look up addresses and show a map when editing locations
- [ ] Visual map of branching routes
- [ ] Hand over unsent progress to a teammate by QR code, in case a phone dies
- [ ] Maskable home screen icons for Android
- [ ] Photo gallery and recap for teams after a hunt
- [ ] Start every team at the same moment

## Waiting

- [ ] Clear the 4 moderate npm audit warnings in the PWA build tool once workbox-build updates glob and minimatch
