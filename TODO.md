# To do

What's left to build. Tick things off (`[x]`) or remove them as they land. Once this is on `prod`, each unticked item becomes a GitHub issue, and the issue closes when the item is ticked or removed. So do `TODO:` comments in the code.

## Before a real hunt

- [ ] Create the Supabase project and Netlify site, and do a test deploy
- [ ] Set up SMTP so organisers other than the owner can reset their password (see README)
- [ ] Try on real iPhones and Android phones: install, QR scanning, camera, saving photos, location sharing, offline
- [ ] Write the first real route: clues, challenges, addresses, coordinates
- [ ] Pin Banksia Garden in Kings Park
- [ ] Check the imported places are all still open
- [ ] Tag the rest of the imported places with durations and which needs they suit

## Interests and needs

Players pick what they enjoy and what they need, and each team's stops follow from that.

- Suitable stops are ranked by how many interests they match, up to a number set per hunt, plus must-do stops
- If there aren't enough, teams get optional stops flagged with what may not suit, and decide for themselves
- A stop not tagged for a need counts as possibly unsuitable
- Stops settle automatically when the team starts, or the organiser approves them first (set per hunt)
- Teams are ranked on the percentage of their own possible points
- Stops are kept within a set distance of each other, unless everyone on the team doesn't mind driving
- Branching routes ignore interests

Done:

- [x] Interests, needs, places and durations on locations and stops
- [x] Keep stops close using real distances, and put them in a short order
- [x] Separate distance limits for walking and driving
- [x] Ideas and places with several branches, settled for each hunt
- [x] Several points in one place, and leaving any stop or point out of a hunt
- [x] Recommend which of a stop's places suits the hunt
- [x] Look up addresses when editing locations and stops
- [x] Players choose their interests and needs when joining
- [x] Build each team's stops from their choices, with optional flagged stops
- [x] Organiser can check, change and approve a team's stops
- [x] Players can register their own team with a sign-up code

## Worth adding

- [ ] Show a map of a route's stops while editing
- [ ] Let each team get its own nearest branch, rather than one per hunt
- [ ] Use walking or driving distances instead of straight lines
- [ ] Visual map of branching routes
- [ ] Hand over unsent progress to a teammate by QR code, in case a phone dies
- [ ] Maskable home screen icons for Android
- [ ] Photo gallery and recap for teams after a hunt
- [ ] Start every team at the same moment

## Waiting

- [ ] Clear the 4 moderate npm audit warnings in the PWA build tool once workbox-build updates glob and minimatch
