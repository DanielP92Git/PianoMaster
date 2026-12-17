import { FaMicrophone } from "react-icons/fa";
import { useTranslation } from "react-i18next";
import { useMicSignal } from "../../../hooks/useMicSignal";

/**
 * Live mic status for Notes Recognition listen mode: level meter + the last
 * note the game heard.
 *
 * Display only (pointer-events-none): taps pass through to whatever is under it.
 *
 * Lives in its own component on purpose: the level updates ~15 times a second,
 * and subscribing here means only this pill re-renders — not the whole game.
 */
export function MicStatusPill({ subscribe, heardLabel }) {
  const { t } = useTranslation("common");
  const { level } = useMicSignal(subscribe);

  return (
    <div
      className="pointer-events-none flex min-w-0 items-center gap-2 rounded-full border border-white/20 bg-indigo-950/70 px-3 py-2 text-white shadow-lg backdrop-blur-md"
      role="status"
      aria-label={t("games.micMode.listening")}
    >
      <FaMicrophone
        className="h-4 w-4 flex-shrink-0 text-green-300"
        aria-hidden="true"
      />
      <div
        className="h-2 w-12 flex-shrink-0 overflow-hidden rounded-full bg-white/15 sm:w-16"
        aria-hidden="true"
      >
        <div
          className="h-2 rounded-full bg-green-400 transition-[width] duration-100 motion-reduce:transition-none"
          style={{ width: `${Math.min(level * 1000, 100)}%` }}
        />
      </div>
      <span className="truncate text-sm font-bold text-yellow-300" dir="auto">
        {heardLabel
          ? t("games.micMode.heard", { note: heardLabel })
          : t("games.micMode.listening")}
      </span>
    </div>
  );
}
