import { app } from "../../scripts/app.js";

const PROPERTY = "mtools_keep_behind";
const SETTING = "MTools.KeepBehind.Enabled";
const canvases = new WeakMap();
const graphs = new WeakSet();
let pending = false;
let enforcing = false;
let failed = false;

function enabled() {
    return !failed && app.ui.settings.getSettingValue(SETTING, true) !== false;
}

function fail(error) {
    if (!failed) console.warn("[MTools] Keep Behind paused. Disable it in Settings > MTools and reload.", error);
    failed = true;
}

function marked(node) {
    return node.properties?.[PROPERTY] === true;
}

function watchGraph(graph) {
    if (!graph || graphs.has(graph)) return;
    graphs.add(graph);
    const original = graph.onConfigure;
    graph.onConfigure = function (...args) {
        const result = original?.apply(this, args);
        schedule();
        return result;
    };
}

function renderOrder(canvas) {
    // Read off-screen nodes without changing the real canvas viewport.
    const reader = Object.create(canvas);
    Object.defineProperty(reader, "visible_area", {
        value: [-1e12, -1e12, 2e12, 2e12],
    });
    const ordered = canvas.computeVisibleNodes.call(reader, undefined, []);
    const nodes = canvas.graph._nodes;
    if (!Array.isArray(ordered) || ordered.length !== nodes.length) return null;
    const remaining = new Set(nodes);
    for (const node of ordered) {
        if (!remaining.delete(node)) return null;
    }
    return remaining.size === 0 ? ordered : null;
}

function enforce(canvas = app.canvas) {
    if (enforcing || !enabled() || !canvas?.graph) return;
    const native = canvases.get(canvas);
    if (!native) return;
    const nodes = canvas.graph._nodes;
    if (!Array.isArray(nodes) || !nodes.some(marked)) return;
    enforcing = true;
    try {
        const ordered = renderOrder(canvas);
        if (!ordered) return;
        let normalSeen = false;
        let changed = false;
        for (const node of ordered) {
            if (!marked(node)) normalSeen = true;
            else if (normalSeen) {
                native.sendToBack.call(canvas, node);
                changed = true;
            }
        }
        if (changed) canvas.setDirty?.(true, true);
    } catch (error) {
        fail(error);
    } finally {
        enforcing = false;
    }
}

function schedule() {
    if (pending || failed) return;
    pending = true;
    queueMicrotask(() => {
        pending = false;
        ensureCanvas();
        enforce();
    });
}

function ensureCanvas() {
    const canvas = app.canvas;
    if (!canvas || canvases.has(canvas) || failed) return;
    if (typeof canvas.sendToBack !== "function" ||
        typeof canvas.bringToFront !== "function" ||
        typeof canvas.computeVisibleNodes !== "function") {
        fail(new Error("This frontend does not expose the required canvas methods."));
        return;
    }
    const native = {
        sendToBack: canvas.sendToBack,
        bringToFront: canvas.bringToFront,
        setGraph: canvas.setGraph,
    };
    canvases.set(canvas, native);
    watchGraph(canvas.graph);

    // Instance-only wrappers: keep other extensions' callbacks and return values.
    canvas.bringToFront = function (node, ...args) {
        if (enabled() && marked(node) && this.graph?._nodes.includes(node)) {
            enforce(this);
            return;
        }
        const result = native.bringToFront.call(this, node, ...args);
        enforce(this);
        return result;
    };
    canvas.sendToBack = function (...args) {
        const result = native.sendToBack.apply(this, args);
        enforce(this);
        return result;
    };
    if (typeof native.setGraph === "function") {
        canvas.setGraph = function (...args) {
            const result = native.setGraph.apply(this, args);
            watchGraph(this.graph);
            schedule();
            return result;
        };
    }
}

function toggle(node) {
    const graph = node.graph;
    if (!enabled() || !graph?._nodes.includes(node)) return;
    graph.beforeChange?.();
    try {
        node.properties ??= {};
        if (marked(node)) delete node.properties[PROPERTY];
        else node.properties[PROPERTY] = true;
        ensureCanvas();
        if (app.canvas?.graph === graph) {
            if (!marked(node)) canvases.get(app.canvas)?.bringToFront.call(app.canvas, node);
            enforce();
        }
        graph.setDirtyCanvas?.(true, true);
    } finally {
        graph.afterChange?.();
    }
}

app.registerExtension({
    name: "MTools.KeepBehind",
    settings: [{
        id: SETTING,
        name: "Enable Keep Behind",
        type: "boolean",
        defaultValue: true,
        tooltip: "Keep marked nodes behind normal nodes. No execution parameters are changed.",
        onChange: () => schedule(),
    }],
    setup() {
        ensureCanvas();
        // Nodes 2.0 can change stacking without calling canvas.bringToFront.
        for (const event of ["pointerdown", "pointerup", "keydown", "keyup", "focusin"]) {
            document.addEventListener(event, schedule, true);
        }
        schedule();
    },
    nodeCreated() {
        schedule();
    },
    afterConfigureGraph() {
        watchGraph(app.canvas?.graph);
        schedule();
        // One deferred pass for node-layout initialization; no polling loop.
        requestAnimationFrame(() => schedule());
    },
    getNodeMenuItems(node) {
        if (!node.graph?._nodes.includes(node)) return [];
        return [{
            content: `${marked(node) ? "✓ " : ""}MTools: Keep Behind`,
            disabled: !enabled(),
            callback: () => toggle(node),
        }];
    },
});
