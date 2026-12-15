/**
 * Everything the optimizer reads or writes: client settings, live canvas,
 * this scene, world load, and extra core keys found on this Foundry.
 */

import { worldLoad } from './sample.js';
import { sameValue } from './seat-plan.js';

const MODULE_ID = 'vq-optimizer';
const LIGHTS_KEY = 'scene.animatedLights';

export const PROFILE_LABELS = {
    lean: 'Lean',
    balanced: 'Balanced',
    power: 'Strict'
};

export function profileLabel(id) {
    if (!id) return '-';
    return PROFILE_LABELS[id] || id;
}

export const PROFILE_GLOSS = [
    { id: 'lean', label: 'Lean', text: 'Cuts for weak clients. Class targets come from the VQ seat.' },
    { id: 'balanced', label: 'Balanced', text: 'Typical desktop. Class targets come from the VQ seat.' },
    { id: 'power', label: 'Strict', text: 'Tightest GPU budget. Class targets come from the VQ seat.' }
];

const onOff = (v) => (v ? 'On' : 'Off');
const num = (v) => (v == null || v === '' ? 'n/a' : String(v));
const mode = (v) => ({ [-1]: 'Auto', 0: 'Low', 1: 'Medium', 2: 'High', 3: 'Maximum' }[Number(v)] ?? num(v));
const empty = (v) => (v ? String(v) : 'none');
const mip = (v) => {
    const s = String(v ?? '').toUpperCase();
    if (s === 'OFF' || v === false || v === 0) return 'Off';
    if (s === 'ON_MANUAL') return 'On (manual)';
    return 'On';
};

export function formatUnknown(value) {
    if (value == null || value === '') return 'n/a';
    if (typeof value === 'boolean') return value ? 'On' : 'Off';
    let text;
    try {
        text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    } catch {
        text = String(value);
    }
    return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

function getCore(key) {
    try {
        return { ok: true, value: game.settings.get('core', key) };
    } catch {
        return { ok: false, value: null };
    }
}

function getMod(key) {
    try {
        return { ok: true, value: game.settings.get(MODULE_ID, key) };
    } catch {
        return { ok: false, value: null };
    }
}

function getScene(path, fallback = null) {
    const scene = globalThis.canvas?.scene;
    if (!scene) return { ok: false, value: fallback };
    return { ok: true, value: foundry.utils.getProperty(scene, path) };
}

function core(key, name, format) {
    return {
        group: 'client',
        key: `core.${key}`,
        name,
        format,
        read: () => getCore(key),
        write: async (v) => game.settings.set('core', key, v)
    };
}

function sceneField(path, name, format, write = null) {
    return {
        group: 'scene',
        key: `scene.${path}`,
        name,
        format,
        read: () => getScene(path),
        write
    };
}

export function catalog() {
    return [
        core('performanceMode', 'Performance Mode', mode),
        core('maxFPS', 'Maximum Framerate', num),
        core('photosensitiveMode', 'Photosensitive Mode', onOff),
        core('visionAnimation', 'Token Vision Animation', onOff),
        core('lightAnimation', 'Light Source Animation', onOff),
        core('tokenAnimation', 'Token Animation', onOff),
        core('lightSoftEdges', 'Soft Light Edges', onOff),
        core('softShadows', 'Soft Shadows', onOff),
        core('mipmap', 'Zoomed Texture Antialiasing (mipmap)', mip),
        core('msaa', 'MSAA', onOff),
        core('smaa', 'SMAA', onOff),
        core('pixelRatio', 'Pixel Ratio', num),
        core('disableVideo', 'Disable Video', onOff),
        core('scrollingStatusText', 'Scrolling Status Text', onOff),
        core('chatBubbles', 'Chat Bubbles', onOff),
        core('chatBubblesPan', 'Pan to Chat Bubbles', onOff),
        core('vsync', 'VSync', onOff),
        core('tokenDragPreview', 'Token Drag Preview', onOff),
        core('leftClickRelease', 'Left-Click Release', onOff),

        sceneField('tokenVision', 'Token Vision', onOff),
        sceneField('fog.exploration', 'Fog Exploration', onOff),
        sceneField('weather', 'Weather Effect', empty, async (v) => canvas.scene.update({ weather: v })),
        sceneField('padding', 'Scene Padding', num),
        sceneField('width', 'Scene Width (px)', num),
        sceneField('height', 'Scene Height (px)', num),
        sceneField('environment.darknessLevel', 'Darkness Level', num),
        sceneField('environment.darknessLevelLock', 'Darkness Lock', onOff),
        sceneField('environment.cycle', 'Environment Cycle', onOff, async (v) => canvas.scene.update({ 'environment.cycle': v })),
        sceneField('environment.globalLight.enabled', 'Global Light', onOff),
        sceneField('environment.globalLight.shadows', 'Global Light Shadows', num),
        sceneField('environment.base.shadows', 'Base Ambience Shadows', num),
        {
            group: 'scene',
            key: LIGHTS_KEY,
            name: 'Animated lights',
            format: num,
            read: () => ({ ok: Boolean(canvas?.scene), value: countAnimatedLights() }),
            write: async (v) => {
                if (Number(v) === 0) await pauseLightAnimations();
            }
        },
        {
            group: 'world',
            key: `${MODULE_ID}.chatKeep`,
            name: 'Chat keep count',
            format: num,
            read: () => getMod('chatKeep'),
            write: (v) => game.settings.set(MODULE_ID, 'chatKeep', Number(v))
        }
    ];
}

export function collectNow() {
    const keys = {};
    for (const row of catalog()) {
        const got = row.read();
        if (got.ok) keys[row.key] = got.value;
    }
    return keys;
}

function countAnimatedLights() {
    return worldLoad().animatedLights;
}

function snapshotLightAnimations() {
    const scene = canvas?.scene;
    if (!scene) return [];
    return [...scene.lights].map((light) => ({
        _id: light.id,
        type: light.config?.animation?.type ?? null,
        speed: light.config?.animation?.speed ?? 0,
        intensity: light.config?.animation?.intensity ?? 0
    }));
}

async function restoreLightAnimations(lights) {
    const scene = canvas?.scene;
    if (!scene || !lights?.length) return 0;
    const updates = lights.map((light) => ({
        _id: light._id,
        'config.animation.type': light.type,
        'config.animation.speed': light.speed,
        'config.animation.intensity': light.intensity
    }));
    await scene.updateEmbeddedDocuments('AmbientLight', updates);
    return updates.length;
}

export async function pauseLightAnimations() {
    const scene = canvas?.scene;
    if (!scene) return 0;
    const updates = [];
    for (const light of scene.lights) {
        const type = light.config?.animation?.type ?? light.animation?.type;
        if (!type) continue;
        updates.push({
            _id: light.id,
            'config.animation.type': null,
            'config.animation.speed': 0,
            'config.animation.intensity': 0
        });
    }
    if (updates.length) await scene.updateEmbeddedDocuments('AmbientLight', updates);
    return updates.length;
}

const PERF_HELP = {
    mode: ['What Foundry is actually running after Performance Mode.', 'Matches the active quality budget.'],
    fps: ['Ticker target Foundry is using right now.', 'Frame budget currently in force.'],
    lightAnimation: ['Whether light shaders are running this session.', 'Live shader cost.'],
    tokenAnimation: ['Whether token animation is running this session.', 'Live sprite ticker cost.'],
    lightSoftEdges: ['Whether soft light edges are on this session.', 'Live light-map cost.'],
    mipmap: ['Texture filtering currently in use.', 'Live GPU sampling cost.'],
    msaa: ['MSAA currently in use.', 'Live sample cost.'],
    smaa: ['SMAA currently in use.', 'Live post-process cost.']
};

function showRow(group, key, name, value, how, heap, available = true) {
    return {
        group,
        key,
        name,
        how,
        heap,
        available,
        writable: false,
        raw: value,
        current: formatUnknown(value),
        lean: 'leave',
        balanced: 'leave',
        power: 'leave',
        next: 'leave',
        changes: false,
        leanChanges: false,
        balancedChanges: false,
        powerChanges: false
    };
}

function liveCanvasRows() {
    const perf = canvas?.performance;
    const rows = [];
    if (perf && typeof perf === 'object') {
        for (const key of Object.keys(perf)) {
            const help = PERF_HELP[key] || [`Live canvas.performance.${key} on this Foundry.`, 'Shown because it exists on the live canvas.'];
            rows.push(showRow('canvas', `canvas.performance.${key}`, `Live ${key}`, perf[key], help[0], help[1], true));
        }
    }
    const renderer = canvas?.app?.renderer;
    if (renderer) {
        rows.push(showRow('canvas', 'renderer.type', 'Renderer type', renderer.type, 'WebGL vs WebGPU vs canvas2d.', 'Driver and GPU path.'));
        rows.push(showRow('canvas', 'renderer.resolution', 'Renderer resolution', renderer.resolution, 'Backbuffer scale vs CSS pixels.', 'Framebuffer size.'));
        rows.push(showRow('canvas', 'renderer.antialias', 'Renderer antialias', renderer.antialias, 'GPU MSAA at the renderer.', 'Extra samples.'));
        rows.push(showRow('canvas', 'renderer.width', 'Renderer width', renderer.width, 'Drawn buffer width.', 'Framebuffer.'));
        rows.push(showRow('canvas', 'renderer.height', 'Renderer height', renderer.height, 'Drawn buffer height.', 'Framebuffer.'));
    }
    return rows;
}

const CORE_RE = /fps|performance|animat|video|mipmap|msaa|smaa|pixel|vision|light|shadow|vsync|canvas|texture|photo|bubble|scroll|antialias|quality|drag/i;

function extraCoreRows(known) {
    const settings = game.settings?.settings;
    if (!settings) return [];
    const rows = [];
    for (const [full, cfg] of settings) {
        if (!String(full).startsWith('core.')) continue;
        if (known.has(full)) continue;
        const blob = `${full} ${cfg?.name || ''} ${cfg?.hint || ''}`;
        if (!CORE_RE.test(blob)) continue;
        const got = getCore(full.slice(5));
        const name = cfg?.name ? (game.i18n?.localize?.(cfg.name) || cfg.name) : full;
        const hint = cfg?.hint ? (game.i18n?.localize?.(cfg.hint) || cfg.hint) : 'Core setting that may affect canvas cost.';
        rows.push({
            ...showRow('extra', full, name, got.ok ? got.value : null, hint, 'Shown because it matched a performance keyword on this Foundry.', got.ok)
        });
    }
    return rows;
}

export function worldLoadRows() {
    const w = worldLoad();
    const d = (key, name, value, how, heap) => showRow('world', key, name, value, how, heap, true);
    return [
        d('world.chat', 'Chat messages', w.messages, 'Old chat is world data. Prune cuts render cost and heap for every client.', 'Each message stays in memory on every user.'),
        d('world.combatants', 'Combatants', w.combatants, 'Tracker, overlays, and turn UI scale with this count.', 'Combatant documents plus tracker DOM.'),
        d('world.modules', 'Active modules', w.modules, 'Every module adds hooks. Shown so you can see load. Not auto-disabled.', 'Module scripts and listeners.'),
        d('world.playlists', 'Playlists', w.playlists, 'Playlist documents in the world.', 'Playlist metadata.'),
        d('world.playlistsPlaying', 'Playing playlists', w.playlistsPlaying, 'Decoding audio costs CPU. Pause unused playlists if FPS dips.', 'Audio buffers on heap.'),
        d('world.audioPlaying', 'Playing playlist sounds', w.audioPlaying, 'Each playing sound is a decoder + mixer node.', 'Decoded audio on heap.'),
        d('world.users', 'Connected users', w.users, 'Each client receives canvas and chat sync.', 'Socket fan-out, not local GPU.'),
        d('world.actors', 'Actors', w.actors, 'World actor documents. Heap when sheets open.', 'Actor data in memory.'),
        d('world.items', 'Items', w.items, 'World item documents.', 'Item data in memory.'),
        d('world.journals', 'Journal entries', w.journals, 'Journal documents and pages.', 'Journal HTML on heap.'),
        d('world.scenes', 'Scenes', w.scenes, 'Scene documents in the world.', 'Scene data; only the viewed scene is on the canvas.'),
        d('world.macros', 'Macros', w.macros, 'Macro documents.', 'Small.'),
        d('world.tables', 'Roll tables', w.tables, 'Table documents.', 'Small unless huge tables.'),
        d('world.cards', 'Card stacks', w.cards, 'Cards documents.', 'Card images if opened.'),
        d('world.folders', 'Folders', w.folders, 'Sidebar folders.', 'Small.'),
        d('world.tokens', 'Tokens on scene', w.tokens, 'Each token is a sprite, often with bars, effects, and vision.', 'Sprites, textures, and vision meshes.'),
        d('world.tokenSight', 'Tokens with sight', w.tokenSight, 'Each sighted token rebuilds LOS.', 'Vision meshes.'),
        d('world.tokenLights', 'Tokens with light', w.tokenLights, 'Token lights are extra light sources.', 'Light textures.'),
        d('world.walls', 'Walls on scene', w.walls, 'LOS and collision scale with wall count.', 'Wall edges in the quadtree.'),
        d('world.doors', 'Doors on scene', w.doors, 'Doors add open/close animation and sound.', 'Door state plus wall edges.'),
        d('world.lights', 'Lights on scene', w.lights, 'Each light is a shader pass. Animated ones cost more (see Animated lights).', 'Light textures and uniforms.'),
        d('world.animatedLights', 'Animated lights (count)', w.animatedLights, 'Same bill as scene Animated lights.', 'Per-light shaders.'),
        d('world.tiles', 'Tiles on scene', w.tiles, 'Tiles are extra textures, often full-resolution.', 'Tile bitmaps on GPU.'),
        d('world.videoTiles', 'Video tiles', w.videoTiles, 'Video decode is CPU + heap. Disable Video setting stops playback.', 'Decoder buffers.'),
        d('world.overheadTiles', 'Overhead / occluding tiles', w.overheadTiles, 'Occlusion masks are extra passes.', 'Occlusion textures.'),
        d('world.sounds', 'Ambient sounds', w.sounds, 'Positional audio mixing.', 'Audio nodes.'),
        d('world.drawings', 'Drawings', w.drawings, 'Vector drawings redraw as the view moves.', 'Graphics objects.'),
        d('world.notes', 'Map notes', w.notes, 'Pins and journal icons on the canvas.', 'Small sprites plus listeners.'),
        d('world.templates', 'Templates', w.templates, 'Measured templates are extra graphics.', 'Graphics objects.'),
        d('world.regions', 'Regions', w.regions, 'Region meshes and behaviors.', 'Region geometry.'),
        d('world.levels', 'Scene levels', w.levels, 'Foundry 14 levels. Each level can hold its own placeables.', 'Per-level canvas state.')
    ];
}

function inspectRow(row, profile, seat) {
    const got = row.read();
    const fmt = row.format || formatUnknown;
    const target = seat ? seat[profile] : null;
    const current = got.ok ? fmt(got.value) : 'unavailable';
    const lean = !seat || seat.lean == null ? 'leave' : fmt(seat.lean);
    const balanced = !seat || seat.balanced == null ? 'leave' : fmt(seat.balanced);
    const power = !seat || seat.power == null ? 'leave' : fmt(seat.power);
    const writable = typeof row.write === 'function' && Boolean(seat) &&
        (seat.lean != null || seat.balanced != null || seat.power != null);
    return {
        group: row.group,
        key: row.key,
        name: row.name,
        how: seat?.how || row.how || 'Class target comes from the VQ seat.',
        heap: seat?.heap || row.heap || '',
        available: got.ok,
        writable,
        raw: got.ok ? got.value : null,
        current,
        lean,
        balanced,
        power,
        next: target == null ? 'leave' : fmt(target),
        changes: Boolean(got.ok && writable && target != null && !sameValue(got.value, target)),
        leanChanges: Boolean(got.ok && seat?.lean != null && !sameValue(got.value, seat.lean)),
        balancedChanges: Boolean(got.ok && seat?.balanced != null && !sameValue(got.value, seat.balanced)),
        powerChanges: Boolean(got.ok && seat?.power != null && !sameValue(got.value, seat.power))
    };
}

export function inspectAll(profile = 'lean', plan = null) {
    const cat = catalog();
    const byKey = new Map((plan?.rows || []).map((row) => [row.key, row]));
    const settings = cat.map((row) => inspectRow(row, profile, byKey.get(row.key)));
    const known = new Set(cat.map((row) => row.key));
    const rows = [...settings, ...liveCanvasRows(), ...worldLoadRows(), ...extraCoreRows(known)];
    const groups = [
        { id: 'writes', title: 'Optimization writes', blurb: 'Client keys also write on every connected player when you Apply. Scene and world keys stay GM. Targets come from the VQ foundry-table organ.' },
        { id: 'client', title: 'Client settings', blurb: 'This Foundry client. Apply writes these here and on every connected player.' },
        { id: 'canvas', title: 'Live canvas', blurb: 'Every canvas.performance key on this Foundry, plus the renderer. Read-only.' },
        { id: 'scene', title: 'This scene', blurb: 'Map size, vision, weather, cycle, and lights. Weather, cycle, and animated lights follow the seat class.' },
        { id: 'world', title: 'World load', blurb: 'Counts that drive FPS and heap. Chat keep is the write. The rest is the bill.' },
        { id: 'extra', title: 'Other core settings on this Foundry', blurb: 'Extra core keys whose name or hint matched a performance keyword. Shown so nothing is missed. Not auto-written.' }
    ].map((group) => {
        const grouped = group.id === 'writes'
            ? rows.filter((row) => row.writable && row.available)
            : rows.filter((row) => row.group === group.id);
        return { ...group, rows: grouped, changeCount: grouped.filter((row) => row.changes).length };
    }).filter((group) => group.rows.length);
    return {
        rows,
        groups,
        changeCount: rows.filter((row) => row.changes).length,
        willChange: rows.filter((row) => row.changes && row.writable)
    };
}

export function readSnapshot(options = {}) {
    const groups = options.groups ? new Set(options.groups) : null;
    const values = {};
    for (const row of catalog()) {
        if (!row.write || row.key === LIGHTS_KEY) continue;
        if (groups && !groups.has(row.group)) continue;
        const got = row.read();
        if (got.ok) values[row.key] = got.value;
    }
    return {
        at: Date.now(),
        values,
        lights: groups && !groups.has('scene') ? [] : snapshotLightAnimations()
    };
}

export async function applySnapshot(snapshot) {
    const applied = [];
    if (!snapshot?.values) return applied;
    for (const row of catalog()) {
        if (!row.write || row.key === LIGHTS_KEY || !(row.key in snapshot.values)) continue;
        const from = row.read();
        try {
            await row.write(snapshot.values[row.key]);
            applied.push({
                key: row.key,
                name: row.name,
                from: from.ok ? row.format(from.value) : 'n/a',
                to: row.format(snapshot.values[row.key]),
                how: row.how,
                heap: row.heap
            });
        } catch (error) {
            applied.push({ key: row.key, name: row.name, error: error.message, how: row.how, heap: row.heap });
        }
    }
    if (snapshot.lights?.length) {
        try {
            const n = await restoreLightAnimations(snapshot.lights);
            applied.push({
                key: LIGHTS_KEY,
                name: 'Animated lights',
                from: 'paused',
                to: `${n} lights restored`,
                how: 'Restored animation type, speed, and intensity per light.',
                heap: 'Animated light shaders return.'
            });
        } catch (error) {
            applied.push({ key: LIGHTS_KEY, name: 'Animated lights', error: error.message });
        }
    }
    return applied;
}

export async function applyWrites(writes, options = {}) {
    const groups = options.groups ? new Set(options.groups) : null;
    const byKey = new Map((options.plan?.rows || []).map((row) => [row.key, row]));
    const applied = [];
    for (const item of writes || []) {
        const row = catalog().find((entry) => entry.key === item.key);
        if (!row?.write) continue;
        if (groups && !groups.has(row.group)) continue;
        const from = row.read();
        if (!from.ok) continue;
        if (sameValue(from.value, item.to)) continue;
        const seat = byKey.get(item.key);
        const fmt = row.format || formatUnknown;
        try {
            await row.write(item.to);
            applied.push({
                key: row.key,
                name: row.name,
                from: fmt(from.value),
                to: fmt(item.to),
                how: seat?.how || '',
                heap: seat?.heap || ''
            });
        } catch (error) {
            applied.push({ key: row.key, name: row.name, error: error.message, how: seat?.how || '', heap: seat?.heap || '' });
        }
    }
    return applied;
}

export async function applyRow(key, profile, plan) {
    const row = catalog().find((entry) => entry.key === key);
    if (!row?.write) throw new Error(`No write for ${key}`);
    const seat = plan?.rows?.find((entry) => entry.key === key);
    if (!seat) throw new Error(`VQ seat has no class row for ${key}`);
    const target = seat[profile];
    if (target == null) throw new Error(`${row.name} leaves ${profile} as-is`);
    const from = row.read();
    if (!from.ok) throw new Error(`${row.name} is unavailable on this Foundry`);
    await row.write(target);
    const fmt = row.format || formatUnknown;
    return {
        key: row.key,
        name: row.name,
        from: fmt(from.value),
        to: fmt(target),
        how: seat.how,
        heap: seat.heap
    };
}

export async function applyProfile(profile, options = {}) {
    const plan = options.plan;
    if (!plan?.writes) return [];
    return applyWrites(plan.writes, options);
}
