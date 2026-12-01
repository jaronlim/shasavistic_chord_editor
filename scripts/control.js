import { MAX_DIMENSION } from './utils.js';
import { projectSettings, settings, takeLegacyProjectSettings } from './settings.js'
import { build1dAscentSymbol } from './defs.js';
import { drawChord, drawSection, freqToSvgY, getChordX, rawToSvgCoords, reloadViewport, svgYToFreq, viewport, viewportContainer } from './renderer.js';
import { activeProject, Section, Chord, Pitch, Project, KeyArea, IntervalBar } from './chord.js';
import { syncInputs } from './settings-ui.js';
import { setVolume, soundChord } from './sound.js';

export let inputSelections = {
    /** @type {'interval'|'pitch'} */
    inputMode: 'interval',
    dim: 2,
    dir: 1
}

/**
 * @type {{x:number,y:number,section:Section|null,chord:Chord|null,newChord:boolean,nearestPitchMonzo:Array<number>|undefined,pitch:Pitch|null,nearestRulerLine:{monzo:Array<number>|undefined,octaveDistance:number|undefined}|undefined}}
 * */
let hoverInfo;
let previewChord;
let previewNewChord;
let previewEditPitch;

export function handleMouseMove(offsetX, offsetY) {
    const coords = rawToSvgCoords(offsetX, offsetY);
    hoverInfo = getInfoAtPosition(coords.x, coords.y);

    refreshHoverPreview();
}

export function handleMouseClick(offsetX=undefined, offsetY=undefined) {
    const coords = rawToSvgCoords(offsetX, offsetY);
    const info = offsetX === undefined || offsetY === undefined ? hoverInfo : getInfoAtPosition(coords.x, coords.y)

    refreshPreview(coords.x, coords.y, info);

    if (getInputtableYDelta(info) > settings.nullInputDistance) {
        clearPreview();
        const chord = info?.chord ?? new Chord(info?.nearestRulerLine?.monzo);
        if (chord.pitches.length > 0) soundChord(chord, true, info?.section);
        return;
    }

    switch(inputSelections.inputMode) {
        case 'interval':
            const chord = inputInterval(info);
            soundChord(chord);
            break;
        case 'pitch':
            inputEditPitch(info);
            if (info.chord) soundChord(info.chord);
            break;
    }
}

/**
 * Get the vertical distance from the click to the object that would receive input.
 * @param {{x:number,y:number,section:Section|null,chord:Chord|null,newChord:boolean,nearestPitchMonzo:Array<number>|undefined,pitch:Pitch|null,nearestRulerLine:{monzo:Array<number>|undefined,octaveDistance:number|undefined}|undefined}} info
 */
function getInputtableYDelta(info) {
    if (!info || !info.section) return Infinity;

    if (info.chord && info.pitch) {
        return Math.abs(info.y - freqToSvgY(info.pitch.getFrequency({section: info.section})));
    }

    return (info.nearestRulerLine?.octaveDistance ?? Infinity) * settings.octaveScale;
}

/**
 * Refresh the preview at the last hovered position when it can receive input.
 */
function refreshHoverPreview() {
    if (!hoverInfo) return;

    if (getInputtableYDelta(hoverInfo) > settings.nullInputDistance) {
        clearPreview();
        return;
    }

    refreshPreview(hoverInfo.x, hoverInfo.y, hoverInfo);
}

/**
 * Input the interval on a chord or the background ruler, and return the chord
 * @param {{x:number,y:number,section:Section|null,chord:Chord|null,newChord:boolean,nearestPitchMonzo:Array<number>|undefined,pitch:Pitch|null,nearestRulerLine:{monzo:Array<number>|undefined,octaveDistance:number|undefined}|undefined}} info
 */
function inputInterval(info) {
    let chord;
    if (info.chord) {
        chord = info.chord;
        info.chord.acceptPreviewElements();
    } else {
        chord = new Chord(info.nearestRulerLine.monzo);
        info.section.addChord(chord);
        chord.inputInterval(chord.rootMonzo, inputSelections.dim, inputSelections.dir === 1);
    }
    info.section.refitKeyArea();
    drawSection(info.section);
    return chord;
}

/**
 * @param {{x:number,y:number,section:Section|null,chord:Chord|null,newChord:boolean,nearestPitchMonzo:Array<number>|undefined,pitch:Pitch|null,nearestRulerLine:{monzo:Array<number>|undefined,octaveDistance:number|undefined}|undefined}} info
 */
function inputEditPitch(info) {
    if (info.pitch) {
        const x = getChordX(info.chord);
        const left = x + info.pitch.leftOffset;
        const right = x + settings.chordWidth + info.pitch.rightOffset;
        const center = (left + right) / 2;

        if (info.x < center) {
            info.pitch.isLowOpacity = !info.pitch.isLowOpacity;
        } else {
            info.pitch.isDashed = !info.pitch.isDashed;
            info.pitch.isSounding = !info.pitch.isDashed;
        }

        info.pitch.showEditingOptions = false;
        
        drawSection(info.section);
    }
}

export function handleKeyPress(key) {
    refreshHoverInfo();
    const hotkeys = settings.hotkeys;
    
    for (let i = 0; i < hotkeys.selectDimension.length; i++) {
        if (key === hotkeys.selectDimension[i]) {
            setSelectedDim(i);
            refreshHoverPreview();
            return;
        }
    }

    if (key === hotkeys.selectAscent) {
        setSelectedDir(1);
        refreshHoverPreview();
    }

    if (key === hotkeys.selectDescent) {
        setSelectedDir(-1);
        refreshHoverPreview();
    }

    if (key === hotkeys.switchDirection) {
        setSelectedDir(inputSelections.dir * -1);
        refreshHoverPreview();
    }

    if (key === hotkeys.selectPitchEditor) {
        setInputMode('pitch');
    }
}

/**
 * @param {'pitch'|'interval'} mode
 */
export function setInputMode(mode) {
    console.assert(mode === 'pitch' || mode === 'interval');
    inputSelections.inputMode = mode;
    const pitchEditButton = document.getElementById('pitch-editor-button');
    switch (mode) {
        case 'pitch':
            const dimButtons = document.querySelectorAll('.axis-button');
            dimButtons.forEach((el) => {
                el.classList.remove('selected-button');
            });
            pitchEditButton.classList.add('selected-button');
            break;
        case 'interval':
            pitchEditButton.classList.remove('selected-button');
            const newSelectedButton = document.getElementById(`button-${inputSelections.dim}d`);
            newSelectedButton.classList.add('selected-button');
            break;
    }
}

export function setSelectedDim(dim) {
    console.assert(0 <= dim && dim <= MAX_DIMENSION, `Invalid dim: ${dim}`);
    inputSelections.dim = dim;

    const dimButtons = document.querySelectorAll('.axis-button');
    dimButtons.forEach((el) => {
        el.classList.remove('selected-button');
        // todo: no need to 'for each' remove class selected-button
        // because there's only one.
    });
    const newSelectedButton = document.getElementById(`button-${dim}d`);
    newSelectedButton.classList.add('selected-button');

    setInputMode('interval');
}

export function setSelectedDir(dir) {
    console.assert(dir == -1 || dir == 1, `Invalid dir: ${dir}`);
    inputSelections.dir = dir;
    
    const ascentButton = document.getElementById('button-ascent');
    const descentButton = document.getElementById('button-descent');
    if (dir == 1) {
        ascentButton.classList.add('selected-button');
        descentButton.classList.remove('selected-button');
    } else {
        ascentButton.classList.remove('selected-button');
        descentButton.classList.add('selected-button');
    }
}

/**
 * @param {number} svgX
 * @param {number} svgY
 */
function getInfoAtPosition(svgX, svgY) {
    let info = {
        x: svgX,
        y: svgY,
        /** @type {Section | null} */
        section: null,
        /** @type {Chord | null} */
        chord: null,
        /** @type {boolean | null} */
        beyondChords: false,
        /** @type {Array<number> | undefined} */
        nearestPitchMonzo: undefined,
        /** @type {Pitch | null} */
        pitch: null,
        /** @type {{monzo: number[], octaveDistance: number} | undefined} */
        nearestRulerLine: undefined,
    };

    if (!svgX || !svgY) return info;

    // section
    if (activeProject.sections.length === 0) {
        info.section = null;
        return info;
    }
    let runningWidth = 0;
    for (let section of activeProject.sections) {
        runningWidth += section.getWidth();
        if (runningWidth > svgX) {
            runningWidth -= section.getWidth();
            info.section = section;
            break;
        }
    }
    if (info.section === null) {
        info.section = activeProject.sections[activeProject.sections.length - 1];
        runningWidth -= activeProject.sections[activeProject.sections.length - 1].getWidth();
    }

    // chord
    for (let chord of info.section.chords) {
        runningWidth += chord.getWidth() + settings.chordSpacing;
        if (runningWidth > svgX) {
            runningWidth -= chord.getWidth();
            info.chord = chord;
            break;
        }
    }
    if (info.chord === null) {
        info.beyondChords = true;
    }

    // pitch (not preview=1)
    let positionRatio = svgYToFreq(svgY) / info.section.keyArea.referenceFreq;
    if (info.chord) {
        info.nearestPitchMonzo = Infinity;
        for (let pitch of info.chord.pitches) {
            if (pitch.previewType !== 0) continue;
            let pitchRatio = pitch.getRatio();
            if (Math.abs(pitchRatio - positionRatio) < info.nearestPitchMonzo) {
                info.nearestPitchMonzo = Math.abs(pitchRatio - positionRatio);
                info.pitch = pitch;
            }
        }
    }
    info.nearestRulerLine = info.section.keyArea.closestMonzoFromRatio(positionRatio);

    return info;
}

/**
 * Refresh the hoverInfo using the previously stored position
 */
function refreshHoverInfo() {
    hoverInfo = getInfoAtPosition(hoverInfo.x, hoverInfo.y);
}

/**
 * Remove any preview pitches and intervals currently drawn.
 */
function clearPreview() {
    if (previewChord) {
        previewChord.rejectPreviewElements();
        drawChord(previewChord);
        previewChord = null;
        previewNewChord = null;
    }
}

/**
 * Delete preview pitches and intervals and set new ones (if applicable).
 * @param {number} svgX
 * @param {number} svgY
 * @param {{x:number,y:number,section:Section|null,chord:Chord|null,newChord:boolean,nearestPitchMonzo:Array<number>|undefined,pitch:Pitch|null,nearestRulerLine:{monzo:Array<number>|undefined,octaveDistance:number|undefined}|undefined}} knownInfo
 */
export function refreshPreview(svgX=undefined, svgY=undefined, knownInfo=undefined) {
    const info = knownInfo ? knownInfo : getInfoAtPosition(svgX, svgY);
    clearPreview();
    
    if (info.chord) {
        previewChord = info.chord;
        switch (inputSelections.inputMode) {
            case 'interval':
                if (info.pitch) {
                    info.chord.setPreviewInterval(info.pitch.monzo, inputSelections.dim, inputSelections.dir === 1);
                } else {
                    info.chord.setPreviewInterval(info.nearestRulerLine.monzo, inputSelections.dim, inputSelections.dir === 1);
                }
                break;
            case 'pitch':
                if (info.pitch) {
                    info.pitch.showEditingOptions = true;
                }
                break;  
        }
        drawChord(info.chord);
    }

    if (inputSelections.inputMode === 'pitch') return;

    if (info.beyondChords) {
        previewNewChord = new Chord(info.nearestRulerLine.monzo);
        const rootPitch = previewNewChord.pitches[0];
        rootPitch.previewType = 1;
        previewNewChord.setPreviewInterval(rootPitch.monzo, inputSelections.dim, inputSelections.dir === 1);

        let previewX = info.section.chords.length > 0
            ? getChordX(info.section.chords[info.section.chords.length - 1]) + settings.chordWidth + settings.chordSpacing
            : settings.leftPadding;

        drawChord(previewNewChord, previewX, {section:info.section});
        previewChord = previewNewChord;
    } else {

    }
}

let volumeSetting = 2;
/**
 * Set the volume and update the image on the button
 */
export function handleVolumeButtonClick() {
    const volumeButton = document.getElementById('volume-button');
    volumeSetting -= 1;
    if (volumeSetting < 0) volumeSetting = 2;
    if (volumeSetting === 2) {
        setVolume(0);
        volumeButton.firstElementChild.setAttribute('src', 'images/volume-2.png')
    } else if (volumeSetting === 1) {
        setVolume(-18);
        volumeButton.firstElementChild.setAttribute('src', 'images/volume-1.png')
    } else {
        setVolume(-Infinity);
        volumeButton.firstElementChild.setAttribute('src', 'images/volume-0.png')
    }
}

/**
 * Save the project
 * @param {Project} project
 */
export async function saveProjectAsFile(project) {
    const file = new Blob([JSON.stringify(project)], {type: 'json'});

    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = 'shasavistic_' + project.meta.title + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    a.remove();
}

export async function loadProjectFromFile() {
    if (!confirm('This will clear the existing project. Load from file?')) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        const data = JSON.parse(await file.text());
        const settingsData = data.settings ?? data.projectSettings ?? takeLegacyProjectSettings() ?? projectSettings;
        const project = new Project(data.meta?.title, data.meta?.desc, settingsData);
        project.sections = (data.sections ?? []).map(s => {
            const section = new Section(reviveKeyArea(s.keyArea));
            section.chords = (s.chords ?? []).map(reviveChord);
            return section;
        });
        build1dAscentSymbol();
        recomputeFinalSectionRightBuffer();
        reloadViewport();
        syncInputs();
    };
    input.click();
}

export function recomputeFinalSectionRightBuffer() {
    settings.finalSectionRightBuffer = viewportContainer.clientWidth - settings.chordWidth - settings.leftPadding - settings.rightPadding;
}

export function resetProject(warn = true) {
    if (warn) if (!confirm('Clear the existing project?')) return;
    let project = new Project(undefined, undefined, takeLegacyProjectSettings());
    let colorDimension = parseInt(prompt("Choose a dimension for the background ruler\n(valid values: 3, 4, 5, 6, 7)", "3"));
    project.addSection(new Section(new KeyArea(261.63, [2], [colorDimension])));
    build1dAscentSymbol();
    recomputeFinalSectionRightBuffer();
    reloadViewport();
    syncInputs();
}


function reviveKeyArea(data) {
    const keyArea = new KeyArea(data.referenceFreq, data.primaryAxes, data.secondaryAxes, data.tonicMonzo);
    return Object.assign(keyArea, data);
}

function reviveChord(data) {
    const chord = new Chord();
    Object.assign(chord, data);
    chord.pitches = (data.pitches ?? []).map(p => Object.assign(new Pitch(p.monzo), p));
    chord.bars = (data.bars ?? []).map(b => Object.assign(new IntervalBar(b.baseMonzo, b.dim, b.isAscending), b));
    return chord;
}