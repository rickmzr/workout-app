// Exercise library.
// group: chest | back | shoulders | arms | legs | glutes | core
// equip: "gym" (machines/cables/barbell), "dumbbell", "body" (bodyweight)
// type: "compound" or "isolation" (compounds are scheduled first and rest longer)
// reps: suggested rep target; cue: one quick form tip
const EXERCISES = [
  // ---------- CHEST ----------
  { name: "Barbell Bench Press", group: "chest", equip: "gym", type: "compound", reps: "6-10", cue: "Shoulder blades pinched, bar to mid-chest." },
  { name: "Incline Barbell Press", group: "chest", equip: "gym", type: "compound", reps: "6-10", cue: "Bench at 30°, elbows ~45° from body." },
  { name: "Cable Fly", group: "chest", equip: "gym", type: "isolation", reps: "10-15", cue: "Soft elbows, squeeze hands together." },
  { name: "Machine Chest Press", group: "chest", equip: "gym", type: "compound", reps: "8-12", cue: "Controlled lowering, don't lock out hard." },
  { name: "Dumbbell Bench Press", group: "chest", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Lower until a deep stretch, press up and in." },
  { name: "Incline Dumbbell Press", group: "chest", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Bench at 30°, keep wrists stacked." },
  { name: "Dumbbell Fly", group: "chest", equip: "dumbbell", type: "isolation", reps: "10-15", cue: "Wide arc, slight bend in elbows." },
  { name: "Push-Up", group: "chest", equip: "body", type: "compound", reps: "10-20", cue: "Body in a straight line, chest to floor." },
  { name: "Decline Push-Up", group: "chest", equip: "body", type: "compound", reps: "8-15", cue: "Feet on a bench, core tight." },
  { name: "Wide Push-Up", group: "chest", equip: "body", type: "compound", reps: "10-20", cue: "Hands wider than shoulders, slow down." },
  { name: "Dips (Chest Lean)", group: "chest", equip: "body", type: "compound", reps: "6-12", cue: "Lean forward, elbows slightly flared." },

  // ---------- BACK ----------
  { name: "Lat Pulldown", group: "back", equip: "gym", type: "compound", reps: "8-12", cue: "Pull elbows down to your ribs." },
  { name: "Seated Cable Row", group: "back", equip: "gym", type: "compound", reps: "8-12", cue: "Chest up, squeeze shoulder blades." },
  { name: "Barbell Row", group: "back", equip: "gym", type: "compound", reps: "6-10", cue: "Hinge to ~45°, pull to lower chest." },
  { name: "Deadlift", group: "back", equip: "gym", type: "compound", reps: "4-6", cue: "Neutral spine, push the floor away." },
  { name: "Straight-Arm Pulldown", group: "back", equip: "gym", type: "isolation", reps: "12-15", cue: "Arms long, sweep bar to thighs." },
  { name: "One-Arm Dumbbell Row", group: "back", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Pull elbow toward your hip." },
  { name: "Dumbbell Pullover", group: "back", equip: "dumbbell", type: "isolation", reps: "10-15", cue: "Big stretch overhead, ribs down." },
  { name: "Chest-Supported DB Row", group: "back", equip: "dumbbell", type: "compound", reps: "10-12", cue: "Chest on incline bench, no swinging." },
  { name: "Pull-Up", group: "back", equip: "body", type: "compound", reps: "5-12", cue: "Full hang, chin over bar." },
  { name: "Inverted Row", group: "back", equip: "body", type: "compound", reps: "8-15", cue: "Body rigid, pull chest to the bar." },
  { name: "Superman Hold", group: "back", equip: "body", type: "isolation", reps: "30s", cue: "Lift arms & legs, squeeze glutes." },

  // ---------- SHOULDERS ----------
  { name: "Overhead Barbell Press", group: "shoulders", equip: "gym", type: "compound", reps: "6-10", cue: "Glutes tight, bar path straight up." },
  { name: "Cable Lateral Raise", group: "shoulders", equip: "gym", type: "isolation", reps: "12-15", cue: "Lead with the elbow, no shrug." },
  { name: "Face Pull", group: "shoulders", equip: "gym", type: "isolation", reps: "12-15", cue: "Pull to forehead, thumbs back." },
  { name: "Machine Shoulder Press", group: "shoulders", equip: "gym", type: "compound", reps: "8-12", cue: "Don't arch your lower back." },
  { name: "Seated Dumbbell Press", group: "shoulders", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Press up and slightly in." },
  { name: "Dumbbell Lateral Raise", group: "shoulders", equip: "dumbbell", type: "isolation", reps: "12-15", cue: "Raise to shoulder height, slow down." },
  { name: "Rear Delt Fly", group: "shoulders", equip: "dumbbell", type: "isolation", reps: "12-15", cue: "Hinge forward, arms wide." },
  { name: "Arnold Press", group: "shoulders", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Rotate palms out as you press." },
  { name: "Pike Push-Up", group: "shoulders", equip: "body", type: "compound", reps: "8-12", cue: "Hips high, head toward floor." },
  { name: "Plank Shoulder Taps", group: "shoulders", equip: "body", type: "isolation", reps: "20", cue: "Hips still, tap opposite shoulder." },
  { name: "Arm Circles", group: "shoulders", equip: "body", type: "isolation", reps: "30s", cue: "Small to big circles, both ways." },

  // ---------- ARMS ----------
  { name: "EZ-Bar Curl", group: "arms", equip: "gym", type: "isolation", reps: "8-12", cue: "Elbows pinned to sides." },
  { name: "Cable Tricep Pushdown", group: "arms", equip: "gym", type: "isolation", reps: "10-15", cue: "Lock elbows in, full extension." },
  { name: "Close-Grip Bench Press", group: "arms", equip: "gym", type: "compound", reps: "6-10", cue: "Hands shoulder-width, elbows tucked." },
  { name: "Cable Curl", group: "arms", equip: "gym", type: "isolation", reps: "10-15", cue: "Squeeze at the top, slow lowering." },
  { name: "Dumbbell Curl", group: "arms", equip: "dumbbell", type: "isolation", reps: "8-12", cue: "Supinate (turn pinky up) at the top." },
  { name: "Hammer Curl", group: "arms", equip: "dumbbell", type: "isolation", reps: "10-12", cue: "Neutral grip, no swinging." },
  { name: "Overhead DB Tricep Extension", group: "arms", equip: "dumbbell", type: "isolation", reps: "10-12", cue: "Elbows point up, deep stretch." },
  { name: "Dumbbell Skull Crusher", group: "arms", equip: "dumbbell", type: "isolation", reps: "10-12", cue: "Lower to temples, elbows still." },
  { name: "Diamond Push-Up", group: "arms", equip: "body", type: "compound", reps: "8-15", cue: "Hands together under chest." },
  { name: "Bench Dips", group: "arms", equip: "body", type: "compound", reps: "10-15", cue: "Back close to bench, 90° at elbow." },
  { name: "Chin-Up", group: "arms", equip: "body", type: "compound", reps: "5-12", cue: "Palms facing you, squeeze biceps." },

  // ---------- LEGS ----------
  { name: "Barbell Back Squat", group: "legs", equip: "gym", type: "compound", reps: "5-8", cue: "Brace, knees track over toes." },
  { name: "Leg Press", group: "legs", equip: "gym", type: "compound", reps: "8-12", cue: "Lower back stays on the pad." },
  { name: "Leg Extension", group: "legs", equip: "gym", type: "isolation", reps: "12-15", cue: "Pause and squeeze at the top." },
  { name: "Lying Leg Curl", group: "legs", equip: "gym", type: "isolation", reps: "10-15", cue: "Hips pressed down, slow lowering." },
  { name: "Standing Calf Raise", group: "legs", equip: "gym", type: "isolation", reps: "12-20", cue: "Full stretch, pause at the top." },
  { name: "Goblet Squat", group: "legs", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Hold DB at chest, sit between heels." },
  { name: "Dumbbell Romanian Deadlift", group: "legs", equip: "dumbbell", type: "compound", reps: "8-12", cue: "Push hips back, feel hamstrings." },
  { name: "Dumbbell Walking Lunge", group: "legs", equip: "dumbbell", type: "compound", reps: "10/leg", cue: "Long step, back knee near floor." },
  { name: "Bulgarian Split Squat", group: "legs", equip: "dumbbell", type: "compound", reps: "8/leg", cue: "Rear foot on bench, torso tall." },
  { name: "Bodyweight Squat", group: "legs", equip: "body", type: "compound", reps: "15-25", cue: "Chest up, hips below knees." },
  { name: "Jump Squat", group: "legs", equip: "body", type: "compound", reps: "10-15", cue: "Land softly, go straight into next." },
  { name: "Reverse Lunge", group: "legs", equip: "body", type: "compound", reps: "10/leg", cue: "Step back, front shin vertical." },
  { name: "Wall Sit", group: "legs", equip: "body", type: "isolation", reps: "45s", cue: "Thighs parallel, back flat on wall." },
  { name: "Single-Leg Calf Raise", group: "legs", equip: "body", type: "isolation", reps: "15/leg", cue: "Use a step for full range." },

  // ---------- GLUTES ----------
  { name: "Barbell Hip Thrust", group: "glutes", equip: "gym", type: "compound", reps: "8-12", cue: "Chin tucked, squeeze hard at top." },
  { name: "Cable Kickback", group: "glutes", equip: "gym", type: "isolation", reps: "12-15", cue: "Kick back and up, no lower-back arch." },
  { name: "Hip Abduction Machine", group: "glutes", equip: "gym", type: "isolation", reps: "15-20", cue: "Lean slightly forward, control it." },
  { name: "Dumbbell Hip Thrust", group: "glutes", equip: "dumbbell", type: "compound", reps: "10-15", cue: "DB on hips, drive through heels." },
  { name: "Dumbbell Step-Up", group: "glutes", equip: "dumbbell", type: "compound", reps: "8/leg", cue: "Drive through the top heel." },
  { name: "Glute Bridge", group: "glutes", equip: "body", type: "compound", reps: "15-20", cue: "Ribs down, pause at the top." },
  { name: "Single-Leg Glute Bridge", group: "glutes", equip: "body", type: "compound", reps: "10/leg", cue: "Keep hips level." },
  { name: "Donkey Kick", group: "glutes", equip: "body", type: "isolation", reps: "15/leg", cue: "Knee bent 90°, push heel to ceiling." },
  { name: "Hip Thrust Machine", group: "glutes", equip: "gym", type: "compound", reps: "8-12", cue: "Pad on hips, ribs down, squeeze at the top." },
  { name: "Barbell Romanian Deadlift", group: "glutes", equip: "gym", type: "compound", reps: "6-10", cue: "Soft knees, bar close to legs, hips back." },
  { name: "Cable Pull-Through", group: "glutes", equip: "gym", type: "compound", reps: "12-15", cue: "Face away from the cable, hinge, snap hips forward." },
  { name: "45° Back Extension", group: "glutes", equip: "gym", type: "isolation", reps: "10-15", cue: "Round upper back slightly, drive with glutes." },
  { name: "Cable Hip Abduction", group: "glutes", equip: "gym", type: "isolation", reps: "12-15/leg", cue: "Cuff on ankle, sweep leg out, don't lean." },
  { name: "Dumbbell Sumo Squat", group: "glutes", equip: "dumbbell", type: "compound", reps: "10-15", cue: "Wide stance, toes out, knees follow toes." },
  { name: "Dumbbell Single-Leg RDL", group: "glutes", equip: "dumbbell", type: "compound", reps: "8/leg", cue: "Hips square, back leg in line with torso." },
  { name: "Dumbbell Glute Bridge", group: "glutes", equip: "dumbbell", type: "compound", reps: "12-15", cue: "DB on hips, drive through heels, pause." },
  { name: "Single-Leg Hip Thrust", group: "glutes", equip: "body", type: "compound", reps: "10/leg", cue: "Upper back on bench, one foot planted." },
  { name: "Side-Lying Leg Raise", group: "glutes", equip: "body", type: "isolation", reps: "15/leg", cue: "Toes slightly down, lift from the hip." },

  // ---------- CORE ----------
  { name: "Cable Crunch", group: "core", equip: "gym", type: "isolation", reps: "12-15", cue: "Curl ribs toward hips." },
  { name: "Hanging Knee Raise", group: "core", equip: "gym", type: "isolation", reps: "10-15", cue: "No swinging, tilt pelvis up." },
  { name: "Pallof Press", group: "core", equip: "gym", type: "isolation", reps: "10/side", cue: "Resist the rotation, arms long." },
  { name: "Dumbbell Russian Twist", group: "core", equip: "dumbbell", type: "isolation", reps: "20", cue: "Lean back, rotate from the torso." },
  { name: "Dumbbell Side Bend", group: "core", equip: "dumbbell", type: "isolation", reps: "12/side", cue: "Move only sideways, slow." },
  { name: "Weighted Dead Bug", group: "core", equip: "dumbbell", type: "isolation", reps: "10/side", cue: "Low back glued to the floor." },
  { name: "Plank", group: "core", equip: "body", type: "isolation", reps: "45s", cue: "Squeeze glutes, don't sag." },
  { name: "Side Plank", group: "core", equip: "body", type: "isolation", reps: "30s/side", cue: "Hips high, body straight." },
  { name: "Bicycle Crunch", group: "core", equip: "body", type: "isolation", reps: "20", cue: "Elbow to opposite knee, slow." },
  { name: "Leg Raise", group: "core", equip: "body", type: "isolation", reps: "10-15", cue: "Lower back pressed down." },
  { name: "Mountain Climbers", group: "core", equip: "body", type: "compound", reps: "30s", cue: "Hips low, drive knees fast." },
  { name: "Dead Bug", group: "core", equip: "body", type: "isolation", reps: "10/side", cue: "Opposite arm & leg, slow." },
];

const WARMUPS = {
  chest: ["Arm circles – 30s", "Band or light-weight push-ups – 10", "Doorway chest stretch – 20s/side"],
  back: ["Cat-cow – 10", "Scapular pull-ups or band pull-aparts – 15", "Thoracic rotations – 8/side"],
  shoulders: ["Arm circles – 30s each way", "Band pull-aparts – 15", "Wall slides – 10"],
  arms: ["Arm circles – 30s", "Light curls + pushdowns – 15 each", "Wrist rolls – 20s"],
  legs: ["Bodyweight squats – 15", "Leg swings – 10/leg each way", "Walking lunges – 10"],
  glutes: ["Glute bridges – 15", "Fire hydrants – 10/side", "Lateral band walk – 10/side"],
  core: ["Cat-cow – 10", "Dead bug – 6/side", "Hip circles – 10 each way"],
};
