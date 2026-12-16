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
