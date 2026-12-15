import { QuantumBridge } from './h2-client.js';
import { collectSample, startFrameWatch, holdPacingBaseline, readPacingBaseline, sampleSummary } from './sample.js';
import { openGMHub, OptimizerGMHub } from './gm-hub.js';
import { pruneChat } from './chat-prune.js';
import { inspectAll, applyProfile, applySnapshot, readSnapshot, collectNow } from './settings-impact.js';
import { classProcessContext, extractClassPlan } from './seat-plan.js';
import { buildReportPdf, reportBlocks, downloadPdf } from './pdf-report.js';
import {
    handleSocket,
    followTableProfileOnReady,
    pushProfile,
    pushRestore,
    requestSamples,
    SOCKET as TABLE_SOCKET
} from './table-sync.js';

const MODULE_ID = 'vq-optimizer';
const SOCKET = TABLE_SOCKET;
const TOOL_ID = 'vq-optimizer-hub';

function registerSettings() {
    game.settings.register(MODULE_ID, 'vq1Url', {
        name: 'VQOPT.Settings.Vq1Url.Name',
        hint: 'VQOPT.Settings.Vq1Url.Hint',
        scope: 'world',
        config: true,
        type: String,
        default: ''
    });
    game.settings.register(MODULE_ID, 'vq2Url', {
        name: 'VQOPT.Settings.Vq2Url.Name',
        hint: 'VQOPT.Settings.Vq2Url.Hint',
        scope: 'world',
        config: true,
        type: String,
        default: ''
    });
    game.settings.register(MODULE_ID, 'bridgeSecret', {
        name: 'VQOPT.Settings.Secret.Name',
        hint: 'VQOPT.Settings.Secret.Hint',
        scope: 'world',
        config: true,
        type: String,
        default: '',
        restricted: true
    });
    game.settings.register(MODULE_ID, 'chatKeep', {
        name: 'VQOPT.Settings.ChatKeep.Name',
        hint: 'VQOPT.Settings.ChatKeep.Hint',
        scope: 'world',
        config: true,
        type: Number,
        default: 100,
        range: { min: 0, max: 5000, step: 10 }
    });
    game.settings.register(MODULE_ID, 'powerUser', {
        name: 'VQOPT.Settings.PowerUser.Name',
        hint: 'VQOPT.Settings.PowerUser.Hint',
        scope: 'client',
        config: true,
        type: Boolean,
        default: false
    });
    game.settings.register(MODULE_ID, 'tableProfile', {
        scope: 'world',
        config: false,
        type: String,
        default: ''
    });
    game.settings.register(MODULE_ID, 'tableWrites', {
        scope: 'world',
        config: false,
        type: String,
        default: ''
    });
    game.settings.register(MODULE_ID, 'clientSnapshot', {
        scope: 'client',
        config: false,
        type: String,
        default: ''
    });
    game.settings.registerMenu(MODULE_ID, 'gmHub', {
        name: 'VQOPT.Menu.Name',
        label: 'VQOPT.Menu.Label',
        hint: 'VQOPT.Menu.Hint',
        icon: 'fas fa-gauge-high',
        type: OptimizerGMHub,
        restricted: true
    });
}

function readBridgeConfig() {
    return {
        vq1: game.settings.get(MODULE_ID, 'vq1Url'),
        vq2: game.settings.get(MODULE_ID, 'vq2Url'),
        secret: game.settings.get(MODULE_ID, 'bridgeSecret')
    };
}

async function pullSeatPlan(bridge, profile) {
    const body = await bridge.process('foundry-table plan', classProcessContext(profile, collectNow()));
    const plan = extractClassPlan(body);
    if (!plan) throw new Error('VQ seat did not return foundry.table-class.v1');
    return plan;
}

function attachApi(bridge) {
    const api = {
        process: (query, context = {}) => bridge.process(query, context),
        status: () => bridge.status(),
        components: () => bridge.components(),
        sample: () => collectSample(),
        inspect: async (profile, plan) => inspectAll(profile, plan || await pullSeatPlan(bridge, profile)),
        applyProfile: async (profile, options = {}) => {
            const plan = options.plan || await pullSeatPlan(bridge, profile);
            return applyProfile(profile, { ...options, plan });
        },
        applySnapshot,
        readSnapshot,
        pruneChat,
        pushProfile,
        pushRestore,
        requestSamples,
        openHub: () => openGMHub(),
        holdBaseline: () => holdPacingBaseline(),
        exportReport: async () => {
            const sample = collectSample();
            const plan = await pullSeatPlan(bridge, 'lean');
            const inspected = inspectAll('lean', plan);
            const bytes = buildReportPdf(reportBlocks({
                sample,
                summary: sampleSummary(sample),
                groups: inspected.groups,
                gloss: plan.gloss,
                baseline: readPacingBaseline()
            }));
            const blobName = `vq-optimizer-report-${Date.now()}.pdf`;
            downloadPdf(blobName, bytes);
        },
        emit: (payload) => {
            game.socket.emit(SOCKET, payload);
            return payload;
        }
    };
    const mod = game.modules.get(MODULE_ID);
    if (mod) mod.api = api;
    globalThis.vqOptimizer = api;
    return api;
}

function createHubTool(order = 0) {
    return {
        name: TOOL_ID,
        title: 'VQOPT.Hub.Title',
        icon: 'fas fa-gauge-high',
        button: true,
        toggle: false,
        visible: true,
        order,
        onChange: () => openGMHub()
    };
}

function ensureToolInControls(controls) {
    if (!game.user?.isGM || !controls) return;
    const tool = createHubTool();

    if (Array.isArray(controls)) {
        const tokens = controls.find((entry) => entry?.name === 'tokens' || entry?.name === 'token');
        if (!tokens) return;
        if (!Array.isArray(tokens.tools)) tokens.tools = [];
        if (!tokens.tools.some((entry) => entry?.name === TOOL_ID)) tokens.tools.push(tool);
        return;
    }

    const tokens = controls.tokens || controls.token;
    const tools = tokens?.tools;
    if (!tools) return;
    if (Array.isArray(tools)) {
        if (!tools.some((entry) => entry?.name === TOOL_ID)) tools.push(tool);
        return;
    }
    tool.order = Object.keys(tools).length;
    tools[TOOL_ID] = tool;
}

function onSocket(payload) {
    handleSocket(payload);
}

Hooks.once('init', () => {
    registerSettings();
});

Hooks.once('ready', () => {
    const bridge = new QuantumBridge(readBridgeConfig);
    const api = attachApi(bridge);
    game.socket.on(SOCKET, onSocket);
    startFrameWatch();
    Hooks.on('canvasReady', () => startFrameWatch());
    followTableProfileOnReady();
    Hooks.callAll('vqOptimizer.ready', api);
});

Hooks.on('getSceneControlButtons', (controls) => {
    ensureToolInControls(controls);
});
