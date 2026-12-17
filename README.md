# sportLog

Status: von Lara geprüft / Entscheide (16.12.2026), except the parts marked as Claude's.

Track my trainings (gym bike and running) and see them in a weekly overview, nicer than a plain list.

## Decisions (Lara, 16.12.2026)

- **What it tracks:** per training the date, time, kilometres, duration, and the speed calculated from them.
  - **Gym bike:** two photos of the bike screen at the end. One shows the training time (next to the clock icon, e.g. «15.52» = 15:52), the other the total kilometres («KM», e.g. 7.0). The km/h value on the screen is only the speed at the end: not used; speed = km / time.
  - **Running:** a screenshot of the finished run in the Adidas Running app (distance, duration, start time and more).
- **Weekly overview** with a cute running/cycling capybara; something graphic (calendar or chart), not just a list.
- **No AI per entry:** a normal program reads the pictures; I check and save.
- **Data on my server** (`laraas-web`), a website with a login I can open on phone and laptop.
- **Code public on GitHub, data only on the server** (like biathlonBet).
- **Name:** sportLog, only as the project name: it does not appear in the app (too boring to promote).
- **Training types:** Laufen 🏃‍♀️ and Velo 🚴‍♀️ are the main ones and stay prominent; also Spazieren 🚶‍♀️, Entspannung 🪷 (wellness, not really training, but good to track) and Anderes ✨.
- **One colour per concept, no extra colours:** purple = the app (buttons, summary card, streak); pink = running; blue = cycling; green-turquoise = calm (walking and relaxation share it); Anderes = neutral.

## Design (Lara, 16.12.2026)

Design: https://claude.ai/artifact/BCgmyUVcZeaShMNF9GyVUn (variant A chosen; B, bold/dark with a goal ring, dropped).

- **Week page:** keep the week strip showing on which days I trained; emojis instead of letters; nicer pictures or capybaras for running and cycling.
- **Capybara:** nicer than the first placeholder, like the earlier ones (round 2 uses the cognibara capybara with a headband).
- **Add page:** fine as it is.
- **Calendar page:** a calendar, with going back (and forward) by month; keep the streak («Serie»), it motivates.
- **No goals and no goal ring** (I don't have a goal).
- **Colours:** not the cream/beige background; pastel and a bit crazy: lavender, bright blue, very pastel pink/rose, also for the background. No yellow.
- **Font:** Fredoka/Nunito is fine.
- **Only type and date are required;** everything else is optional (e.g. a walk without km or time, weight lifting with no details). Optional note field for any training.
- **The capybara reacts to the week:** no trainings = sleeping; only relaxation = in the water; 1 training = training; 2 or more = cheering (training capybara with confetti, no raised arm).
- **What counts as a training:** walking yes, relaxation no (not in the weekly bars, training count or streak; still shown in calendar and lists).
- **Three main trainings (Lara, 16.12.2026):** running (pink), cycling (blue), walking (green). Other ✨ counts, no colour. Relaxation 🪷 is an extra: no colour (only the lotus emoji), not in the summary card, which shows only trainings.
- **Calendar:** day number always at the top of the cell, emoji or colours below, no overlap.
- Short one-line labels on the tiles (no wrapping).

## Maybe later

- Plan days ahead, e.g. «next week Monday and Wednesday», shown in the calendar (Lara, 16.12.2026; optional).

## Open (to decide)

- Keep the extra values from the Adidas screenshot (pace, calories, elevation, max speed)? And keep the pictures themselves on the server?
- Subdomain (e.g. `sportlog.laraas.ch`).

## Test: can a free program read the pictures? (Claude, 16.12.2026)

Tested with Tesseract (free OCR, also runs in the browser as tesseract.js) on the three example pictures (kept outside the repo):

- **Adidas screenshot:** the small values read correctly (pace 24:11 min/km, speed 2.5 km/h, max 9.6 km/h, elevation, start time 15:54). The big numbers at the top did not, until that strip was cut out, enlarged and turned black-and-white: then `3.89 01:34:12 437` exactly. So: works, with this extra step.
- **Bike photos:** unreadable (LED digits, glare, angle). Plan: type the two numbers in.
- **Date/time from the file:** the screenshot had it (16.12.2026 21:34). The bike photos sent through the chat had none, probably removed on the way; to check with the original photos from the phone.

## Built so far: first version (Claude, 16.12.2026)

Prototype, runs locally; not on the server yet (sketch in `deploy/README.md`, not run).

- **Login** with one password (`data/config.json` or env `PASSWORD` + `SECRET`), cookie for 400 days, like biathlonBet.
- **Types:** Laufen 🏃‍♀️, Velo 🚴‍♀️, Spazieren 🚶‍♀️ (the three main ones, big buttons), Entspannung 🪷, Anderes ✨ (own name). Colours: purple = the app, pink = Laufen, blue = Velo, green = Spazieren, Anderes neutral (white with a solid lavender outline, Lara 17.12.), Entspannung no colour (lotus on white).
- **Laufen / Spazieren:** pick the Adidas screenshot; the browser reads it (tesseract.js, no server, no AI) and fills the form: distance, duration, start time, plus pace, calories, avg/max speed, elevation up/down (all saved). Date from the picture (EXIF) minus "x hours ago"; else the file date. Everything stays editable.
- **Velo:** type km and time (mm:ss); optional photos as proof (date/time from the photo). Speed = km / time, never from the screen.
- **Only type and date are required** (e.g. a walk with nothing else, or «Anderes» without a name); optional «Notiz» for every type, shown in the list.
- **Week page** (start): hero with a capybara that reacts to the week (no trainings: sleeping; only Spazieren/Entspannung: in the water; 1 training: training; 2 or more: cheering), trainings, km, time, streak («🔥 N Wochen in Serie»), Mo–So strip with emojis, list. **Calendar page:** month ‹ ›, tap a day for its trainings, trainings per week (last 8 weeks), tiles «Im <Monat>»: Trainings, Kilometer, 🔥 Wochen.
- **What counts as a training:** everything except Entspannung (Spazieren counts). Entspannung is shown (calendar, strip, lists, day sheet) but not counted anywhere and not in the summary card; on a day with trainings only the trainings mark the cell. A week with only Entspannung shows the capybara in the water.
- **Tap a day** (week strip or calendar): a sheet with that day's trainings (tap one to edit or delete it) and «+ Training an diesem Tag». Days with several trainings show their colours split (up to 3 stripes) without emoji, or one colour with a count badge.
- **Edit / delete:** tap a training (also in the week list); deleting asks first. Deleted ones stay in `trainings.json` under `deleted` (safety net); pictures stay in `data/uploads/`.
- Installable on the home screen (capybara icon).

| Path | What |
|---|---|
| `server.js` | the whole server: login, trainings, picture upload, daily backups |
| `public/app.js` | the page: week, calendar, add/edit |
| `public/ocr.js` | reads the Adidas screenshot in the browser |
| `public/style.css`, `capy-*.svg`, `icon*` | look, the four capybara moods, app icon |
| `data/` | password, `trainings.json`, `uploads/`, `backups/`: **never committed** |

## How to run locally (Claude, 16.12.2026)

```sh
npm install
cp config.example.json data/config.json   # then edit: secret (long random), password
PORT=8020 npm start                        # http://localhost:8020
```

The OCR files (about 6 MB) load only when a screenshot is picked, then stay cached in the browser.
