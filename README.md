# Gym Picker

A simple workout app for your phone. Pick how much time you have and the body parts you want to train, and it builds a workout that fits.

- **Time:** 10, 15, 20, 30, 45 or 60 minutes
- **Body parts:** full body, chest, back, shoulders, arms, legs, glutes, core (pick one or more)
- **Equipment:** full gym, dumbbells only, or bodyweight
- Swap any exercise, or shuffle the whole plan
- A workout mode with set tracking, plus a rest timer that vibrates and beeps when rest is over
- Keeps the screen on during a workout and picks up where you left off if the app closes
- Log weight (lb or kg) and reps for each set. Next time it fills in what you did last and shows your last session
- Workout history is stored on your phone, with the weights for every set
- A progress chart for each lift: top weight or estimated 1-rep max, plus best set or total reps for bodyweight moves
- Works offline once installed

## Install on Android
1. Open the GitHub Pages link (https://rickmzr.github.io/workout-app/) in **Chrome**.
2. Tap the **⋮** menu, then **Add to Home screen** (or **Install app**).
3. Open it from your home screen. It runs full screen and works without signal.

## Run locally
```bash
python3 -m http.server 8000
```
Then open http://localhost:8000.

## Customize
To add or change exercises, edit `exercises.js`. After you change any file, bump `CACHE` in `sw.js` (e.g. `gym-picker-v2`) so installed copies pick up the update.
