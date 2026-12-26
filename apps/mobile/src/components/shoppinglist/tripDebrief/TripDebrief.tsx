import { Haptics, NotificationType } from "@capacitor/haptics";
import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BasketBotFace } from "../../shared/BasketBotFace";
import { RobotLine } from "../../shared/RobotLine";
import {
    type ConfettiPiece,
    FLYING_PIECES,
    launchPoint,
    peakHeight,
    SETTLED_PIECES,
    throwKeyframes,
    throwTiming,
} from "./confetti";
import { formatReceipt, type TripFacts } from "./tripRules";
import { markCelebrated, recallTrip } from "./tripMemory";

import "./TripDebrief.scss";

const HAPTIC_DELAY_MS = 350;
// The robot waits for the debris to settle, blinks once (see the scss), then speaks.
const TYPING_DELAY_MS = 2650;
const TYPING_INTERVAL_MS = 32;
const CONFETTI_LIFETIME_MS = 2600;

const prefersReducedMotion = (): boolean =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const pieceStyle = (piece: ConfettiPiece): React.CSSProperties => ({
    left: piece.left,
    top: piece.top,
    width: piece.width,
    height: piece.height,
    borderRadius: piece.isDot ? "50%" : 1,
    background: piece.color,
    transform: `rotate(${piece.turn}deg)`,
});

interface TripDebriefProps {
    storeId: string;
    itemIds: string[];
    facts: TripFacts;
    /** The current user just checked the last item, so the entrance is theirs to see. */
    wasJustFinished: boolean;
    isFadingOut: boolean;
}

/**
 * The robot's reaction to a finished shopping list: confetti goes off, it is hit by most of it,
 * and it does not react. Mounted only while every visible item is checked. The full entrance
 * plays once per trip; after that, or with reduced motion, the aftermath is shown as is.
 */
export const TripDebrief: React.FC<TripDebriefProps> = ({
    storeId,
    itemIds,
    facts,
    wasJustFinished,
    isFadingOut,
}) => {
    // Settled once at mount: the line must not change while it is being read.
    const [{ line, isAnimated }] = useState(() => {
        const trip = recallTrip(storeId, itemIds, facts);
        return {
            line: trip.line,
            isAnimated: wasJustFinished && !trip.celebrated && !prefersReducedMotion(),
        };
    });
    const [typedLength, setTypedLength] = useState(isAnimated ? 0 : line.length);
    const [isConfettiFlying, setIsConfettiFlying] = useState(isAnimated);
    const stageRef = useRef<HTMLDivElement>(null);
    const settledRef = useRef<HTMLDivElement>(null);
    const flyingRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!wasJustFinished) return;
        markCelebrated(storeId);
    }, [storeId, wasJustFinished]);

    // Before paint, so nothing is ever seen sitting at its destination ahead of the throw.
    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!isAnimated || !stage) return;

        void stage.closest("ion-content")?.scrollToTop(200);

        const stageRect = stage.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const settledNodes = Array.from(settledRef.current?.children ?? []) as HTMLElement[];
        const flyingNodes = Array.from(flyingRef.current?.children ?? []) as HTMLElement[];
        // Read every position before animating any, to avoid a layout per piece.
        const restingLefts = settledNodes.map((node) => stageRect.left + node.offsetLeft);

        const animations = [
            ...settledNodes.map((node, i) => {
                const piece = SETTLED_PIECES[i];
                const launch = launchPoint(i, viewportWidth, stageRect.top);
                return node.animate(
                    throwKeyframes({
                        index: i,
                        start: {
                            x: launch.x - restingLefts[i],
                            y: launch.y - stageRect.top - piece.top,
                        },
                        peakY: -peakHeight(i, false) - piece.top,
                        end: { x: 0, y: 0 },
                        turn: piece.turn,
                        fades: false,
                    }),
                    throwTiming(i)
                );
            }),
            ...flyingNodes.map((node, i) => {
                const piece = FLYING_PIECES[i];
                return node.animate(
                    throwKeyframes({
                        index: i,
                        start: launchPoint(i, viewportWidth, stageRect.top),
                        peakY: stageRect.top - peakHeight(i, true),
                        end: { x: piece.endX * viewportWidth, y: stageRect.top + piece.endY },
                        turn: piece.turn,
                        fades: true,
                    }),
                    throwTiming(i)
                );
            }),
        ];

        return () => animations.forEach((animation) => animation.cancel());
    }, [isAnimated]);

    useEffect(() => {
        if (!isAnimated) return;

        let typing: ReturnType<typeof setInterval> | undefined;
        const timers = [
            setTimeout(() => {
                Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
            }, HAPTIC_DELAY_MS),
            setTimeout(() => setIsConfettiFlying(false), CONFETTI_LIFETIME_MS),
            setTimeout(() => {
                let length = 0;
                typing = setInterval(() => {
                    length += 1;
                    setTypedLength(length);
                    if (length >= line.length) clearInterval(typing);
                }, TYPING_INTERVAL_MS);
            }, TYPING_DELAY_MS),
        ];

        return () => {
            timers.forEach(clearTimeout);
            clearInterval(typing);
        };
    }, [isAnimated, line]);

    return (
        <section
            className={clsx(
                "trip-debrief",
                isAnimated && "trip-debrief--animated",
                isFadingOut && "trip-debrief--fading"
            )}
            aria-label="Trip complete"
        >
            <div ref={stageRef} className="trip-debrief__stage" aria-hidden="true">
                <div className="trip-debrief__robot-clip">
                    <BasketBotFace className="trip-debrief__robot" />
                </div>
                <div ref={settledRef} className="trip-debrief__settled">
                    {SETTLED_PIECES.map((piece, i) => (
                        <span key={i} style={pieceStyle(piece)} />
                    ))}
                </div>
            </div>

            <p className="sr-only" role="status">
                {line}
            </p>
            {/* The full line holds the box at its final height while the visible copy types. */}
            <div className="trip-debrief__line" aria-hidden="true">
                <RobotLine cursor={false} className="trip-debrief__line-sizer">
                    {line} ▊
                </RobotLine>
                <RobotLine>{line.slice(0, typedLength)}</RobotLine>
            </div>
            <p className="trip-debrief__receipt">{formatReceipt(facts)}</p>

            {/* Outside the page, so these can cross the header the page would clip them at. */}
            {isConfettiFlying &&
                createPortal(
                    <div ref={flyingRef} className="trip-debrief-flying" aria-hidden="true">
                        {FLYING_PIECES.map((piece, i) => (
                            <span key={i} style={pieceStyle(piece)} />
                        ))}
                    </div>,
                    document.body
                )}
        </section>
    );
};
