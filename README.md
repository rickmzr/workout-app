# Gym Picker

A simple workout app for your phone. Pick how much time you have and the body parts you want to train, and it builds a workout that fits.

- **Time:** 10, 15, 20, 30, 45 or 60 minutes
- **Body parts:** full body, chest, back, shoulders, arms, legs, glutes, core (pick one or more)
- **Equipment:** full gym, dumbbells only, or bodyweight
- Swap any exercise (pick from every option for that body part, or type your own), or shuffle the whole plan
- Change an exercise mid-workout (**⇄ Change exercise**): pick a similar move, or type the machine you're actually using (e.g. "Converging Lat Pulldown"). Your variations are saved for next time and tracked as their own lifts
- Plans use your history: your regular main lifts stay in so you can keep adding weight, accessories you did in the last week rotate out, and body parts you trained in the last 2 days are marked on the home screen
- An animated form demo for every exercise (tap the name or **How to do it**), plus a link to video demos
- 3D model demos for 17 exercises (curls, raises, deadlifts, squats, push-ups and more) with the working muscles highlighted. Drag to turn the model, or switch back to the diagram. The 3D files (about 2 MB) download the first time you open one and then work offline
- A workout mode with set tracking, plus a rest timer that vibrates and beeps when rest is over
- Keeps the screen on during a workout and picks up where you left off if the app closes
- Log weight (lb or kg) and reps for each set
- Suggests your next weight: go up once you hit the top of the rep range on every set; drop about 10% after missing the bottom twice in a row
- Rest timer beeps and vibrates; with notifications allowed, it also alerts you when the screen is off or you're in another app
- Workout history is stored on your phone, with the weights for every set
- A progress chart for each lift: top weight or estimated 1-rep max, plus best set or total reps for bodyweight moves
- Personal records: a 🏆 pop-up the moment a set beats your best, and a PR summary when you finish (heaviest weight, estimated 1-rep max, or most reps for bodyweight moves)
- A weekly streak (weeks with at least one workout) on the home screen, and a calendar of the days you trained on the **Progress** screen
- Works offline once installed
- Light and dark mode: follows your phone's setting, or pick one under **Appearance** on the home screen
- Back up your history to a file (or share it to Google Drive or email) and restore it on any phone
- Optional automatic sync to your Google Drive (see setup below)

## Credits
- 3D body model and exercise motions come from [OpenGym3D](https://github.com/rickmzr/opengym3d) (MIT licence, © 2026 SylvesterAssiamahGK; see `3d/LICENSE`). To regenerate `3d/` from a downloaded OpenGym3D model pack, run `python3 tools/import_opengym3d.py <pack>/models 3d`.
- 3D rendering uses [three.js](https://threejs.org) r170 (MIT licence; see `vendor/three/LICENSE`).

## Install on Android
1. Open the GitHub Pages link (https://rickmzr.github.io/workout-app/) in **Chrome**.
2. Tap the **⋮** menu, then **Add to Home screen** (or **Install app**).
3. Open it from your home screen. It runs full screen and works without signal.

## Run locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

## Backups
Your workouts are stored only in the app on your phone, so uninstalling the app or clearing Chrome's site data erases them. Use **History → Save backup** now and then. To move to a new phone, install the app there and use **History → Restore** with your backup file. Restoring only adds workouts that aren't already on the phone; it never deletes anything.

## Google Drive sync
Once it's set up, the app saves your workouts to a private, hidden app folder in your Google Drive. It syncs when you finish a workout, when you open the app, and when you tap **Sync now**. The app can only see its own file, not the rest of your Drive.

Google requires every app to have its own OAuth client ID, so there's a one-time setup (about 10 minutes):

1. Go to https://console.cloud.google.com/ and create a project (e.g. "Gym Picker").
2. **APIs & Services → Library**: search for **Google Drive API** and click **Enable**.
3. **APIs & Services → OAuth consent screen** (also called "Google Auth Platform"):
   - User type: **External**. App name: Gym Picker. Add your email where asked.
   - **Data access / Scopes**: add `.../auth/drive.appdata`.
   - **Audience / Test users**: add your own Gmail address. Leave the app in **Testing**.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized JavaScript origins**: add `https://rickmzr.github.io` (and `http://localhost:8000` if you run it locally).
   - Create, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
5. Paste it into `config.js` as `GOOGLE_CLIENT_ID`, then commit and push.
6. In the app, go to **History → Connect Google Drive**. Google will warn that the app isn't verified; that's expected for a personal app in Testing mode. Tap **Continue**.

Notes:
- Google gives browser apps one-hour sign-ins. When yours has expired, tapping **Start workout**, finishing a workout, or **Sync now** renews it. You may see a sign-in window flash briefly; if you're asked to pick your account, just tap it.
- Syncing merges workouts from every phone. **Clear history** also clears the Drive copy, and **Restore** brings workouts back everywhere.

## Customize
To add or change exercises, edit `exercises.js`. Each exercise's form demo lives in `animations.js` under the same name (the file's header explains how poses work). After you change any file, bump `CACHE` in `sw.js` (e.g. `gym-picker-v2`) so installed copies pick up the update.
