/**
 * Push client performance writes to every connected Foundry seat.
 * Scene and world writes stay on the GM. Late joiners follow tableProfile.
 */

import { collectSample, resetFrameWindow } from './sample.js';
import { applyWrites, applySnapshot, profileLabel, readSnapshot } from './settings-impact.js';

export const SOCKET = 'module.vq-optimizer';
const MODULE_ID = 'vq-optimizer';
const PROFILES = new Set(['lean', 'balanced', 'power']);

let localSnapshot = null;

function envelope(type, extra = {}) {
    return { type, userId: game.user?.id || null, ...extra };
}

function senderIsGM(payload) {
    const user = game.users?.get?.(payload?.userId);
    return Boolean(user?.isGM);
}

function slimSample(full, extra = {}) {
    return {
        at: full.at,
        userId: full.userId,
        userName: full.userName,
        isGM: full.isGM,
        fps: {
            fps: full.fps?.fps ?? null,
            fpsAvg: full.fps?.fpsAvg ?? null,
            fps1low: full.fps?.fps1low ?? null,
            jitterMs: full.fps?.jitterMs ?? null,
            spikes: full.fps?.spikes ?? 0
        },
        net: {
            latencyMs: full.net?.latencyMs ?? null,
            jitterMs: full.net?.jitterMs ?? null
        },
        heap: {
            available: Boolean(full.heap?.available),
            usedMb: full.heap?.usedMb ?? null
        },
        ...extra
    };
}

function readStoredSnapshot() {
    try {
        const raw = game.settings.get(MODULE_ID, 'clientSnapshot');
        if (!raw) return null;
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (parsed?.values && typeof parsed.values === 'object') return parsed;
    } catch {
        return null;
    }
    return null;
}

async function writeStoredSnapshot(snapshot) {
    const raw = snapshot?.values ? JSON.stringify(snapshot) : '';
    try {
        await game.settings.set(MODULE_ID, 'clientSnapshot', raw);
    } catch {
        return;
    }
}

export function emitSample(extra = {}) {
    const sample = slimSample(collectSample(), extra);
    game.socket?.emit(SOCKET, envelope('sample', { sample }));
    return sample;
}

function readStoredWrites() {
    try {
        const raw = game.settings.get(MODULE_ID, 'tableWrites');
        if (!raw) return [];
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export async function applyFromTable(profile, writes) {
    if (!PROFILES.has(profile)) return [];
    const list = Array.isArray(writes) && writes.length ? writes : readStoredWrites();
    if (!list.length) {
        emitSample({ applied: { profile, count: 0, error: 'no seat writes' } });
        return [];
    }
    try {
        localSnapshot = localSnapshot || readStoredSnapshot() || readSnapshot({ groups: ['client'] });
        await writeStoredSnapshot(localSnapshot);
        const applied = await applyWrites(list, { groups: ['client'] });
        resetFrameWindow('apply');
        emitSample({ applied: { profile, count: applied.length } });
        ui.notifications?.info(`Vortex Quantum applied ${profileLabel(profile)} on this client (${applied.length} writes).`);
        return applied;
    } catch (error) {
        emitSample({ applied: { profile, count: 0, error: error.message } });
        ui.notifications?.error(`Vortex Quantum apply failed: ${error.message}`);
        return [];
    }
}

export async function restoreFromTable() {
    const snap = localSnapshot || readStoredSnapshot();
    if (!snap?.values) {
        emitSample({ applied: { profile: 'restore', count: 0, error: 'no snapshot' } });
        return [];
    }
    const applied = await applySnapshot(snap);
    resetFrameWindow('apply');
    localSnapshot = null;
    await writeStoredSnapshot(null);
    emitSample({ applied: { profile: 'restore', count: applied.length } });
    ui.notifications?.info('Vortex Quantum restored this client.');
    return applied;
}

export function handleSocket(payload) {
    if (!payload?.type) return;
    if (payload.type === 'sample-request') {
        emitSample();
        return;
    }
    if (payload.type === 'apply-profile' && PROFILES.has(payload.profile) && senderIsGM(payload)) {
        void applyFromTable(payload.profile, payload.writes);
        return;
    }
    if (payload.type === 'restore-table' && senderIsGM(payload)) {
        void restoreFromTable();
        return;
    }
    if (payload.type === 'sample' && game.user?.isGM && payload.sample) {
        Hooks.callAll('vqOptimizer.clientSample', payload.sample);
    }
}

let sampleTimer = null;

function askSamplesSoon() {
    if (sampleTimer) clearTimeout(sampleTimer);
    sampleTimer = setTimeout(() => {
        sampleTimer = null;
        requestSamples();
    }, 3000);
}

export async function pushProfile(profile, writes = []) {
    if (!game.user?.isGM || !PROFILES.has(profile)) return;
    const list = Array.isArray(writes) ? writes : [];
    await game.settings.set(MODULE_ID, 'tableProfile', profile);
    await game.settings.set(MODULE_ID, 'tableWrites', JSON.stringify(list));
    game.socket.emit(SOCKET, envelope('apply-profile', { profile, writes: list }));
    askSamplesSoon();
}

export async function pushRestore() {
    if (!game.user?.isGM) return;
    await game.settings.set(MODULE_ID, 'tableProfile', '');
    await game.settings.set(MODULE_ID, 'tableWrites', '');
    game.socket.emit(SOCKET, envelope('restore-table'));
    askSamplesSoon();
}

export function requestSamples() {
    game.socket.emit(SOCKET, envelope('sample-request'));
}

export function followTableProfileOnReady() {
    if (game.user?.isGM) {
        emitSample();
        return;
    }
    const profile = game.settings.get(MODULE_ID, 'tableProfile');
    if (profile) void applyFromTable(profile);
    else emitSample();
}

export function tableClientRows(clientsMap, localSample, tableProfile) {
    const mine = localSample?.userId;
    if (mine) {
        const prev = clientsMap.get(mine) || {};
        clientsMap.set(mine, {
            ...prev,
            ...localSample,
            applied: localSample.applied || prev.applied
        });
    }
    return [...(game.users || [])].filter((user) => user.active).map((user) => {
        const sample = clientsMap.get(user.id);
        return {
            userId: user.id,
            userName: user.name,
            gm: Boolean(user.isGM),
            fps: sample?.fps?.fps ?? 'n/a',
            jitterMs: sample?.fps?.jitterMs ?? 'n/a',
            heap: sample?.heap?.usedMb ?? 'n/a',
            ping: sample?.net?.latencyMs ?? 'n/a',
            profile: profileLabel(sample?.applied?.profile || tableProfile),
            writes: sample?.applied?.count ?? '',
            error: sample?.applied?.error || ''
        };
    });
}
