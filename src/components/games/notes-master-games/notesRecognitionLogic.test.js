import { describe, it, expect } from "vitest";
import {
  pitchToMidi,
  classifyMicNote,
  mergeExtraNotes,
  pickNextNote,
  findNoteForPitch,
  isDecayEcho,
  buildQuestionPool,
} from "./notesRecognitionLogic";
import {
  TREBLE_NOTES,
  BASS_NOTES,
} from "../sight-reading-game/constants/gameSettings";

describe("pitchToMidi", () => {
  it("maps naturals", () => {
    expect(pitchToMidi("C4")).toBe(60);
    expect(pitchToMidi("A4")).toBe(69);
    expect(pitchToMidi("B1")).toBe(35);
  });

  it("treats enharmonic spellings as the same key", () => {
    expect(pitchToMidi("Db4")).toBe(pitchToMidi("C#4"));
    expect(pitchToMidi("Cb4")).toBe(pitchToMidi("B3"));
    expect(pitchToMidi("B#3")).toBe(pitchToMidi("C4"));
    expect(pitchToMidi("E#4")).toBe(pitchToMidi("F4"));
    expect(pitchToMidi("Fb4")).toBe(pitchToMidi("E4"));
  });

  it("returns null for junk", () => {
    expect(pitchToMidi(null)).toBeNull();
    expect(pitchToMidi("H4")).toBeNull();
    expect(pitchToMidi("דו")).toBeNull();
  });
});

describe("classifyMicNote", () => {
  it("credits the exact note", () => {
    expect(classifyMicNote("C4", "C4")).toBe("correct");
  });

  it("credits a flat question played on the same key (detector emits sharps)", () => {
    expect(classifyMicNote("C#4", "Db4")).toBe("correct");
    expect(classifyMicNote("A#3", "Bb3")).toBe("correct");
    expect(classifyMicNote("B3", "Cb4")).toBe("correct");
    expect(classifyMicNote("C4", "B#3")).toBe("correct");
    expect(classifyMicNote("F4", "E#4")).toBe("correct");
  });

  it("flags the right note in the wrong octave instead of a wrong answer", () => {
    expect(classifyMicNote("C5", "C4")).toBe("octaveHigher");
    expect(classifyMicNote("C3", "C4")).toBe("octaveLower");
    expect(classifyMicNote("C#5", "Db4")).toBe("octaveHigher");
    expect(classifyMicNote("C2", "C4")).toBe("octaveLower");
  });

  it("marks a different key as wrong", () => {
    expect(classifyMicNote("D4", "C4")).toBe("wrong");
    expect(classifyMicNote("C#4", "C4")).toBe("wrong");
    expect(classifyMicNote(null, "C4")).toBe("wrong");
  });
});

describe("mergeExtraNotes", () => {
  const C4 = { note: "דו", pitch: "C4", __clef: "treble" };
  const C5 = { note: "דו", pitch: "C5" };

  it("keeps an extra note that shares a name with a pool note in another octave", () => {
    const merged = mergeExtraNotes([C4], [C5], "treble");
    expect(merged.map((n) => n.pitch)).toEqual(["C4", "C5"]);
    expect(merged[1].__clef).toBe("treble");
  });

  it("does not duplicate a pitch already in the pool", () => {
    expect(mergeExtraNotes([C4], [{ ...C4 }], "treble")).toHaveLength(1);
  });

  it("does not mutate the base pool", () => {
    const base = [C4];
    mergeExtraNotes(base, [C5], "treble");
    expect(base).toHaveLength(1);
  });
});

describe("pickNextNote", () => {
  const pool = [{ pitch: "C4" }, { pitch: "D4" }, { pitch: "E4" }];

  it("never repeats the previous note when another is available", () => {
    for (let i = 0; i < 200; i++) {
      expect(pickNextNote(pool, { pitch: "D4" }).pitch).not.toBe("D4");
    }
  });

  it("repeats when the pool has a single note", () => {
    expect(pickNextNote([{ pitch: "C4" }], { pitch: "C4" }).pitch).toBe("C4");
  });

  it("may repeat with two notes, so they do not simply alternate", () => {
    const two = [{ pitch: "C4" }, { pitch: "D4" }];
    expect(pickNextNote(two, { pitch: "C4" }, () => 0).pitch).toBe("C4");
    expect(pickNextNote(two, { pitch: "C4" }, () => 0.99).pitch).toBe("D4");
  });

  it("picks from the whole pool when there is no previous note", () => {
    expect(pickNextNote(pool, null, () => 0).pitch).toBe("C4");
    expect(pickNextNote(pool, null, () => 0.99).pitch).toBe("E4");
  });

  it("returns undefined for an empty pool", () => {
    expect(pickNextNote([], null)).toBeUndefined();
  });
});

describe("findNoteForPitch", () => {
  const all = [
    { note: "דו", pitch: "C4" },
    { note: "רה♭", pitch: "Db4" },
    { note: "דו♯", pitch: "C#4" },
  ];

  it("prefers the spelling shown on screen", () => {
    expect(findNoteForPitch("C#4", [all[1]], all)).toBe(all[1]);
  });

  it("falls back to the exact spelling in the full table", () => {
    expect(findNoteForPitch("C#4", [], all)).toBe(all[2]);
  });

  it("returns null when nothing matches", () => {
    expect(findNoteForPitch("G7", [], all)).toBeNull();
  });
});

describe("isDecayEcho", () => {
  const last = { pitch: "C4", level: 0.1, time: 1000 };

  it("ignores a quieter re-trigger of the note that was just scored", () => {
    expect(
      isDecayEcho({ pitch: "C4", audioLevel: 0.03, time: 1800 }, last)
    ).toBe(true);
  });

  it("accepts a real re-strike at similar volume", () => {
    expect(
      isDecayEcho({ pitch: "C4", audioLevel: 0.09, time: 1800 }, last)
    ).toBe(false);
  });

  it("accepts a different note", () => {
    expect(
      isDecayEcho({ pitch: "D4", audioLevel: 0.01, time: 1800 }, last)
    ).toBe(false);
  });

  it("stops applying once the note has had time to die away", () => {
    expect(
      isDecayEcho({ pitch: "C4", audioLevel: 0.03, time: 6000 }, last)
    ).toBe(false);
  });

  it("is off when nothing has been scored yet", () => {
    expect(
      isDecayEcho(
        { pitch: "C4", audioLevel: 0.03, time: 1800 },
        { pitch: null, level: 0, time: 0 }
      )
    ).toBe(false);
  });
});

describe("buildQuestionPool", () => {
  const trebleNotes = TREBLE_NOTES;
  const bassNotes = BASS_NOTES;
  const pitches = (pool) => pool.map((n) => n.pitch).sort();

  it("fixed session: asks exactly the node's notes, including flats-only nodes", () => {
    const pool = buildQuestionPool({
      clef: "bass",
      trebleNotes,
      bassNotes,
      // what settings normalization leaves of an all-flats node: nothing
      selectedNotes: [],
      enableFlats: true,
      exactPitches: ["Bb3", "Eb3", "Ab3", "Db3"],
    });
    expect(pitches(pool)).toEqual(["Ab3", "Bb3", "Db3", "Eb3"]);
  });

  it("fixed session: an accidental the node has not revealed yet stays out", () => {
    const pool = buildQuestionPool({
      clef: "treble",
      trebleNotes,
      bassNotes,
      selectedNotes: ["F4"],
      enableSharps: true,
      exactPitches: ["F4"], // F#4 is the hidden focus note
    });
    expect(pitches(pool)).toEqual(["F4"]);
  });

  it("free play: selected naturals only, when accidentals are off", () => {
    const pool = buildQuestionPool({
      clef: "Treble",
      trebleNotes,
      bassNotes,
      selectedNotes: ["C4", "D4"],
    });
    expect(pitches(pool)).toEqual(["C4", "D4"]);
  });

  it("free play: sharps toggle adds the sharps of the selected naturals", () => {
    const pool = buildQuestionPool({
      clef: "Treble",
      trebleNotes,
      bassNotes,
      selectedNotes: ["C4", "D4"],
      enableSharps: true,
    });
    expect(pitches(pool)).toEqual(["C#4", "C4", "D#4", "D4"]);
  });

  it("free play, both clefs: clef-qualified selection keeps the clefs apart", () => {
    const pool = buildQuestionPool({
      clef: "Both",
      trebleNotes,
      bassNotes,
      selectedNotes: ["treble:C4", "bass:C3"],
    });
    expect(pool.map((n) => `${n.__clef}:${n.pitch}`).sort()).toEqual([
      "bass:C3",
      "treble:C4",
    ]);
  });

  it("free play: empty selection means the whole clef", () => {
    const pool = buildQuestionPool({
      clef: "Treble",
      trebleNotes,
      bassNotes,
      selectedNotes: [],
    });
    expect(pool).toHaveLength(trebleNotes.length);
  });
});
