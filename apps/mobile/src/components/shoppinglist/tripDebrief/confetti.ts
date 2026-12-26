/**
 * Confetti for the trip debrief: where each piece comes to rest, and how it gets there.
 *
 * Resting places are plain CSS, so the settled mess needs no animation to be correct (reduced
 * motion, a revisited list). The throw is layered on top and always ends at that resting place.
 */

export interface ConfettiPiece {
    /** CSS `left`, centred on the robot so it holds at any screen width. */
    left: string;
    /** Px from the top of the robot's stage. */
    top: number;
    width: number;
    height: number;
    isDot: boolean;
    color: string;
    turn: number;
}

export interface FlyingPiece extends ConfettiPiece {
    /** Where it ends up: a fraction of the screen's width, and px below the stage's top. */
    endX: number;
    endY: number;
}

/** Height of the robot's stage; its floor is the top edge of the terminal line. */
export const STAGE_HEIGHT = 84;

const COLORS = [
    "var(--ion-color-success)",
    "var(--ion-color-warning)",
    "var(--ion-color-tertiary)",
    "var(--ion-color-danger)",
    "var(--app-color-ideas)",
    "var(--ion-color-secondary)",
];

// Seeded, so the robot is always neatly buried rather than occasionally missed.
const createRandom = (seed: number) => {
    let state = seed;
    return (min: number, max: number): number => {
        state = (state * 16807) % 2147483647;
        return min + (state / 2147483647) * (max - min);
    };
};

const random = createRandom(11);

const makePiece = (
    left: (width: number) => string,
    floor: number,
    index: number,
    tilt: number
): ConfettiPiece => {
    const isDot = index % 5 === 0;
    const width = isDot ? 6 : random(7, 11);
    const height = isDot ? 6 : random(4, 6);
    return {
        left: left(width),
        top: floor - height,
        width,
        height,
        isDot,
        color: COLORS[index % COLORS.length],
        turn: random(-tilt, tilt),
    };
};

// Px from the robot's centre line, and the height of the surface there.
const ON_ROBOT: [number, number][] = [
    // Head and antennae
    [-19, 13],
    [-12, 18],
    [-5, 19],
    [2, 18],
    [9, 19],
    [19, 13],
    [-8, 14],
    [5, 14],
    [-1, 10],
    [26, 19],
    [-26, 20],
    // Ears
    [-56, 34],
    [-49, 34],
    [49, 34],
    [56, 34],
    [-53, 30],
];

const DRIFT_COUNT = 36;
const FLYING_COUNT = 44;

const onRobot = ON_ROBOT.map(([x, floor], i) =>
    makePiece((width) => `calc(50% + ${x - width / 2}px)`, floor, i, 24)
);

// Drifts on the terminal line either side of the robot, deepest against its casing.
const drifts = Array.from({ length: DRIFT_COUNT }, (_, i) => {
    const distance = Math.pow(random(0, 1), 1.5);
    const floor = STAGE_HEIGHT + 1 - (distance < 0.35 ? random(0, 9) : random(0, 2));
    const reach = `65px + (50% - 77px) * ${distance}`;
    return makePiece(
        (width) =>
            i % 2 === 0
                ? `calc(50% - ${width / 2}px - (${reach}))`
                : `calc(50% - ${width / 2}px + ${reach})`,
        floor,
        ON_ROBOT.length + i,
        24
    );
});

export const SETTLED_PIECES: ConfettiPiece[] = [...onRobot, ...drifts];

export const FLYING_PIECES: FlyingPiece[] = Array.from({ length: FLYING_COUNT }, (_, i) => ({
    ...makePiece(() => "0", 0, i, 180),
    top: 0,
    endX: random(-0.03, 1.03),
    endY: random(190, 420),
}));

/** A repeatable 0-1 value per piece and purpose. */
const scatter = (index: number, prime: number): number => ((index * 7919 + 131) % prime) / prime;

const PEAK = 0.36;
const STEPS = 16;

interface ThrowOptions {
    index: number;
    /** Offsets from the element's own CSS position, in px. */
    start: { x: number; y: number };
    peakY: number;
    end: { x: number; y: number };
    turn: number;
    fades: boolean;
}

/** Sideways speed bleeds off with drag; height follows a throw up to the peak, then gravity. */
export const throwKeyframes = ({
    index,
    start,
    peakY,
    end,
    turn,
    fades,
}: ThrowOptions): Keyframe[] => {
    const spin = (index % 2 === 0 ? -1 : 1) * (360 + ((index * 97) % 540));

    return Array.from({ length: STEPS + 1 }, (_, step) => {
        const t = step / STEPS;
        const left = 1 - t;
        const x = end.x + (start.x - end.x) * Math.pow(left, 2.2);
        const y =
            t < PEAK
                ? peakY + (start.y - peakY) * Math.pow((PEAK - t) / PEAK, 2)
                : peakY + (end.y - peakY) * Math.pow((t - PEAK) / (1 - PEAK), 2);
        return {
            transform: `translate(${x}px, ${y}px) rotate(${turn + spin * left}deg) scaleY(${Math.cos(left * Math.PI * 4)})`,
            opacity: fades ? Math.min(1, left * 5) : 1,
        };
    });
};

export const throwTiming = (index: number): KeyframeAnimationOptions => ({
    duration: 1250 + ((index * 71) % 650),
    delay: 350 + scatter(index, 53) * 160,
    fill: "backwards",
});

/** Viewport coordinates just beyond the left or right edge, so no piece is seen waiting. */
export const launchPoint = (
    index: number,
    viewportWidth: number,
    stageTop: number
): { x: number; y: number } => ({
    x:
        index % 2 === 0
            ? -30 - scatter(index, 83) * 60
            : viewportWidth + 20 + scatter(index, 83) * 60,
    y: stageTop + 30 + scatter(index, 101) * 190,
});

/** Px above the stage's top at the peak. Settling pieces stay lower: the page clips them. */
export const peakHeight = (index: number, isFlying: boolean): number =>
    isFlying ? 20 + scatter(index, 67) * 125 : 14 + scatter(index, 67) * 36;
