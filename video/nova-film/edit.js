/* The edit of the 60-second film: which moment of which clip shows when, and where the camera looks, for each format.
   Times are seconds in the film. Places are in the picture's own units: every clip and board picture is 1200 x 700. */

/* Shots: [from, clip, [[film time, clip time], ...], fade in]. Between two points the clip runs evenly; the same clip time
   twice holds the picture. A shot lasts until the next one starts. */
export const SHOTS = [
  [0, 'board', [[0, 0]]],
  [1.75, 'ai', [[1.75, 0], [5.6, 3.85]], 0.4],              /* You: Start a team with two builders ... */
  [5.6, 'ai', [[5.6, 4.15], [7.7, 6.25]], 0.2],               /* she reads back the goal and the project */
  [7.7, 'ai', [[7.7, 7.75], [10.2, 10.25]], 0.2],             /* the agents, and what to say */
  [10.2, 'ai', [[10.2, 11.5], [12, 13.3]], 0.2],              /* You: I approve starting. */
  [12, 'ai', [[12, 13.6], [13.5, 15.1]], 0.2],
  [13.5, 'ai', [[13.5, 17], [18.75, 22.05]]],                 /* the team opens, plans, and opens its builders */
  [18.75, 'teams', [[18.75, 0], [22.4, 0.6], [24.5, 2.6], [27, 5.1]], 0.2],/* a reviewer has reported; one builder asks; one click */
  [26.1, 'teams', [[26.1, 13.2], [29, 16.1]], 0.25],          /* the goal is met, nothing is pushed */
  [29, 'limits', [[29, 0.5], [36.06, 7.56], [38.6, 9.2], [42, 12.6]]],
  [42, 'point', [[42, 0], [43.3, 0], [48.35, 5.05]]],         /* Point, the button, the words */
  [48.35, 'point', [[48.35, 6.3], [53, 10.95]], 0.1],         /* Send to Claude, and Claude has it */
  [53, 'board', [[53, 0]]],
];

/* The camera: [time, x, y, zoom, turn, tilt]. zoom is screen pixels for one unit, x and y are what is in the middle.
   It eases from one row to the next. A row that ends in 'cut' starts a new chapter: the camera is there at once. */
export const CAMERA = {
  landscape: [
    [0, 600, 350, 1.12, -9, 5, 'cut'], [1.7, 640, 345, 1.26, -5, 3], [3.6, 800, 350, 1.86, 0, 0], [10.2, 812, 358, 1.95, 0, 0], [13.5, 830, 352, 2, 0, 0],
    [13.5, 560, 335, 1.5, 6, 2, 'cut'], [16.2, 520, 330, 1.72, 0, 0], [18.9, 700, 335, 1.68, 0, 0], [20.6, 610, 330, 1.72, 0, 0], [22.2, 585, 300, 2.25, 0, 0], [23.9, 760, 265, 1.95, 0, 0], [25.7, 740, 285, 1.78, 0, 0], [26.9, 628, 301, 1.72, 0, 0], [29, 634, 299, 1.78, 0, 0],
    [29, 700, 300, 1.55, -5, 2, 'cut'], [30.2, 770, 192, 2.05, 0, 0], [32.2, 785, 192, 2.1, 0, 0], [33.2, 860, 190, 2.1, 0, 0], [34.7, 865, 190, 2.14, 0, 0], [36.4, 790, 362, 1.74, 0, 0], [38.7, 796, 362, 1.8, 0, 0], [40.4, 806, 392, 2.12, 0, 0], [42, 806, 390, 2.2, 0, 0],
    [42, 600, 345, 1.3, 5, 2, 'cut'], [44.4, 680, 345, 1.48, 0, 0], [45.3, 700, 345, 1.5, 0, 0], [46.6, 880, 375, 1.86, 0, 0], [48.7, 890, 385, 1.95, 0, 0], [49.8, 890, 385, 1.97, 0, 0], [51.1, 520, 320, 1.8, 0, 0], [53, 505, 315, 1.88, 0, 0],
    [53, 600, 0, 1.2, 0, 14, 'cut'], [54.4, 600, -110, 0.98, 0, 36], [60, 600, -135, 0.94, 0, 40],
  ],
  vertical: [
    [0, 760, 330, 1.25, -9, 4, 'cut'], [1.7, 800, 330, 1.38, -5, 2], [3.6, 885, 335, 1.92, 0, 0], [10.2, 887, 330, 2, 0, 0], [13.5, 887, 330, 2.05, 0, 0],
    [13.5, 330, 330, 1.6, 6, 2, 'cut'], [15.9, 370, 320, 1.8, 0, 0], [16.6, 420, 315, 1.8, 0, 0], [18.2, 780, 300, 1.75, 0, 0], [19.2, 740, 300, 1.75, 0, 0], [20.9, 585, 300, 2.35, 0, 0], [21.9, 578, 300, 2.38, 0, 0], [22.7, 350, 250, 1.95, 0, 0], [23.4, 356, 250, 1.95, 0, 0], [24.3, 900, 250, 1.95, 0, 0], [24.9, 900, 252, 1.95, 0, 0], [25.7, 860, 290, 1.8, 0, 0], [26.9, 628, 330, 1.66, 0, 0], [29, 635, 340, 1.72, 0, 0],
    [29, 740, 250, 1.6, -5, 2, 'cut'], [30.2, 790, 190, 2.3, 0, 0], [32.2, 795, 188, 2.34, 0, 0], [33.1, 950, 190, 2.3, 0, 0], [34.7, 955, 192, 2.34, 0, 0], [36.4, 798, 360, 1.95, 0, 0], [38.7, 800, 360, 2.01, 0, 0], [40.4, 806, 392, 2.3, 0, 0], [42, 806, 388, 2.4, 0, 0],
    [42, 700, 330, 1.35, 5, 2, 'cut'], [44.2, 925, 312, 1.82, 0, 0], [45.3, 928, 312, 1.84, 0, 0], [46.6, 930, 372, 1.95, 0, 0], [48.7, 932, 382, 2.02, 0, 0], [49.8, 932, 382, 2.04, 0, 0], [51, 362, 315, 1.78, 0, 0], [53, 360, 308, 1.86, 0, 0],
    [53, 600, -90, 1, 0, 10, 'cut'], [54.4, 600, -190, 0.86, 0, 30], [60, 600, -215, 0.82, 0, 34],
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
export const CLIPS = { ai: ['ai-master.mp4', 'ai.mp4'], teams: ['teams-master.mp4', 'teams.mp4'], point: ['point-master.mp4', 'point.mp4'], limits: ['limits-master.mp4'] };
export const POSTER = 8.6;
