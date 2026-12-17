/**
 * Flow tests for NotesRecognitionGame: end-of-game, pause, retry and listen
 * (mic) mode. Rendering details are stubbed; game logic and useGameProgress
 * are real.
 */
import { render, screen, act, fireEvent } from "@testing-library/react";
import { NotesRecognitionGame } from "./NotesRecognitionGame";

// ---- Controllable test doubles -------------------------------------------
let mockLocationState = null;
let mockSettingsToStart = null;
let mockIsListening = false;
let mockOnNoteEvent = null;
let mockIsInterrupted = false;
const navigateSpy = vi.fn();
const updateScoreSpy = vi.fn(() => Promise.resolve());

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key) => key,
    i18n: { language: "en", dir: () => "ltr" },
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateSpy,
    useLocation: () => ({ state: mockLocationState, pathname: "/" }),
  };
});

vi.mock("../../ui/BackButton", () => ({ default: () => null }));
vi.mock("../../animations/Firework", () => ({ Firework: () => null }));
vi.mock("../../orientation/RotatePromptOverlay", () => ({
  RotatePromptOverlay: () => null,
}));
vi.mock("../../../hooks/useLandscapeLock", () => ({
  useLandscapeLock: () => {},
}));
vi.mock("../../../hooks/useRotatePrompt", () => ({
  useRotatePrompt: () => ({ shouldShowPrompt: false, dismissPrompt: vi.fn() }),
}));
vi.mock("../../../utils/useMotionTokens", () => ({
  useMotionTokens: () => ({ soft: {}, snappy: {}, fade: {}, reduce: true }),
}));
vi.mock("../../../contexts/SessionTimeoutContext", () => ({
  useSessionTimeout: () => ({ pauseTimer: vi.fn(), resumeTimer: vi.fn() }),
}));
vi.mock("../../../features/games/hooks/useSounds", () => ({
  useSounds: () => ({
    playCorrectSound: vi.fn(),
    playWrongSound: vi.fn(),
    playVictorySound: vi.fn(),
    playGameOverSound: vi.fn(),
  }),
}));
vi.mock("../../../features/userData/useScores", () => ({
  useScores: () => ({ updateScoreAsync: updateScoreSpy }),
}));
vi.mock("../../../features/authentication/useUser", () => ({
  useUser: () => ({ user: null }),
}));
vi.mock("../../../services/apiDatabase", () => ({
  createPracticeSession: vi.fn(() => Promise.resolve()),
}));

vi.mock("../shared/UnifiedGameSettings", () => ({
  UnifiedGameSettings: ({ onStart, isModal }) => (
    <div data-testid={isModal ? "settings-modal" : "settings-screen"}>
      <button type="button" onClick={() => onStart(mockSettingsToStart)}>
        {isModal ? "modal-start" : "start"}
      </button>
    </div>
  ),
}));
vi.mock("../shared/AudioInterruptedOverlay.jsx", () => ({
  AudioInterruptedOverlay: () => null,
}));
vi.mock("../VictoryScreen", () => ({
  default: ({ onReset }) => (
    <div data-testid="victory">
      <button type="button" onClick={onReset}>
        play-again
      </button>
    </div>
  ),
}));
vi.mock("../GameOverScreen", () => ({
  default: ({ timeRanOut, livesLost, onReset }) => (
    <div
      data-testid="game-over"
      data-time-ran-out={String(!!timeRanOut)}
      data-lives-lost={String(!!livesLost)}
    >
      <button type="button" onClick={onReset}>
        try-again
      </button>
    </div>
  ),
}));
vi.mock("./NoteImageDisplay", () => ({
  NoteImageDisplay: ({ note }) => (
    <div data-testid="question">{note.pitch}</div>
  ),
}));
vi.mock("./MicStatusPill", () => ({
  MicStatusPill: ({ heardLabel }) => (
    <div data-testid="mic-pill">{heardLabel || ""}</div>
  ),
}));
vi.mock("../sight-reading-game/components/MicOverlays", () => ({
  MicDebugPanel: () => null,
}));
vi.mock("../shared/hud/ScorePill", async () => {
  const { forwardRef } = await vi.importActual("react");
  return {
    ScorePill: forwardRef(({ value }, ref) => (
      <div ref={ref} data-testid="score">
        {value}
      </div>
    )),
  };
});
vi.mock("../shared/hud/LivesDisplay", () => ({
  LivesDisplay: ({ lives }) => <div data-testid="lives">{lives}</div>,
}));
vi.mock("../shared/hud/TimerDisplay", () => ({
  TimerDisplay: ({ formattedTime }) => (
    <div data-testid="timer">{formattedTime}</div>
  ),
}));
vi.mock("../shared/hud/ProgressBar", () => ({
  ProgressBar: ({ current }) => <div data-testid="answered">{current}</div>,
}));
vi.mock("../shared/hud/ComboPill", () => ({ ComboPill: () => null }));
vi.mock("../shared/hud/OnFireBadge", () => ({ OnFireBadge: () => null }));
vi.mock("../shared/hud/OnFireSplash", () => ({ OnFireSplash: () => null }));
vi.mock("../shared/hud/SpeedBonusFlash", () => ({
  SpeedBonusFlash: () => null,
}));
vi.mock("../shared/hud/TierUpPopup", () => ({ TierUpPopup: () => null }));
vi.mock("../shared/hud/StreakBrightnessOverlay", () => ({
  StreakBrightnessOverlay: () => null,
}));

vi.mock("../../../hooks/useMicNoteInput", () => {
  // Stable identities, like the real hook
  const startListening = vi.fn(() => Promise.resolve());
  const stopListening = vi.fn();
  const subscribe = () => () => {};
  const getDebug = () => ({});
  return {
    useMicNoteInput: ({ onNoteEvent }) => {
      mockOnNoteEvent = onNoteEvent;
      return {
        isListening: mockIsListening,
        startListening,
        stopListening,
        subscribe,
        getDebug,
      };
    },
  };
});

vi.mock("../../../contexts/AudioContextProvider", () => {
  const stable = {
    // No decoding in tests: playback falls back to the stubbed useSounds.
    audioContextRef: { current: null },
    getOrCreateAudioContext: () => null,
    handleTapToResume: vi.fn(),
    requestMic: vi.fn(async () => ({
      analyser: {},
      audioContext: { sampleRate: 44100 },
    })),
    releaseMic: vi.fn(),
  };
  return {
    useAudioContext: () => ({ ...stable, isInterrupted: mockIsInterrupted }),
  };
});

// ---- Helpers ---------------------------------------------------------------
const advance = async (ms) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

const startFreePlay = async (settings) => {
  mockSettingsToStart = settings;
  const view = render(<NotesRecognitionGame />);
  fireEvent.click(screen.getByText("start"));
  await advance(150);
  return view;
};

const startTrail = async (notePool, extraState = {}) => {
  mockLocationState = {
    nodeConfig: { notePool, clef: "treble" },
    ...extraState,
  };
  const view = render(<NotesRecognitionGame />);
  await advance(100);
  return view;
};

const micNote = (type, pitch, audioLevel = 0.1) => {
  act(() => {
    mockOnNoteEvent({ type, pitch, audioLevel, source: "mic" });
  });
};

const wrongButton = () =>
  screen
    .getAllByRole("button")
    .find((b) => b.textContent === "D" && !b.disabled);

beforeEach(() => {
  // jsdom has no media playback
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.HTMLMediaElement.prototype.pause = () => {};
  window.HTMLMediaElement.prototype.load = () => {};
  vi.useFakeTimers();
  mockLocationState = null;
  mockSettingsToStart = null;
  mockIsListening = false;
  mockOnNoteEvent = null;
  mockIsInterrupted = false;
  navigateSpy.mockClear();
  updateScoreSpy.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

// ---- Tests -----------------------------------------------------------------
describe("NotesRecognitionGame — timed mode", () => {
  const timed = {
    clef: "Treble",
    selectedNotes: ["C4", "D4"],
    timedMode: true,
    timeLimit: 45,
  };

  it("ends once with the time-up screen when the clock reaches zero", async () => {
    await startFreePlay(timed);
    expect(screen.getByTestId("timer").textContent).toBe("00:45");

    await advance(45000);
    await advance(1000); // any delayed duplicate end-of-game call lands here

    const over = screen.getByTestId("game-over");
    expect(over.dataset.timeRanOut).toBe("true");
  });

  it("stops the clock while the pause/settings modal is open", async () => {
    await startFreePlay(timed);
    await advance(5000);
    expect(screen.getByTestId("timer").textContent).toBe("00:40");

    fireEvent.click(screen.getByText("games.actions.pause"));
    expect(screen.getByTestId("settings-modal")).toBeTruthy();

    await advance(20000);
    expect(screen.getByTestId("timer").textContent).toBe("00:40");
  });

  it("stops the clock while audio is interrupted (iOS)", async () => {
    const view = await startFreePlay(timed);
    await advance(5000);

    mockIsInterrupted = true;
    view.rerender(<NotesRecognitionGame />);
    await advance(20000);
    expect(screen.getByTestId("timer").textContent).toBe("00:40");

    mockIsInterrupted = false;
    view.rerender(<NotesRecognitionGame />);
    await advance(2000);
    expect(screen.getByTestId("timer").textContent).toBe("00:38");
  });
});

describe("NotesRecognitionGame — trail sessions", () => {
  it("pauses with a plain overlay, not the free-play settings modal", async () => {
    await startTrail(["C4", "D4"]);

    fireEvent.click(screen.getByText("games.actions.pause"));

    expect(screen.getByText("games.pauseOverlay.title")).toBeTruthy();
    expect(screen.queryByTestId("settings-modal")).toBeNull();

    fireEvent.click(screen.getByText("games.pauseOverlay.resume"));
    expect(screen.queryByText("games.pauseOverlay.title")).toBeNull();
  });

  it("ignores answers while paused", async () => {
    mockIsListening = true;
    await startTrail(["C4"]);
    await advance(300);

    fireEvent.click(screen.getByText("games.actions.pause"));
    micNote("noteOn", "D4");

    expect(screen.getByTestId("lives").textContent).toBe("3");
  });

  it("'Try again' after losing all lives restarts the node", async () => {
    await startTrail(["C4", "D4"]);

    for (let i = 0; i < 3; i++) {
      const question = screen.getByTestId("question").textContent;
      // Tap the answer that is NOT the question
      const wrongLabel = question === "C4" ? "D" : "C";
      const button = screen
        .getAllByRole("button")
        .find((b) => b.textContent === wrongLabel && !b.disabled);
      fireEvent.click(button);
      await advance(900);
    }

    const over = screen.getByTestId("game-over");
    expect(over.dataset.livesLost).toBe("true");

    fireEvent.click(screen.getByText("try-again"));
    await advance(100);

    expect(screen.queryByTestId("game-over")).toBeNull();
    expect(screen.getByTestId("question")).toBeTruthy();
    expect(screen.getByTestId("lives").textContent).toBe("3");
    expect(screen.getByTestId("answered").textContent).toBe("0");
  });
});

describe("NotesRecognitionGame — trail note pool", () => {
  const answerCorrectly = async () => {
    const question = screen.getByTestId("question").textContent;
    const letter = question[0];
    // Tap the base-letter button; flats open a picker, pick the flat there
    const base = screen
      .getAllByRole("button")
      .find((b) => b.textContent.startsWith(letter) && !b.disabled);
    fireEvent.click(base);
    const variant = screen
      .queryAllByRole("button")
      .find((b) => b.textContent === question.slice(0, -1));
    if (variant && variant !== base) fireEvent.click(variant);
    await advance(900);
    return question;
  };

  it("a flats-only node asks only its own notes, from the first question on", async () => {
    const pool = ["Bb3", "Eb3", "Ab3", "Db3"];
    mockLocationState = {
      nodeConfig: { notePool: pool, clef: "bass" },
      enableFlats: true,
    };
    render(<NotesRecognitionGame />);
    await advance(100);

    const seen = new Set();
    for (let i = 0; i < 15; i++) {
      seen.add(screen.getByTestId("question").textContent);
      await answerCorrectly();
    }
    expect([...seen].every((pitch) => pool.includes(pitch))).toBe(true);
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("NotesRecognitionGame — question order", () => {
  it("never shows the same note twice in a row", async () => {
    await startFreePlay({
      clef: "Treble",
      selectedNotes: ["C4", "D4", "E4"],
      timedMode: false,
    });

    let previous = screen.getByTestId("question").textContent;
    for (let i = 0; i < 12; i++) {
      const label = previous[0];
      const button = screen
        .getAllByRole("button")
        .find((b) => b.textContent === label && !b.disabled);
      fireEvent.click(button);
      await advance(900);
      const current = screen.getByTestId("question").textContent;
      expect(current).not.toBe(previous);
      previous = current;
    }
  });
});

describe("NotesRecognitionGame — listen (mic) mode", () => {
  beforeEach(() => {
    mockIsListening = true;
  });

  it("credits a flat question when the same key is played (detector reports sharps)", async () => {
    await startTrail(["Db4"], { enableFlats: true });
    await advance(300);
    expect(screen.getByTestId("question").textContent).toBe("Db4");

    micNote("noteOn", "C#4");

    expect(screen.getByTestId("score").textContent).toBe("5");
    expect(screen.getByTestId("lives").textContent).toBe("3");
  });

  it("gives a hint, not a lost heart, for the right note in the wrong octave", async () => {
    await startTrail(["C4"]);
    await advance(300);

    micNote("noteOn", "C5");

    expect(screen.getByText("games.micMode.octaveHigher")).toBeTruthy();
    expect(screen.getByTestId("lives").textContent).toBe("3");
    expect(screen.getByTestId("answered").textContent).toBe("0");

    // …and the correct octave is still accepted afterwards
    micNote("noteOff", "C5");
    micNote("noteOn", "C4");
    expect(screen.getByTestId("score").textContent).toBe("5");
  });

  it("takes a heart for a genuinely wrong note", async () => {
    await startTrail(["C4"]);
    await advance(300);

    micNote("noteOn", "D4");

    expect(screen.getByTestId("lives").textContent).toBe("2");
    expect(screen.getByTestId("answered").textContent).toBe("1");
  });

  it("waits for the note to be released, then shows the next question", async () => {
    await startTrail(["C4"]);
    await advance(300);

    micNote("noteOn", "C4");
    await advance(1000);
    // Still held: a second note-on must not be scored
    micNote("noteOn", "D4");
    expect(screen.getByTestId("answered").textContent).toBe("1");
    expect(screen.getByTestId("lives").textContent).toBe("3");

    micNote("noteOff", "C4");
    await advance(50);
    await advance(300); // new-question guard

    micNote("noteOn", "C4");
    expect(screen.getByTestId("answered").textContent).toBe("2");
    expect(screen.getByTestId("score").textContent).toBe("10");
  });

  it("moves on by itself if the release is never detected", async () => {
    await startTrail(["C4"]);
    await advance(300);

    micNote("noteOn", "C4");
    await advance(2600); // fallback fires, next question appears
    await advance(300);

    // A fresh, equally loud strike is a new answer
    micNote("noteOn", "C4");
    expect(screen.getByTestId("answered").textContent).toBe("2");
  });

  it("does not score the ringing tail of the previous note against the next question", async () => {
    await startTrail(["C4"]);
    await advance(300);

    micNote("noteOn", "C4", 0.1);
    await advance(700);
    micNote("noteOff", "C4");
    await advance(50); // next question appears
    await advance(400);

    // The string is still ringing and is re-detected, much quieter
    micNote("noteOn", "C4", 0.03);
    expect(screen.getByTestId("answered").textContent).toBe("1");

    // A real new strike counts
    micNote("noteOff", "C4");
    micNote("noteOn", "C4", 0.09);
    expect(screen.getByTestId("answered").textContent).toBe("2");
  });

  it("unlocks the answer buttons when the mic is turned off mid-feedback", async () => {
    // Three notes: the next question is then guaranteed to differ
    const view = await startTrail(["C4", "D4", "E4"]);
    await advance(300);
    const first = screen.getByTestId("question").textContent;

    micNote("noteOn", first);
    expect(wrongButton()).toBeUndefined(); // buttons locked during feedback

    fireEvent.click(screen.getByLabelText("games.actions.stopListening"));
    mockIsListening = false;
    view.rerender(<NotesRecognitionGame />);
    await advance(50);

    expect(screen.getByTestId("question").textContent).not.toBe(first);
    expect(
      screen
        .getAllByRole("button")
        .some((b) => b.textContent === "C" && !b.disabled)
    ).toBe(true);
  });
});
