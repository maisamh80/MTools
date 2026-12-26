import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const TYPE = "MToolsBranchExecution";
const ROW_HEIGHT = 32;
const SOUNDS_ENABLED = "MTools.BranchExecution.FinishSound";
const FINISH_TONE = "MTools.BranchExecution.FinishTone";
const CANCEL_TONE = "MTools.BranchExecution.CancelTone";
const SOUND_VOLUME = "MTools.BranchExecution.Volume";
const DEFAULT_SOUND_VOLUME = 80;
const REFERENCE_SOUND_VOLUME = 80;
const MAX_SOUND_VOLUME = 100;
const MAX_SOUND_GAIN = 1.4;
const DEFAULT_FINISH_TONE = "bright";
const DEFAULT_CANCEL_TONE = "soft";
const TONES = {
    // Notes are [start time, frequency, gain, decay length].
    bright: {name: "Bright Chime", duration: 1.04, notes: [
        [0, 523.25, 0.28, 0.40],
        [0.115, 659.25, 0.30, 0.48],
        [0.25, 783.99, 0.37, 0.79],
        [0.25, 392, 0.12, 0.77],
    ]},
    crystal: {name: "Crystal Tap", duration: 0.68, notes: [
        [0, 659.25, 0.28, 0.24],
        [0.075, 987.77, 0.23, 0.28],
        [0.19, 1318.51, 0.27, 0.49],
        [0.19, 659.25, 0.12, 0.43],
    ]},
    soft: {name: "Soft Landing", duration: 0.96, notes: [
        [0, 440, 0.28, 0.44],
        [0.16, 349.23, 0.27, 0.48],
        [0.33, 293.66, 0.32, 0.63],
        [0.33, 146.83, 0.11, 0.62],
    ]},
};
const submissions = new WeakMap();
const activeJobs = new Map();
let statusCheck;
let soundContext;
let soundReady;
let previewSource;
const soundBuffers = new Map();

const RUN_STYLE = `
.mtools-branch-controls{display:flex;direction:ltr;align-items:stretch;gap:5px;width:100%;height:32px;min-width:0;box-sizing:border-box;overflow:hidden}
.mtools-branch-controls [hidden]{display:none!important}
.mtools-branch-controls button,.mtools-branch-clock{display:flex;align-items:center;justify-content:center;gap:5px;min-width:0;height:100%;box-sizing:border-box;border:1px solid transparent;border-radius:6px;overflow:hidden;white-space:nowrap}
.mtools-branch-controls button{padding:0 5px;font:12px system-ui,sans-serif;cursor:pointer}
.mtools-branch-controls button:focus-visible{outline:2px solid #fff;outline-offset:-3px}
.mtools-branch-controls button:disabled{opacity:.65;cursor:wait}
.mtools-branch-controls .mtools-branch-run{flex:1;background:#0b8ff6;color:#fff;border-color:#269ef8}
.mtools-branch-run:hover{background:#087dd7}
.mtools-branch-run::before{content:"";width:0;height:0;border-block:4px solid transparent;border-left:6px solid currentColor}
.mtools-branch-clock{flex:0 0 calc(8ch + 12px);background:#15100b;border-color:#a85b20;color:#ffc380;text-shadow:0 0 6px #9f4318;font:600 13px ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}
.mtools-branch-controls .mtools-branch-cancel{flex:1 1 0;background:#ff9a3c;color:#271403;border-color:#ffb465}
.mtools-branch-cancel:hover:not(:disabled){background:#ffad5c}
.mtools-branch-cancel::before{content:"";flex:0 0 7px;height:7px;border-radius:1px;background:currentColor}
.mtools-branch-cancel span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.mtools-sound-select{min-width:11rem;padding:4px 8px;border:1px solid currentColor;border-radius:6px;background:Field;color:FieldText;font:inherit;cursor:pointer}
.mtools-sound-select:focus-visible{outline:2px solid #269ef8;outline-offset:2px}
.mtools-sound-volume{display:flex;align-items:center;gap:8px;width:11rem}
.mtools-sound-volume input{flex:1;min-width:0;accent-color:#269ef8;cursor:pointer}
.mtools-sound-volume input:focus-visible{outline:2px solid #269ef8;outline-offset:2px}
.mtools-sound-volume span{min-width:4ch;text-align:right;font-variant-numeric:tabular-nums}
`;

function elapsedTime(startedAt) {
    const seconds = Math.floor((performance.now() - startedAt) / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    return [hours, minutes, seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
}

function normalizeTone(value, fallback, allowOff = false) {
    return Object.hasOwn(TONES, value) || (allowOff && value === "off") ? value : fallback;
}

function selectedTone(outcome) {
    const settings = app.ui.settings;
    if (settings.getSettingValue(SOUNDS_ENABLED) !== true) return "off";
    if (outcome === "completed") {
        return normalizeTone(settings.getSettingValue(FINISH_TONE), DEFAULT_FINISH_TONE);
    }
    if (outcome === "cancelled") {
        return normalizeTone(settings.getSettingValue(CANCEL_TONE), DEFAULT_CANCEL_TONE, true);
    }
    return "off";
}

function createSoundBuffer(context, tone) {
    const sampleRate = 44100;
    const buffer = context.createBuffer(1, Math.floor(sampleRate * tone.duration), sampleRate);
    const samples = buffer.getChannelData(0);
    for (const [start, frequency, gain, duration] of tone.notes) {
        const offset = Math.round(start * sampleRate);
        const length = Math.min(Math.floor(duration * sampleRate), samples.length - offset);
        for (let index = 0; index < length; index++) {
            const time = index / sampleRate;
            const phase = 2 * Math.PI * frequency * time;
            const envelope = Math.min(1, time / 0.012) * Math.min(1, (duration - time) / 0.18);
            const body = Math.sin(phase);
            const overtone = 0.20 * Math.sin(2 * phase) * Math.exp(-7 * time);
            const shimmer = 0.07 * Math.sin(3.01 * phase) * Math.exp(-14 * time);
            samples[offset + index] += gain * envelope * Math.exp(-5 * time) * (body + overtone + shimmer);
        }
    }
    return buffer;
}

function prepareSound() {
    if (!globalThis.AudioContext) return;
    // Resume during the user's click so the browser can play the sound later.
    try {
        soundContext ??= new AudioContext();
        if (soundContext.state === "suspended") {
            soundReady = soundContext.resume().catch(error => console.debug("[MTools] Audio unavailable", error));
        }
    } catch (error) {
        console.debug("[MTools] Audio unavailable", error);
    }
}

function normalizeVolume(value) {
    return Number.isFinite(value) ? Math.max(0, Math.min(MAX_SOUND_VOLUME, value)) : DEFAULT_SOUND_VOLUME;
}

function volumeGain(value) {
    const volume = normalizeVolume(value);
    if (volume <= REFERENCE_SOUND_VOLUME) return volume / REFERENCE_SOUND_VOLUME;
    const boost = (volume - REFERENCE_SOUND_VOLUME) / (MAX_SOUND_VOLUME - REFERENCE_SOUND_VOLUME);
    return 1 + boost * (MAX_SOUND_GAIN - 1);
}

async function playTone(toneId, preview = false, previewVolume) {
    if (!soundContext || !Object.hasOwn(TONES, toneId)) return;
    await soundReady;
    if (soundContext.state !== "running") return;
    const volume = volumeGain(previewVolume ?? app.ui.settings.getSettingValue(SOUND_VOLUME));
    try {
        if (preview) {
            previewSource?.stop();
            previewSource = undefined;
        }
        if (volume === 0) return;
        const sound = soundContext.createBufferSource();
        if (!soundBuffers.has(toneId)) soundBuffers.set(toneId, createSoundBuffer(soundContext, TONES[toneId]));
        sound.buffer = soundBuffers.get(toneId);
        const gain = soundContext.createGain();
        gain.gain.value = volume;
        sound.connect(gain);
        gain.connect(soundContext.destination);
        if (preview) {
            previewSource = sound;
            sound.onended = () => {
                if (previewSource === sound) previewSource = undefined;
            };
        }
        sound.start();
    } catch (error) {
        console.debug("[MTools] Branch sound unavailable", error);
    }
}

function renderToneSelect(label, setValue, value, fallback, allowOff = false) {
    const select = document.createElement("select");
    select.className = "mtools-sound-select";
    select.setAttribute("aria-label", label);
    const options = Object.entries(TONES).map(([id, tone]) => [id, tone.name]);
    if (allowOff) options.push(["off", "Off"]);
    for (const [id, name] of options) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = name;
        select.append(option);
    }
    select.value = normalizeTone(value, fallback, allowOff);
    select.onchange = () => {
        const toneId = select.value;
        if (toneId !== "off") {
            prepareSound();
            void playTone(toneId, true);
        }
        setValue(toneId);
    };
    return select;
}

function renderVolumeSetting(label, setValue, value) {
    const row = document.createElement("div");
    row.className = "mtools-sound-volume";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = String(MAX_SOUND_VOLUME);
    slider.step = "1";
    slider.value = String(normalizeVolume(value));
    slider.setAttribute("aria-label", label);

    const readout = document.createElement("span");
    readout.setAttribute("aria-hidden", "true");
    slider.oninput = () => {
        readout.textContent = `${slider.value}%`;
        slider.setAttribute("aria-valuetext", readout.textContent);
    };
    slider.onchange = () => {
        const volume = slider.valueAsNumber;
        const tone = normalizeTone(app.ui.settings.getSettingValue(FINISH_TONE), DEFAULT_FINISH_TONE);
        prepareSound();
        void playTone(tone, true, volume);
        setValue(volume);
    };
    slider.oninput();
    row.append(slider, readout);
    return row;
}

function jobPath(run) {
    return `/jobs/${encodeURIComponent(run.promptId)}`;
}

async function checkJob(run) {
    if (run.finished) return;
    if (run.checking) {
        run.checkAgain = true;
        return;
    }
    run.checking = true;
    try {
        const response = await api.fetchApi(jobPath(run));
        // A removed pending job does not produce an execution event or a history entry.
        if (response.status === 404) {
            if (!run.cancelPending) run.finish(run.cancelConfirmed ? "cancelled" : undefined);
        } else if (response.ok) {
            const {status} = await response.json();
            if (["completed", "failed", "cancelled"].includes(status)) run.finish(status);
        }
    } catch (error) {
        console.debug("[MTools Branch Execution] Job status unavailable", error);
    } finally {
        run.checking = false;
        if (run.checkAgain) {
            run.checkAgain = false;
            void checkJob(run);
        }
    }
}

async function sendCancellation(run) {
    run.cancelPending = true;
    try {
        const response = await api.fetchApi(`${jobPath(run)}/cancel`, {method: "POST"});
        if (!response.ok) throw new Error(`Cancel failed (HTTP ${response.status}).`);
        run.cancelConfirmed = (await response.json()).cancelled === true;
    } catch (error) {
        if (run.finished) return;
        run.cancelRequested = false;
        run.render();
        app.ui.dialog.show(error.message);
    } finally {
        run.cancelPending = false;
        // Recheck even if an earlier status request completed while the cancel was pending.
        scheduleStatusCheck();
    }
}

function scheduleStatusCheck() {
    if (!activeJobs.size || statusCheck !== undefined) return;
    statusCheck = setTimeout(() => {
        statusCheck = undefined;
        for (const run of activeJobs.values()) void checkJob(run);
    }, 250);
}

function observeBranchJobs() {
    // The native app call returns a boolean. Its API call forwards this same
    // targets array, so concurrent unrelated submissions cannot claim our timer.
    const queuePrompt = api.queuePrompt;
    api.queuePrompt = async function (number, prompt, options) {
        const run = submissions.get(options?.partialExecutionTargets);
        if (!run) return queuePrompt.apply(this, arguments);
        try {
            const response = await queuePrompt.apply(this, arguments);
            if (!response?.prompt_id) {
                run.finish();
                return response;
            }
            run.promptId = response.prompt_id;
            activeJobs.set(run.promptId, run);
            if (run.cancelRequested) void sendCancellation(run);
            else void checkJob(run); // Handles runs that finish before the HTTP response.
            return response;
        } catch (error) {
            run.finish();
            throw error;
        } finally {
            submissions.delete(options.partialExecutionTargets);
        }
    };
    for (const [event, status] of [
        ["execution_success", "completed"],
        ["execution_error", "failed"],
        ["execution_interrupted", "cancelled"],
    ]) {
        api.addEventListener(event, ({detail}) => activeJobs.get(detail?.prompt_id)?.finish(status));
    }
    api.addEventListener("status", scheduleStatusCheck);
    api.addEventListener("reconnected", scheduleStatusCheck);
}

function installBranchControls(node) {
    const row = document.createElement("div");
    row.className = "mtools-branch-controls";
    const runButton = document.createElement("button");
    runButton.type = "button";
    runButton.className = "mtools-branch-run";
    runButton.textContent = "Run";
    const clock = document.createElement("span");
    clock.className = "mtools-branch-clock";
    clock.setAttribute("role", "timer");
    clock.setAttribute("aria-label", "Elapsed time");
    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "mtools-branch-cancel";
    cancelButton.title = "Cancel execution";
    cancelButton.setAttribute("aria-label", "Cancel execution");
    const cancelText = document.createElement("span");
    cancelButton.append(cancelText);
    row.append(runButton, clock, cancelButton);

    let currentRun;
    function render() {
        runButton.hidden = Boolean(currentRun);
        clock.hidden = cancelButton.hidden = !currentRun;
        cancelButton.disabled = Boolean(currentRun?.cancelRequested);
        cancelText.textContent = currentRun?.cancelRequested ? "Stopping" : "Cancel Execution";
        if (currentRun) clock.textContent = elapsedTime(currentRun.startedAt);
    }

    runButton.onclick = () => {
        if (currentRun) return;
        if (selectedTone("completed") !== "off" || selectedTone("cancelled") !== "off") prepareSound();
        const run = {startedAt: performance.now(), render};
        currentRun = run;
        run.finish = outcome => {
            if (currentRun !== run) return;
            run.finished = true;
            clearInterval(run.ticker);
            if (run.promptId) activeJobs.delete(run.promptId);
            currentRun = undefined;
            render();
            void playTone(selectedTone(outcome));
        };
        run.ticker = setInterval(() => {
            // 1.61.13 can return before processing a request already queued by the UI.
            if (run.submissionReturned && !run.promptId && !app.queueSubmission?.processingQueue) {
                run.finish();
            } else {
                const time = elapsedTime(run.startedAt);
                if (clock.textContent !== time) clock.textContent = time;
            }
        }, 250);
        render();
        void executeBranch(node, run);
    };
    cancelButton.onclick = () => {
        const run = currentRun;
        if (!run || run.cancelRequested) return;
        run.cancelRequested = true;
        render();
        if (run.promptId) void sendCancellation(run);
    };
    render();

    // Keep the same serialized boolean and native widget hooks used by the Run button.
    const widget = node.addDOMWidget("Run", "mtools_branch_controls", row, {
        serialize: true,
        hideOnZoom: false,
        getValue: () => false,
        getMinHeight: () => ROW_HEIGHT,
        getMaxHeight: () => ROW_HEIGHT,
    });
    widget.serialize = true;
    widget.serializeValue = () => node._mtoolsPartialSubmission === true;
    widget.beforeQueued = context => { node._mtoolsPartialSubmission = context?.isPartialExecution === true; };
    widget.afterQueued = () => { node._mtoolsPartialSubmission = false; };
}

export function markerExecutionId(node, output, rootGraph) {
    const localId = String(node.id);
    const candidates = Object.keys(output).filter(id => output[id]?.class_type === TYPE &&
        (node.graph === rootGraph ? id === localId : id.endsWith(`:${localId}`)));
    if (candidates.length !== 1) {
        throw new Error("شناسهٔ این نود مبهم است. اگر زیرگراف چند بار استفاده شده، Branch Execution را بیرون آن قرار دهید و خروجی نمونهٔ موردنظر را وصل کنید.");
    }
    return candidates[0];
}

export function h3TriggeredTargets(graph,target){
    const active=new Set();function visit(id){id=String(id);if(active.has(id)||!graph[id])return;active.add(id);for(const v of Object.values(graph[id].inputs||{}))if(Array.isArray(v)&&graph[String(v[0])])visit(v[0]);}
    visit(target);const flags=Object.entries(graph).filter(([id,n])=>n.class_type==='MToolsH3PassFlags'&&Array.isArray(n.inputs?.trigger)&&active.has(String(n.inputs.trigger[0]))).map(([id])=>id);
    const wanted=new Set(flags);
    for(const [id,n] of Object.entries(graph))if(n.class_type==='PreviewAny'&&Object.values(n.inputs||{}).some(v=>Array.isArray(v)&&wanted.has(String(v[0]))))wanted.add(id);
    return [...new Set([String(target),...wanted])];
}

async function executeBranch(node, run) {
    try {
        if (node.mode !== 0) throw new Error("Branch Execution باید فعال باشد؛ حالت Mute یا Bypass را بردارید.");
        const root = app.rootGraph ?? app.graph;
        const snapshot = await app.graphToPrompt(root);
        const id = markerExecutionId(node, snapshot.output, root);
        const target = snapshot.output[id]?.inputs?.target;
        if (!Array.isArray(target) || !snapshot.output[String(target[0])]) {
            throw new Error("ComfyUI اتصال اجرایی ورودی target را پیدا نکرد. خروجی نود هدف باید به همین ورودی وصل باشد؛ اگر سیم وصل است، پس از ذخیرهٔ ورکفلو صفحه را تازه‌سازی کنید.");
        }
        // getInputNode may return null for valid Vue/subgraph links. The compiled
        // connection above is authoritative; a missing canvas lookup is not an error.
        const source = node.getInputNode?.(0);
        if (source && source.mode != null && source.mode !== 0) throw new Error("نود هدف غیرفعال است؛ حالت Mute یا Bypass را بردارید.");
        const targetId = String(target[0]);
        const targetType = snapshot.output[targetId].class_type;
        const response = await api.fetchApi(`/object_info/${encodeURIComponent(targetType)}`);
        if (!response.ok) throw new Error("خواندن مشخصات نود هدف ناموفق بود.");
        const definitions = await response.json();
        if (!definitions[targetType]) throw new Error("نود هدف ثبت نشده است.");
        const executionTarget = definitions[targetType].output_node ? targetId : id;
        // Use the entire native queue lifecycle: widget hooks, job ownership,
        // execution tracking, previews, onExecuted callbacks and partial targets.
        if (run.cancelRequested) {
            run.finish("cancelled");
            return;
        }
        const targets = h3TriggeredTargets(snapshot.output, executionTarget);
        submissions.set(targets, run);
        await app.queuePrompt(0, 1, targets);
        run.submissionReturned = true;
    } catch (error) {
        if (!run.cancelRequested) {
            const message = error.response?.error?.message ?? error.message ?? "ارسال شاخه به صف ناموفق بود.";
            console.warn("[MTools Branch Execution]", message);
            app.ui.dialog.show(message);
        }
        run.finish();
    }
}

app.registerExtension({
    name: "MTools.BranchExecution",
    settings: [
        {
            id: SOUNDS_ENABLED,
            name: "Enable Execution Sounds",
            sortOrder: 4,
            type: "boolean",
            defaultValue: false,
            tooltip: "Play the selected sounds when a Branch Execution run finishes or is cancelled.",
        },
        {
            id: FINISH_TONE,
            name: "Finish Execution Sound",
            sortOrder: 3,
            type: (label, setValue, value) => renderToneSelect(label, setValue, value, DEFAULT_FINISH_TONE),
            defaultValue: DEFAULT_FINISH_TONE,
            tooltip: "Choose a sound. Changing the selection plays a preview.",
        },
        {
            id: CANCEL_TONE,
            name: "Cancel Execution Sound",
            sortOrder: 2,
            type: (label, setValue, value) => renderToneSelect(label, setValue, value, DEFAULT_CANCEL_TONE, true),
            defaultValue: DEFAULT_CANCEL_TONE,
            tooltip: "Choose the sound for a cancelled run, or choose Off. Changing the selection plays a preview.",
        },
        {
            id: SOUND_VOLUME,
            name: "Execution Sound Volume",
            sortOrder: 1,
            type: renderVolumeSetting,
            defaultValue: DEFAULT_SOUND_VOLUME,
            tooltip: "Volume for finish sounds, cancellation sounds, and previews. 80% is the original level. At 100%, gain is 40% higher.",
        },
    ],
    setup() {
        if (document.getElementById("mtools-branch-run-style")) return;
        const style = document.createElement("style");
        style.id = "mtools-branch-run-style"; style.textContent = RUN_STYLE;
        document.head.append(style);
        observeBranchJobs();
    },
    nodeCreated(node) {
        if (node.comfyClass !== TYPE && node.constructor?.comfyClass !== TYPE && node.type !== TYPE) return;
        node.widgets = (node.widgets ?? []).filter(widget => widget.name !== "Run");
        installBranchControls(node);
    },
});
