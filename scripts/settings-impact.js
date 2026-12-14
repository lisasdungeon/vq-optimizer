/**
 * Everything the optimizer reads or writes: client settings, live canvas,
 * this scene, world load, and extra core keys found on this Foundry.
 */

import { worldLoad } from './sample.js';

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
    {
        id: 'lean',
        label: 'Lean',
        text: 'Cuts for weak clients. Performance Low, 30 FPS cap, animations off, chat keep 50.'
    },
    {
        id: 'balanced',
        label: 'Balanced',
        text: 'Typical desktop. Performance Medium, 60 FPS cap, animations on, chat keep 200.'
    },
    {
        id: 'power',
        label: 'Strict',
        text: 'Tightest GPU budget, for tables that still hitch after Lean. Same writes as Lean, 24 FPS cap, chat keep 25.'
    }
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

function core(key, name, how, heap, format, lean, balanced, power = lean) {
    return {
        group: 'client',
        key: `core.${key}`,
        name,
        how,
        heap,
        format,
        lean,
        balanced,
        power,
        read: () => getCore(key),
        write: async (v) => game.settings.set('core', key, v)
    };
}

function sceneField(path, name, how, heap, format, lean, balanced, write, power = lean) {
    return {
        group: 'scene',
        key: `scene.${path}`,
        name,
        how,
        heap,
        format,
        lean,
        balanced,
        power,
        read: () => getScene(path),
        write
    };
}

export function catalog() {
    return [
        core('performanceMode', 'Performance Mode', 'Master switch. Low cuts light quality, textures, and animation. Biggest FPS gain on weak clients.', 'Lower mode keeps fewer GPU buffers alive.', mode, 0, 1),
        core('maxFPS', 'Maximum Framerate', 'Caps how many times the canvas draws per second. Lean 30, Balanced 60, Strict 24.', 'Fewer frames means fewer objects created each second.', num, 30, 60, 24),
        core('photosensitiveMode', 'Photosensitive Mode', 'Stops strobe and flash effects that spike GPU.', 'Fewer effect loops, fewer short-lived objects.', onOff, true, false),
        core('visionAnimation', 'Token Vision Animation', 'Off: vision updates when the token arrives, not while it moves. Saves work on every move.', 'Less per-frame vision mesh rebuild.', onOff, false, true),
        core('lightAnimation', 'Light Source Animation', 'Off: torch/fog/wave shaders stop. Animated lights are a top FPS killer.', 'Shaders and noise textures drop out of the frame loop.', onOff, false, true),
        core('tokenAnimation', 'Token Animation', 'Off: tokens skip move/idle animation frames.', 'Fewer sprite ticker callbacks.', onOff, false, true),
        core('lightSoftEdges', 'Soft Light Edges', 'Off: hard light edges. Soft edges are extra blur passes.', 'Smaller light-map work.', onOff, false, true),
        core('softShadows', 'Soft Shadows', 'Off: drops soft shadow filtering. Missing on some Foundry 14 builds.', 'Fewer shadow-map samples.', onOff, false, true),
        core('mipmap', 'Zoomed Texture Antialiasing (mipmap)', 'On: uses mipmaps when zoomed out (cheaper). Off looks sharper and costs more.', 'Mipmaps keep GPU from sampling huge textures at distance.', mip, 'ON', 'ON'),
        core('msaa', 'MSAA', 'Multisample anti-aliasing. Off is a large GPU save.', 'Fewer extra canvas samples per pixel.', onOff, false, false),
        core('smaa', 'SMAA', 'Post-process anti-aliasing. Off saves a full-screen pass.', 'One less screen-sized buffer.', onOff, false, true),
        core('pixelRatio', 'Pixel Ratio', '1.0 renders at CSS pixels. 2.0 on retina roughly quadruples fill rate.', 'Lower ratio shrinks the canvas framebuffer.', num, 1, null),
        core('disableVideo', 'Disable Video', 'On: scene/tile videos do not decode. Video is expensive CPU and heap.', 'No video decoder buffers.', onOff, true, false),
        core('scrollingStatusText', 'Scrolling Status Text', 'Off: no floating combat text. Saves ticker + bitmap text.', 'Fewer transient text objects.', onOff, false, true),
        core('chatBubbles', 'Chat Bubbles', 'Off: no token speech bubbles on canvas.', 'Fewer PIXI text textures.', onOff, false, true),
        core('chatBubblesPan', 'Pan to Chat Bubbles', 'Off: camera does not pan when bubbles appear.', 'No extra pan animations.', onOff, false, true),
        core('vsync', 'VSync', 'Sync to display refresh. Leave unless tearing is a problem.', 'Can cap FPS to the monitor.', onOff, null, null),
        core('tokenDragPreview', 'Token Drag Preview', 'Live drag ghost. Extra sprite while moving tokens.', 'One extra token mesh while dragging.', onOff, false, true),
        core('leftClickRelease', 'Left-Click Release', 'Shown if present. Pointer handling, not GPU.', 'No heap change.', onOff, null, null),

        sceneField('tokenVision', 'Token Vision', 'On: LOS and fog per token. Heavy with many sighted tokens. Gameplay setting: shown, not auto-changed.', 'Vision meshes per token.', onOff, null, null, null),
        sceneField('fog.exploration', 'Fog Exploration', 'On: fog texture grows as tokens walk. Extra texture + disk.', 'Fog texture on heap and GPU.', onOff, null, null, null),
        sceneField('weather', 'Weather Effect', 'Weather shaders run every frame. Lean clears it.', 'Weather particle/shader objects.', empty, '', null, async (v) => canvas.scene.update({ weather: v })),
        sceneField('padding', 'Scene Padding', 'Higher padding makes a larger canvas. Shown, not auto-changed.', 'Bigger render target.', num, null, null, null),
        sceneField('width', 'Scene Width (px)', 'Map pixel width. Huge maps cost fill rate.', 'Larger background texture.', num, null, null, null),
        sceneField('height', 'Scene Height (px)', 'Map pixel height. Huge maps cost fill rate.', 'Larger background texture.', num, null, null, null),
        sceneField('environment.darknessLevel', 'Darkness Level', 'Higher darkness with vision is more LOS work.', 'Vision + lighting uniforms.', num, null, null, null),
        sceneField('environment.darknessLevelLock', 'Darkness Lock', 'Stops time-of-day darkness changes.', 'No extra buffers.', onOff, null, null, null),
        sceneField('environment.cycle', 'Environment Cycle', 'Animates base/dark ambience. Lean turns it off.', 'Per-frame environment uniforms.', onOff, false, null, async (v) => canvas.scene.update({ 'environment.cycle': v })),
        sceneField('environment.globalLight.enabled', 'Global Light', 'On: whole scene lit. Can be cheaper than many lights, or extra with vision.', 'Depends on light count.', onOff, null, null, null),
        sceneField('environment.globalLight.shadows', 'Global Light Shadows', 'Shadow strength on the scene ambience.', 'Shadow samples in the light shader.', num, null, null, null),
        sceneField('environment.base.shadows', 'Base Ambience Shadows', 'Shadow strength at darkness 0.', 'Lighting uniforms.', num, null, null, null),
        {
            group: 'scene',
            key: LIGHTS_KEY,
            name: 'Animated lights',
            how: 'Count of lights with an animation type (torch, wave, fog). Lean pauses them.',
            heap: 'Each animated light runs a shader every frame.',
            format: num,
            lean: 0,
            balanced: null,
            power: 0,
            read: () => ({ ok: Boolean(canvas?.scene), value: countAnimatedLights() }),
            write: async (v) => {
                if (Number(v) === 0) await pauseLightAnimations();
            }
        },
        {
            group: 'world',
            key: `${MODULE_ID}.chatKeep`,
            name: 'Chat keep count',
            how: 'Prune deletes older ChatMessage documents. Big logs cost chat render FPS and heap on every client.',
            heap: 'Each message is world data synced to every user.',
            format: num,
            lean: 50,
            balanced: 200,
            power: 25,
            read: () => getMod('chatKeep'),
            write: (v) => game.settings.set(MODULE_ID, 'chatKeep', Number(v))
        }
    ];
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

function inspectRow(row, profile) {
    const got = row.read();
    const fmt = row.format || formatUnknown;
    const target = row[profile];
    const current = got.ok ? fmt(got.value) : 'unavailable';
    const lean = row.lean == null ? 'leave' : fmt(row.lean);
    const balanced = row.balanced == null ? 'leave' : fmt(row.balanced);
    const power = row.power == null ? 'leave' : fmt(row.power);
    return {
        group: row.group,
        key: row.key,
        name: row.name,
        how: row.how,
        heap: row.heap,
        available: got.ok,
        writable: typeof row.write === 'function' && (row.lean != null || row.balanced != null || row.power != null),
        raw: got.ok ? got.value : null,
        current,
        lean,
        balanced,
        power,
        next: target == null ? 'leave' : fmt(target),
        changes: Boolean(got.ok && target != null && got.value !== target),
        leanChanges: Boolean(got.ok && row.lean != null && got.value !== row.lean),
        balancedChanges: Boolean(got.ok && row.balanced != null && got.value !== row.balanced),
        powerChanges: Boolean(got.ok && row.power != null && got.value !== row.power)
    };
}

export function inspectAll(profile = 'lean') {
    const cat = catalog();
    const settings = cat.map((row) => inspectRow(row, profile));
    const known = new Set(cat.map((row) => row.key));
    const rows = [...settings, ...liveCanvasRows(), ...worldLoadRows(), ...extraCoreRows(known)];
    const groups = [
        { id: 'writes', title: 'Optimization writes', blurb: 'Client keys also write on every connected player when you Apply. Scene and world keys stay GM.' },
        { id: 'client', title: 'Client settings', blurb: 'This Foundry client. Apply writes these here and on every connected player.' },
        { id: 'canvas', title: 'Live canvas', blurb: 'Every canvas.performance key on this Foundry, plus the renderer. Read-only.' },
        { id: 'scene', title: 'This scene', blurb: 'Map size, vision, weather, cycle, and lights. Weather, cycle, and animated lights change on Lean.' },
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

export async function applyRow(key, profile) {
    const row = catalog().find((entry) => entry.key === key);
    if (!row?.write) throw new Error(`No write for ${key}`);
    const target = row[profile];
    if (target == null) throw new Error(`${row.name} leaves ${profile} as-is`);
    const from = row.read();
    if (!from.ok) throw new Error(`${row.name} is unavailable on this Foundry`);
    await row.write(target);
    return {
        key: row.key,
        name: row.name,
        from: row.format(from.value),
        to: row.format(target),
        how: row.how,
        heap: row.heap
    };
}

export async function applyProfile(profile, options = {}) {
    const groups = options.groups ? new Set(options.groups) : null;
    const applied = [];
    for (const row of catalog()) {
        if (groups && !groups.has(row.group)) continue;
        const target = row[profile];
        if (target == null || !row.write) continue;
        const from = row.read();
        if (!from.ok) continue;
        try {
            await row.write(target);
            applied.push({
                key: row.key,
                name: row.name,
                from: row.format(from.value),
                to: row.format(target),
                how: row.how,
                heap: row.heap
            });
        } catch (error) {
            applied.push({ key: row.key, name: row.name, error: error.message, how: row.how, heap: row.heap });
        }
    }
    return applied;
}
