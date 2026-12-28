/** Simulation steps per second. Changing this changes the results of a seed. */
export const STEPS_PER_SECOND = 60;
export const DT = 1 / STEPS_PER_SECOND;

/** The platform grid is SECTIONS x SECTIONS sections of SECTION_SIZE x SECTION_SIZE cells. */
export const SECTION_SIZE = 3;
export const SECTIONS = 3;
export const GRID = SECTION_SIZE * SECTIONS;
/** The control cabin's cell, which is also the point the platform turns around. */
export const CENTRE = (GRID - 1) / 2;

/** Upper limits of the pooled typed arrays. */
export const MAX_ENEMIES = 4096;
export const MAX_SHOTS = 1024;

/** Fast-forward choices in the run phase. */
export const TIME_SCALES = [1, 2, 4];

/** The camera zooms in whole steps until at most this many tiles fit across. Enemies spawn outside it. */
export const MAX_VIEW_TILES = 64;

export const SAVE_KEY = 'crawler.save';
