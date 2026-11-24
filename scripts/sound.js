import { Chord } from "./chord.js";
import { monzoToFreq } from "./utils.js";

const vol = new Tone.Volume(0).toDestination();
// Keeps the upper partials present without letting them get brittle.
const filter = new Tone.Filter(6000, "lowpass").connect(vol);

// Additive sine partials, layered like a piano string: the fundamental is
// strong and sustained, while higher overtones are quieter and decay faster.
const partials = [
    { ratio: 1,     level: -6,  envelope: { attack: 0.005, decay: 1.5,  sustain: 0.9, release: 1.2 } },
    { ratio: 2, level: -10, envelope: { attack: 0.003, decay: 1.1,  sustain: 0.4, release: 0.9 } },
    { ratio: 3, level: -14, envelope: { attack: 0.002, decay: 0.9, sustain: 0.3, release: 0.6 } },
    { ratio: 4, level: -16, envelope: { attack: 0.002, decay: 0.8,  sustain: 0.25,    release: 0.4 } },
    { ratio: 5, level: -22, envelope: { attack: 0.002, decay: 0.7,  sustain: 0.25,    release: 0.4 } },
    { ratio: 6, level: -20, envelope: { attack: 0.002, decay: 0.5,  sustain: 0.2,    release: 0.3 } },
    { ratio: 7, level: -22, envelope: { attack: 0.002, decay: 0.3,  sustain: 0.1,    release: 0.2 } },
];

const synths = partials.map(({ ratio, level, envelope }) => {
    const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sine" },
        envelope,
    }).connect(filter);
    synth.volume.value = level;
    return { synth, ratio };
});

let volume = 30;

export function setVolume(v) {
    vol.volume.value = v;
}

/**
 * @param {Chord} chord 
 * @param {boolean} stopCurrent 
 * @param {object|undefined} knownSection 
 */
export function soundChord(chord, stopCurrent=true, knownSection=undefined) {
    if (stopCurrent) {
        for (const { synth } of synths) {
            synth.releaseAll();
        }
    }

    for (let pitch of chord.pitches) {
        if (pitch.isSounding) {
            makeSound(pitch.getFrequency({section: knownSection}, true))
        }
    }
}

function makeSound(freq) {
    for (const { synth, ratio } of synths) {
        synth.triggerAttackRelease(freq * ratio, "2n");
    }
}

