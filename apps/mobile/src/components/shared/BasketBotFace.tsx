import "./BasketBotFace.scss";

interface BasketBotFaceProps {
    className?: string;
}

/**
 * The mascot, inlined so its eyes can move: public/img/basket-bot.svg with the lenses split out
 * of the shell path as `.basket-bot-face__lens`. Everywhere the face holds still, use
 * `LLM_ICON_SRC` instead. Tinted by `color`; decorative, so hidden from assistive tech.
 */
export const BasketBotFace: React.FC<BasketBotFaceProps> = ({ className }) => (
    <svg
        className={className}
        viewBox="48 108 416 288"
        fill="currentColor"
        fillRule="evenodd"
        aria-hidden="true"
    >
        <path d="M112,183L69,183Q60,183 60,192L60,226Q60,235 69,235L112,235Z" />
        <path d="M400,183L443,183Q452,183 452,192L452,226Q452,235 443,235L400,235Z" />
        <rect x="186" y="116" width="20" height="26" rx="10" />
        <rect x="306" y="116" width="20" height="26" rx="10" />
        <path d="M177,132L335,132Q392,132 401,167L445,345Q456,388 412,388L100,388Q56,388 67,345L111,167Q120,132 177,132ZM142,179L370,179Q384,179 384,193L384,225Q384,239 370,239L142,239Q128,239 128,225L128,193Q128,179 142,179ZM106,271Q126,263.5 146,263.5L366,263.5Q386,263.5 406,271A2,2 0 0 1 406,275Q386,272.5 366,272.5L146,272.5Q126,272.5 106,275A2,2 0 0 1 106,271Z" />
        <path className="basket-bot-face__lens" d="M138,189A40,40 0 0 0 218,189Z" />
        <path className="basket-bot-face__lens" d="M294,189A40,40 0 0 0 374,189Z" />
    </svg>
);
