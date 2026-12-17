/**
 * Pure game logic for NotesRecognitionGame, kept out of the component so it
 * can be unit-tested without rendering the game.
 */

const LETTER_SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * Pitch name → MIDI number. Accepts every spelling the note tables use
 * ("C4", "C#4", "Db4", "E#4", "Cb4", "B#3"), so enharmonic spellings of the
 * same piano key compare equal (Db4 === C#4, Cb4 === B3, B#3 === C4).
 *
 * @param {string} pitch
 * @returns {number|null}
 */
export function pitchToMidi(pitch) {
  if (!pitch) return null;
  const match = String(pitch)
    .trim()
    .match(/^([A-Ga-g])([#b]?)(-?\d+)$/);
  if (!match) return null;
  const [, letter, accidental, octave] = match;
  const offset = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return (
    LETTER_SEMITONES[letter.toUpperCase()] + offset + (Number(octave) + 1) * 12
  );
}

/**
 * Compare a mic-detected pitch with the note being asked.
 *
 * - "correct": the same piano key, whatever its spelling.
 * - "octaveHigher" / "octaveLower": the right key in the wrong octave — the
 *   child played higher/lower than the target. Not scored; the game hints.
 * - "wrong": a different key.
 *
 * @param {string} detectedPitch - e.g. "C#4" (the detector emits sharps only)
 * @param {string} targetPitch - e.g. "Db4"
 * @returns {"correct"|"octaveHigher"|"octaveLower"|"wrong"}
 */
export function classifyMicNote(detectedPitch, targetPitch) {
  const detected = pitchToMidi(detectedPitch);
  const target = pitchToMidi(targetPitch);
  if (detected == null || target == null) return "wrong";
  if (detected === target) return "correct";
  if ((detected - target) % 12 === 0) {
    return detected > target ? "octaveHigher" : "octaveLower";
  }
  return "wrong";
}

const pitchOf = (note) => note?.pitch || note?.englishName || null;

/**
 * Add auto-grow extra notes to the question pool. De-duplicated by pitch, not
 * by note name: the name has no octave, so C5 must not be dropped just because
 * C4 is already in the pool.
 */
export function mergeExtraNotes(baseNotes, extraNotes, defaultClef) {
  const merged = [...baseNotes];
  const seen = new Set(merged.map(pitchOf));
  for (const extra of extraNotes || []) {
    const pitch = pitchOf(extra);
    if (!extra || seen.has(pitch)) continue;
    seen.add(pitch);
    merged.push({ ...extra, __clef: extra.__clef || defaultClef });
  }
  return merged;
}

/**
 * Pick the next question. With three or more notes it never repeats the
 * previous one. With two it may: forbidding repeats there would make the
 * notes strictly alternate, and the child could answer without reading.
 */
export function pickNextNote(pool, previousNote, random = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) return undefined;
  const previousPitch = pitchOf(previousNote);
  const candidates =
    previousPitch == null || pool.length < 3
      ? pool
      : pool.filter((note) => pitchOf(note) !== previousPitch);
  const source = candidates.length > 0 ? candidates : pool;
  return source[Math.floor(random() * source.length)];
}

/**
 * Find the note-table entry for a mic-detected pitch, so the game can show the
 * child what it heard and highlight the matching answer button. Prefers a note
 * currently on screen, then any spelling in the full table.
 */
export function findNoteForPitch(detectedPitch, preferredNotes, allNotes) {
  const midi = pitchToMidi(detectedPitch);
  if (midi == null) return null;
  const sameKey = (note) => pitchToMidi(pitchOf(note)) === midi;
  return (
    (preferredNotes || []).find(sameKey) ||
    (allNotes || []).find((note) => pitchOf(note) === detectedPitch) ||
    (allNotes || []).find(sameKey) ||
    null
  );
}

/**
 * A ringing piano string can dip under the mic gate and come back, which the
 * detector reports as a brand-new note. Such an echo is quieter than the
 * strike that caused it; a real re-strike is not. True when a note-on should
 * be ignored as the tail of the note that was just scored.
 *
 * @param {{ pitch: string, audioLevel?: number, time: number }} event
 * @param {{ pitch: string|null, level: number, time: number }} lastScored
 */
export function isDecayEcho(
  event,
  lastScored,
  { windowMs = 4000, levelRatio = 0.6 } = {}
) {
  if (!lastScored?.pitch || !event?.pitch) return false;
  if (pitchToMidi(event.pitch) !== pitchToMidi(lastScored.pitch)) return false;
  if (event.time - lastScored.time > windowMs) return false;
  if (!(lastScored.level > 0) || !(event.audioLevel > 0)) return false;
  return event.audioLevel < lastScored.level * levelRatio;
}

const isAccidental = (pitch) => /[#b]/.test(String(pitch || ""));
const naturalOf = (pitch) => String(pitch || "").replace(/[#b]/, "");

/** Every note of the chosen clef(s), tagged with the clef it is drawn in. */
export function getNotesForClef(clef, trebleNotes, bassNotes) {
  const clefKey = String(clef || "Treble").toLowerCase();
  const tag = (notes, clefTag) =>
    notes.map((note) => ({ ...note, __clef: clefTag }));
  if (clefKey === "bass") return tag(bassNotes, "bass");
  if (clefKey === "both") {
    return [...tag(trebleNotes, "treble"), ...tag(bassNotes, "bass")];
  }
  return tag(trebleNotes, "treble");
}

/**
 * The notes a session can ask — the single source for the first question,
 * every following question, the answer buttons and sound preloading.
 *
 * Fixed sessions (trail node, daily challenge) pass `exactPitches`: the pool
 * is exactly those pitches. This matters because settings selections are
 * natural-only — run through them, a node teaching only flats would fall back
 * to "every natural note", and a node's accidentals could show up before the
 * node reveals them.
 *
 * Free play passes the normalized natural selection plus the sharps/flats
 * toggles: an accidental is asked when its natural is selected.
 */
export function buildQuestionPool({
  clef,
  trebleNotes,
  bassNotes,
  selectedNotes,
  enableSharps = false,
  enableFlats = false,
  exactPitches = null,
}) {
  const clefKey = String(clef || "Treble").toLowerCase();
  const notes = getNotesForClef(clef, trebleNotes, bassNotes);

  if (Array.isArray(exactPitches) && exactPitches.length > 0) {
    const exact = new Set(exactPitches);
    const fixed = notes.filter((note) => exact.has(note.pitch));
    if (fixed.length > 0) return fixed;
  }

  if (!Array.isArray(selectedNotes) || selectedNotes.length === 0) return notes;

  const selected = new Set(selectedNotes);
  const id = (note, pitch) =>
    clefKey === "both" ? `${note.__clef}:${pitch}` : pitch;

  return notes.filter((note) => {
    const pitch = note.pitch;
    if (selected.has(id(note, pitch))) return true;
    if (!isAccidental(pitch)) return false;
    const allowed =
      (pitch.includes("#") && enableSharps) ||
      (pitch.includes("b") && enableFlats);
    return allowed && selected.has(id(note, naturalOf(pitch)));
  });
}
