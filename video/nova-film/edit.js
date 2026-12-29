/* The edit of the 60-second film: which moment of which clip shows when, and where the camera looks, for each format.
   Times are seconds in the film. Places are in the picture's own units: every clip and board picture is 1200 x 700. */

/* Shots: [from, clip, [[film time, clip time], ...], fade in]. Between two points the clip runs evenly; the same clip time
   twice holds the picture. A shot lasts until the next one starts. */
export const SHOTS = [
  [0, 'agents', [[0, 0], [7, 7]]],                              /* Claude Code, Codex and OpenCode at work */
  [7, 'ai', [[7, 0.2], [9.1, 2.3]], 0.35],                      /* You: Start a team with two builders ... */
  [9.1, 'ai', [[9.1, 8], [11.3, 10.2]], 0.2],                   /* who builds, who reviews, and what to say */
  [11.3, 'ai', [[11.3, 11.6], [12.4, 12.7]], 0.15],             /* You: I approve starting. */
  [12.4, 'ai', [[12.4, 13.6], [13.5, 14.7]], 0.15],             /* Started a team in nebula-app. */
  [13.5, 'ai', [[13.5, 19], [14.3, 19.8], [20, 22]]], /* the plan as a map, two builders start */
  [20, 'teams', [[20, 1.3], [21.3, 2.6], [22.9, 5.1], [23.5, 6]], 0.2], /* one asks, the question opens, one click */
  [23.5, 'teams', [[23.5, 7.5], [25.6, 8.6]], 0.2],             /* its card in review */
  [25.6, 'teams', [[25.6, 15.9], [29, 19.3]], 0.25],            /* the goal is met, nothing is pushed */
  [29, 'mockups', [[29, 2.3], [29.6, 2.9], [32.2, 2.9], [32.95, 3.9], [33.9, 5.5], [34.8, 7.1], [36.2, 9]]], /* designs A, B, C and B again */
  [36.2, 'mockups', [[36.2, 14.95], [37.3, 15.9], [38.4, 15.9], [38.85, 16.25], [42, 19.4]], 0.25], /* the code, then the page at phone size */
  [42, 'point', [[42, 0], [44.4, 0.5], [45.8, 1.95], [46.7, 3.4], [47.8, 3.9], [48.95, 5.3], [49.3, 5.6]]], /* Point, the button, the words */
  [49.3, 'point', [[49.3, 7.1], [49.6, 7.4], [53, 10.8]], 0.1], /* Send to Claude, and Claude has it */
  [53, 'board', [[53, 0]]],
];

/* The result at 25.6 s stays out of the frame from x = 665 on: the card counts every builder of the whole run (5) there, and the
   talk before it says how many work at a time (up to 2). Both are right, but they look like a mistake beside each other. */

/* The camera: [time, x, y, zoom, turn, tilt]. zoom is screen pixels for one unit, x and y are what is in the middle.
   It eases from one row to the next. A row that ends in 'cut' starts a new chapter: the camera is there at once. */
export const CAMERA = {
  landscape: [
    [0, 620, 335, 1.15, -9, 5, 'cut'], [1.9, 640, 330, 1.3, -4, 2], [2.6, 430, 290, 1.9, 0, 0], [2.95, 432, 290, 1.9, 0, 0], [3.5, 850, 235, 2, 0, 0], [4.05, 850, 430, 2, 0, 0], [4.6, 850, 430, 2.02, 0, 0], [5.8, 600, 345, 1.22, 0, 0], [6.9, 600, 345, 1.2, 0, 0],
    [7.8, 880, 352, 1.9, 0, 0], [11.2, 887, 358, 1.98, 0, 0], [13.5, 887, 354, 2.04, 0, 0],
    [13.5, 640, 335, 1.4, 6, 2, 'cut'], [15.4, 652, 292, 1.62, 0, 0], [17.4, 652, 290, 1.68, 0, 0], [18.3, 490, 360, 2.2, 0, 0], [19.7, 480, 360, 2.28, 0, 0], [20.5, 500, 430, 1.9, 0, 0], [21.6, 560, 445, 1.8, 0, 0], [22.9, 555, 447, 1.86, 0, 0], [23.5, 440, 385, 2.15, 0, 0], [24.2, 370, 375, 2.6, 0, 0], [25.6, 333, 352, 2.9, 0, 0], [29, 329, 352, 2.96, 0, 0],
    [29, 620, 370, 1.45, -5, 2, 'cut'], [30.4, 643, 380, 1.7, 0, 0], [34.6, 650, 385, 1.76, 0, 0], [35.8, 780, 432, 1.9, 0, 0], [36.2, 790, 420, 1.92, 0, 0], [36.9, 890, 300, 2.25, 0, 0], [38.4, 895, 300, 2.32, 0, 0], [39.3, 590, 383, 1.52, 0, 0], [42, 600, 383, 1.55, 0, 0],
    [42, 700, 350, 1.35, 5, 2, 'cut'], [43.2, 950, 430, 2.2, 0, 0], [44.6, 948, 425, 2.3, 0, 0], [45.6, 950, 300, 1.85, 0, 0], [46.7, 965, 450, 2.1, 0, 0], [47.6, 980, 485, 2.2, 0, 0], [49.5, 980, 485, 2.24, 0, 0], [50.15, 462, 320, 1.95, 0, 0], [53, 465, 316, 2.05, 0, 0],
    [53, 600, 0, 1.2, 0, 14, 'cut'], [54.4, 600, -110, 0.98, 0, 36], [60, 600, -135, 0.94, 0, 40],
  ],
  vertical: [
    [0, 420, 330, 1.35, -9, 4, 'cut'], [1.9, 420, 320, 1.5, -4, 2], [2.6, 387, 285, 2, 0, 0], [2.95, 388, 285, 2, 0, 0], [3.5, 917, 225, 2, 0, 0], [4.05, 917, 435, 2, 0, 0], [4.6, 917, 435, 2.02, 0, 0], [5.8, 600, 350, 0.9, 0, 0], [6.9, 600, 350, 0.88, 0, 0],
    [7.8, 887, 330, 2, 0, 0], [13.5, 887, 330, 2.06, 0, 0],
    [13.5, 645, 340, 0.98, 6, 2, 'cut'], [14.6, 652, 345, 1.03, 0, 0], [15.5, 652, 345, 1.04, 0, 0], [16.6, 480, 352, 1.5, 0, 0], [17.5, 475, 352, 1.54, 0, 0], [18.3, 305, 360, 2.3, 0, 0], [19.8, 305, 360, 2.36, 0, 0], [20.5, 337, 365, 2.5, 0, 0], [20.9, 337, 370, 2.5, 0, 0], [21.6, 365, 470, 2.08, 0, 0], [22.9, 365, 472, 2.12, 0, 0], [23.5, 337, 385, 2.5, 0, 0], [25.6, 337, 385, 2.6, 0, 0], [26.2, 382, 380, 1.97, 0, 0], [29, 382, 381, 2, 0, 0],
    [29, 600, 370, 1.3, -5, 2, 'cut'], [30.4, 560, 386, 1.2, 0, 0], [32.1, 562, 386, 1.21, 0, 0], [32.8, 643, 386, 1.02, 0, 0], [34.8, 645, 386, 1.03, 0, 0], [35.8, 800, 420, 1.35, 0, 0], [36.2, 830, 410, 1.4, 0, 0], [36.9, 1040, 290, 3, 0, 0], [38.4, 1040, 290, 3.1, 0, 0], [39.3, 513, 371, 1.68, 0, 0], [42, 513, 371, 1.72, 0, 0],
    [42, 900, 360, 1.6, 5, 2, 'cut'], [43.2, 994, 420, 2.5, 0, 0], [44.6, 994, 420, 2.56, 0, 0], [45.6, 994, 290, 2.2, 0, 0], [46.7, 996, 470, 2.4, 0, 0], [47.6, 1000, 540, 2.45, 0, 0], [49.5, 1000, 540, 2.5, 0, 0], [50.15, 448, 310, 1.58, 0, 0], [53, 448, 308, 1.61, 0, 0],
    [53, 600, -150, 1, 0, 10, 'cut'], [54.4, 600, -285, 0.86, 0, 30], [60, 600, -315, 0.82, 0, 34],
  ],
};

/* The sky, dusk to dawn: one look for each chapter. day: dark words on a light sky */
export const SKY = [
  { from: 0, css: 'radial-gradient(70% 60% at 72% 58%,#ffcd5c33,transparent 70%),linear-gradient(#120a30,#1b1240 40%,#3a2470)' },
  { from: 13.5, css: 'radial-gradient(80% 50% at 40% 108%,#d86f9055,transparent 70%),linear-gradient(#1b1240,#2f1d66 45%,#5b3585)' },
  { from: 29, css: 'radial-gradient(80% 60% at 70% 110%,#ffb07a88,transparent 70%),linear-gradient(#2a1a5e,#573382 50%,#a8658f)' },
  { from: 42, day: true, css: 'radial-gradient(80% 50% at 50% 106%,#ffd06a99,transparent 70%),linear-gradient(#e6d6fb,#f0dbe6 45%,#ffcfb0)' },
  { from: 53, day: true, css: 'radial-gradient(75% 48% at 50% 104%,#ffd06a,#ffd06a00 70%),linear-gradient(#f1eafb,#e3d0fb 45%,#ffc9a8)' },
];
/* where each clip is looked for: a sharper copy first */
export const CLIPS = { agents: ['agents-master.mp4'], ai: ['ai-master.mp4', 'ai.mp4'], teams: ['teams-master.mp4', 'teams.mp4'], mockups: ['mockups-master.mp4', 'mockups.mp4'], point: ['point-master.mp4', 'point.mp4'] };
/* the picture before the film starts, and the seconds in which a QR code is there: it is made up, and the film says so */
export const POSTER = 6.4, CODE = [36.2, 42];
