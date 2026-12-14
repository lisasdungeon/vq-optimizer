/**
 * Live Foundry client sample: FPS, heap, scene weight, world load.
 */

function round(n, d = 1) {
    const v = Number(n);
    if (!Number.isFinite(v)) return null;
    const p = 10 ** d;
    return Math.round(v * p) / p;
}

function sizeOf(collection) {
    if (!collection) return 0;
    if (typeof collection.size === 'number') return collection.size;
    if (Array.isArray(collection)) return collection.length;
    return 0;
}

function countWhere(collection, pred) {
    if (!collection) return 0;
    let n = 0;
    try {
        for (const doc of collection) {
            if (pred(doc)) n++;
        }
    } catch {
        return 0;
    }
    return n;
}

function isVideoTile(tile) {
    const src = String(tile?.texture?.src || tile?.src || '');
    return /\.(webm|mp4|ogv|ogg)(\?|$)/i.test(src);
}

function isOverheadTile(tile) {
    return Boolean(tile?.overhead || tile?.restrictions?.weather || Number(tile?.occlusion?.mode) > 0);
}

function heapInfo() {
    const mem = globalThis.performance?.memory;
    if (!mem) return { available: false };
    const used = mem.usedJSHeapSize || 0;
    const total = mem.totalJSHeapSize || 0;
    const limit = mem.jsHeapSizeLimit || 0;
    return {
        available: true,
        usedMb: round(used / 1048576),
        totalMb: round(total / 1048576),
        limitMb: round(limit / 1048576),
        usedPct: limit ? round((used / limit) * 100, 0) : null
    };
}

const FRAME_WINDOW = 120;
const PING_WINDOW = 40;
const frameMs = [];
const pingSamples = [];
let hookedTicker = null;
let windowSceneId = null;
let windowSince = { reason: 'boot', at: Date.now(), sceneId: null, sceneName: '' };
let pacingBaseline = null;

const SINCE_WHY = {
    scene: 'scene load',
    apply: 'last apply',
    boot: 'module start',
    reset: 'reset'
};

export function resetFrameWindow(reason = 'reset') {
    frameMs.length = 0;
    const scene = globalThis.canvas?.scene;
    windowSceneId = scene?.id || null;
    windowSince = {
        reason,
        at: Date.now(),
        sceneId: windowSceneId,
        sceneName: scene?.name || ''
    };
}

export function pacingCaption(fps) {
    if (!fps) return 'no pacing window';
    const why = SINCE_WHY[fps.since] || fps.since || 'start';
    const scene = fps.sinceScene ? ` on ${fps.sinceScene}` : '';
    const cap = fps.atCap ? '  at cap' : '';
    const warm = fps.warming ? '  warming' : '';
    return `${fps.samples || 0} frames, ${fps.windowSec ?? 0}s, since ${why}${scene}${cap}${warm}`;
}

export function holdPacingBaseline(sample) {
    const src = sample || collectSample();
    pacingBaseline = {
        at: src.at,
        sceneId: src.scene?.id || null,
        sceneName: src.scene?.name || '',
        view: src.scene?.view || null,
        fps: src.fps ? { ...src.fps, caption: pacingCaption(src.fps) } : null,
        heapMb: src.heap?.usedMb ?? null,
        tokens: src.scene?.tokens ?? null,
        walls: src.scene?.walls ?? null,
        lights: src.scene?.lights ?? null
    };
    return pacingBaseline;
}

export function readPacingBaseline() {
    return pacingBaseline;
}

function statsOf(values) {
    if (!values.length) return null;
    const n = values.length;
    let sum = 0;
    let min = values[0];
    let max = values[0];
    for (const v of values) {
        sum += v;
        if (v < min) min = v;
        if (v > max) max = v;
    }
    const mean = sum / n;
    let sq = 0;
    for (const v of values) sq += (v - mean) ** 2;
    const std = Math.sqrt(sq / n);
    const sorted = values.slice().sort((a, b) => a - b);
    const at = (p) => sorted[Math.min(n - 1, Math.max(0, Math.floor(p * n)))];
    return { n, mean, std, min, max, p95: at(0.95), p99: at(0.99) };
}

export function startFrameWatch() {
    const ticker = globalThis.canvas?.app?.ticker;
    const sceneId = globalThis.canvas?.scene?.id || null;
    if (sceneId !== windowSceneId) resetFrameWindow('scene');
    if (!ticker) return;
    if (hookedTicker === ticker) return;
    hookedTicker = ticker;
    ticker.add(() => {
        const ms = Number(ticker.elapsedMS);
        if (!Number.isFinite(ms) || ms <= 0 || ms > 5000) return;
        frameMs.push(ms);
        if (frameMs.length > FRAME_WINDOW) frameMs.shift();
    });
}

function fpsInfo() {
    const ticker = globalThis.canvas?.app?.ticker;
    const frames = statsOf(frameMs);
    const lastMs = round(ticker?.elapsedMS, 2);
    const lastFps = round(ticker?.FPS, 1);
    const windowMs = frames ? round(frames.mean, 2) : lastMs;
    const windowFps = frames ? round(1000 / frames.mean, 1) : lastFps;
    const cap = ticker?.maxFPS ?? null;
    const capNum = Number(cap);
    const atCap = Boolean(frames && capNum > 0 && Number.isFinite(capNum) && windowFps != null && windowFps >= capNum - 0.8);
    const windowSec = frameMs.length ? round(frameMs.reduce((sum, ms) => sum + ms, 0) / 1000, 1) : 0;
    const jitterMs = frames ? round(frames.std, 2) : null;
    const jitterPct = frames && frames.mean ? round((frames.std / frames.mean) * 100, 1) : null;
    const fps1low = frames?.p99 ? round(1000 / frames.p99, 1) : null;
    const spikes = frames ? frameMs.filter((ms) => ms > 33.4 || (frames.mean && ms > frames.mean * 2)).length : 0;
    return {
        fps: windowFps,
        fpsAvg: windowFps,
        lastFps,
        lastMs,
        fps1low,
        maxFps: cap,
        atCap,
        warming: frameMs.length < FRAME_WINDOW,
        windowSec,
        since: windowSince.reason,
        sinceAt: windowSince.at,
        sinceScene: windowSince.sceneName,
        minFps: ticker?.minFPS ?? null,
        deltaMs: round(ticker?.deltaMS, 2),
        elapsedMs: lastMs,
        frameMs: windowMs,
        frameMinMs: frames ? round(frames.min, 2) : lastMs,
        frameMaxMs: frames ? round(frames.max, 2) : lastMs,
        jitterMs,
        jitterPct,
        spikes,
        samples: frameMs.length
    };
}

function netInfo() {
    const latency = Number(globalThis.game?.time?.averageLatency);
    if (Number.isFinite(latency) && latency >= 0) {
        pingSamples.push(latency);
        if (pingSamples.length > PING_WINDOW) pingSamples.shift();
    }
    const ping = statsOf(pingSamples);
    return {
        latencyMs: Number.isFinite(latency) ? round(latency, 1) : null,
        jitterMs: ping ? round(ping.std, 2) : null,
        minMs: ping ? round(ping.min, 1) : null,
        maxMs: ping ? round(ping.max, 1) : null,
        samples: pingSamples.length
    };
}

export function sceneWeight() {
    const scene = globalThis.canvas?.scene;
    if (!scene) return { loaded: false };
    return {
        loaded: true,
        name: scene.name,
        id: scene.id,
        width: scene.width,
        height: scene.height,
        padding: scene.padding,
        tokens: sizeOf(scene.tokens),
        walls: sizeOf(scene.walls),
        lights: sizeOf(scene.lights),
        sounds: sizeOf(scene.sounds),
        tiles: sizeOf(scene.tiles),
        notes: sizeOf(scene.notes),
        drawings: sizeOf(scene.drawings),
        templates: sizeOf(scene.templates),
        regions: sizeOf(scene.regions),
        tokenVision: Boolean(scene.tokenVision),
        fogExploration: Boolean(scene.fog?.exploration ?? scene.fogExploration),
        weather: scene.weather || '',
        darkness: scene.environment?.darknessLevel ?? scene.darkness ?? null,
        view: sceneView()
    };
}

function sceneView() {
    const stored = globalThis.canvas?.scene?._viewPosition;
    if (stored && typeof stored === 'object') {
        return {
            x: round(stored.x, 0),
            y: round(stored.y, 0),
            scale: round(stored.scale, 3)
        };
    }
    const stage = globalThis.canvas?.stage;
    if (!stage) return null;
    return {
        x: round(stage.pivot?.x, 0),
        y: round(stage.pivot?.y, 0),
        scale: round(stage.scale?.x, 3)
    };
}

export function worldLoad() {
    const scene = globalThis.canvas?.scene;
    const g = globalThis.game || {};
    let audioPlaying = 0;
    try {
        for (const playlist of g.playlists || []) {
            for (const sound of playlist.sounds || []) {
                if (sound.playing) audioPlaying++;
            }
        }
    } catch {
        audioPlaying = 0;
    }
    return {
        messages: sizeOf(g.messages),
        combatants: g.combat?.combatants?.size ?? 0,
        modules: countWhere(g.modules, (m) => m.active),
        playlists: sizeOf(g.playlists),
        playlistsPlaying: countWhere(g.playlists, (p) => p.playing),
        audioPlaying,
        users: countWhere(g.users, (u) => u.active),
        actors: sizeOf(g.actors),
        items: sizeOf(g.items),
        journals: sizeOf(g.journal),
        scenes: sizeOf(g.scenes),
        macros: sizeOf(g.macros),
        tables: sizeOf(g.tables),
        cards: sizeOf(g.cards),
        folders: sizeOf(g.folders),
        tokens: sizeOf(scene?.tokens),
        tokenSight: countWhere(scene?.tokens, (t) => t.sight?.enabled),
        tokenLights: countWhere(scene?.tokens, (t) => Number(t.light?.dim || 0) > 0 || Number(t.light?.bright || 0) > 0),
        walls: sizeOf(scene?.walls),
        doors: countWhere(scene?.walls, (w) => Number(w.door) > 0),
        lights: sizeOf(scene?.lights),
        animatedLights: countWhere(scene?.lights, (l) => Boolean(l.config?.animation?.type || l.animation?.type)),
        tiles: sizeOf(scene?.tiles),
        videoTiles: countWhere(scene?.tiles, isVideoTile),
        overheadTiles: countWhere(scene?.tiles, isOverheadTile),
        sounds: sizeOf(scene?.sounds),
        drawings: sizeOf(scene?.drawings),
        notes: sizeOf(scene?.notes),
        templates: sizeOf(scene?.templates),
        regions: sizeOf(scene?.regions),
        levels: Array.isArray(scene?.levels) ? scene.levels.length : 0
    };
}

export function collectSample() {
    startFrameWatch();
    const user = globalThis.game?.user;
    return {
        at: Date.now(),
        world: globalThis.game?.world?.id || null,
        userId: user?.id || null,
        userName: user?.name || null,
        isGM: Boolean(user?.isGM),
        fps: fpsInfo(),
        net: netInfo(),
        heap: heapInfo(),
        scene: sceneWeight(),
        load: worldLoad(),
        users: [...(globalThis.game?.users || [])].filter((u) => u.active).map((u) => ({
            id: u.id,
            name: u.name,
            gm: Boolean(u.isGM)
        }))
    };
}

export function sampleSummary(sample) {
    const pacing = sample?.fps;
    const fps = pacing?.fps;
    const heap = sample?.heap;
    const scene = sample?.scene;
    const jitter = pacing?.jitterMs;
    const ping = sample?.net?.latencyMs;
    const capBit = pacing?.atCap ? 'at cap' : `cap ${pacing?.maxFps ?? 'n/a'}`;
    const lastBit = pacing?.lastFps == null ? 'last tick n/a' : `last tick ${pacing.lastFps}`;
    return {
        fpsLabel: fps == null ? 'n/a' : `${fps}`,
        fpsNote: pacing?.warming ? `warming  ${lastBit}  ${capBit}` : `${lastBit}  ${capBit}`,
        fpsCaption: pacingCaption(pacing),
        frameLabel: pacing?.frameMs == null ? 'n/a' : `${pacing.frameMs} ms`,
        jitterLabel: jitter == null ? 'n/a' : `${jitter} ms`,
        jitterNote: pacing?.jitterPct == null ? 'need samples' : `${pacing.jitterPct}% of frame`,
        lowLabel: pacing?.fps1low == null ? 'n/a' : `${pacing.fps1low}`,
        pingLabel: ping == null ? 'n/a' : `${ping} ms`,
        pingNote: sample?.net?.jitterMs == null ? 'Foundry averageLatency' : `net jitter ${sample.net.jitterMs} ms`,
        heapLabel: heap?.available ? `${heap.usedMb} / ${heap.limitMb} MB (${heap.usedPct}%)` : 'n/a',
        sceneLabel: scene?.loaded ? `${scene.name}  ${scene.tokens} tokens  ${scene.lights} lights  ${scene.walls} walls` : 'no canvas'
    };
}
