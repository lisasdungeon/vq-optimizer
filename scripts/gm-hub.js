import {
    collectSample,
    sampleSummary,
    startFrameWatch,
    resetFrameWindow,
    holdPacingBaseline,
    readPacingBaseline
} from './sample.js';
import { inspectAll, applyProfile, applySnapshot, readSnapshot, applyRow, profileLabel, PROFILE_GLOSS, collectNow } from './settings-impact.js';
import { chatStats, pruneChat } from './chat-prune.js';
import { buildReportPdf, reportBlocks, downloadPdf } from './pdf-report.js';
import { pushProfile, pushRestore, requestSamples, tableClientRows } from './table-sync.js';
import { classProcessContext, classWrites, extractClassPlan } from './seat-plan.js';

const MODULE_ID = 'vq-optimizer';
const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

function api() {
    return game.modules.get(MODULE_ID)?.api;
}

function baselineNote(baseline) {
    if (!baseline) return '';
    const scene = baseline.sceneName || 'this scene';
    return `Held on ${scene}.`;
}

function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export class OptimizerGMHub extends HandlebarsApplicationMixin(ApplicationV2) {
    _timer = null;
    _abort = null;
    _askedTable = false;
    _clients = new Map();
    snapshot = null;
    lastApplied = [];
    lastPrune = null;
    profile = 'lean';
    seatPlan = null;

    static DEFAULT_OPTIONS = {
        id: 'vq-optimizer-gm-hub',
        classes: ['vq-optimizer', 'vq-gm-hub'],
        window: {
            icon: 'fa-solid fa-gauge-high',
            title: 'VQOPT.Hub.Title',
            resizable: true
        },
        position: { width: 980, height: 820 },
        actions: {
            applyLean: OptimizerGMHub.onApplyLean,
            applyBalanced: OptimizerGMHub.onApplyBalanced,
            applyPower: OptimizerGMHub.onApplyPower,
            restore: OptimizerGMHub.onRestore,
            pruneChat: OptimizerGMHub.onPruneChat,
            exportPdf: OptimizerGMHub.onExportPdf,
            holdBaseline: OptimizerGMHub.onHoldBaseline,
            refresh: OptimizerGMHub.onRefresh,
            askClients: OptimizerGMHub.onAskClients,
            togglePowerUser: OptimizerGMHub.onTogglePowerUser,
            writeRow: OptimizerGMHub.onWriteRow
        }
    };

    static PARTS = {
        main: { template: `modules/${MODULE_ID}/templates/gm-hub.hbs`, scrollable: ['.vq-body'] }
    };

    async pullClassPlan() {
        if (this._pulling) return { plan: this.seatPlan, error: null };
        this._pulling = true;
        try {
            const body = await api()?.process?.('foundry-table plan', classProcessContext(this.profile, collectNow()));
            const plan = extractClassPlan(body);
            if (plan) this.seatPlan = plan;
            return { plan: this.seatPlan, error: plan ? null : 'VQ seat did not return foundry.table-class.v1' };
        } catch (error) {
            return { plan: this.seatPlan, error: error.message };
        } finally {
            this._pulling = false;
        }
    }

    async _prepareContext() {
        const sample = collectSample();
        const summary = sampleSummary(sample);
        const pulled = await this.pullClassPlan();
        const inspected = inspectAll(this.profile, this.seatPlan);
        let bridge = { seats: [] };
        try {
            bridge = await api()?.status?.() || bridge;
        } catch (error) {
            bridge = { seats: [], error: error.message };
        }
        if (pulled.error) {
            bridge = { ...bridge, error: pulled.error };
        }
        const chat = chatStats();
        let powerUser = false;
        try {
            powerUser = Boolean(game.settings.get(MODULE_ID, 'powerUser'));
        } catch {
            powerUser = false;
        }
        const selectedLabel = profileLabel(this.profile);
        let tableProfile = '';
        try {
            tableProfile = game.settings.get(MODULE_ID, 'tableProfile') || '';
        } catch {
            tableProfile = '';
        }
        return {
            sample,
            summary,
            groups: inspected.groups,
            changeCount: inspected.changeCount,
            willChange: inspected.willChange || [],
            rowCount: inspected.rows?.length || 0,
            chat,
            chatKeep: Number(game.settings.get(MODULE_ID, 'chatKeep') || 100),
            bridge,
            tableProfile: tableProfile ? profileLabel(tableProfile) : 'none',
            clients: tableClientRows(this._clients, sample, tableProfile),
            lastApplied: this.lastApplied,
            lastPrune: this.lastPrune,
            hasSnapshot: Boolean(this.snapshot),
            profile: this.profile,
            profileLabel: selectedLabel,
            profiles: this.seatPlan?.gloss || PROFILE_GLOSS,
            powerUser,
            hasBaseline: Boolean(readPacingBaseline()),
            baselineCaption: baselineNote(readPacingBaseline())
        };
    }

    async _onRender(context, options) {
        await super._onRender(context, options);
        startFrameWatch();
        this._abort?.abort();
        this._abort = new AbortController();
        if (!this._timer) {
            this._timer = setInterval(() => {
                if (this.rendered) this.render({ force: true });
            }, 2000);
        }
        this._sampleHook = this._sampleHook || ((sample) => {
            if (sample?.userId) this._clients.set(sample.userId, sample);
            this.render({ force: true });
        });
        Hooks.off('vqOptimizer.clientSample', this._sampleHook);
        Hooks.on('vqOptimizer.clientSample', this._sampleHook);
        if (!this._askedTable) {
            this._askedTable = true;
            requestSamples();
        }
    }

    reportPayload(bridge = { seats: [] }) {
        const sample = collectSample();
        const inspected = inspectAll(this.profile, this.seatPlan);
        return {
            sample,
            summary: sampleSummary(sample),
            groups: inspected.groups,
            gloss: this.seatPlan?.gloss || PROFILE_GLOSS,
            applied: this.lastApplied,
            prune: this.lastPrune,
            bridge,
            clients: tableClientRows(this._clients, sample, game.settings.get(MODULE_ID, 'tableProfile') || ''),
            baseline: readPacingBaseline()
        };
    }

    async _onClose(options) {
        clearInterval(this._timer);
        this._timer = null;
        this._abort?.abort();
        if (this._sampleHook) Hooks.off('vqOptimizer.clientSample', this._sampleHook);
        return super._onClose(options);
    }

    static async onRefresh() {
        await this.render({ force: true });
    }

    static async onAskClients() {
        requestSamples();
        ui.notifications?.info('Asked the table for FPS, jitter, heap, and ping.');
    }

    static async onApplyLean() {
        await this._apply('lean');
    }

    static async onApplyBalanced() {
        await this._apply('balanced');
    }

    static async onApplyPower() {
        const gloss = this.seatPlan?.gloss?.find((entry) => entry.id === 'power')?.text
            || 'Strict is the tightest GPU budget from the VQ seat.';
        const ok = await DialogV2.confirm({
            window: { title: 'Apply Strict' },
            content: `<p>${gloss} A snapshot is taken if you do not have one.</p>`
        });
        if (!ok) return;
        await this._apply('power');
    }

    static async onTogglePowerUser() {
        const next = !game.settings.get(MODULE_ID, 'powerUser');
        await game.settings.set(MODULE_ID, 'powerUser', next);
        this.profile = next ? 'power' : 'lean';
        await this.render({ force: true });
    }

    static async onWriteRow(_event, target) {
        const key = target?.dataset?.key;
        const profile = target?.dataset?.profile || 'power';
        if (!key) return;
        this.snapshot = this.snapshot || readSnapshot();
        try {
            const row = await applyRow(key, profile, this.seatPlan);
            this.lastApplied = [row];
            await this.render({ force: true });
            ui.notifications?.info(`Wrote ${row.name} to ${row.to}.`);
        } catch (error) {
            ui.notifications?.error(error.message);
        }
    }

    async _apply(profile) {
        if (!game.user.isGM) return;
        this.profile = profile;
        const pulled = await this.pullClassPlan();
        if (!this.seatPlan?.writes) {
            ui.notifications?.error(pulled.error || 'VQ seat did not return a Foundry class plan.');
            return;
        }
        this.snapshot = this.snapshot || readSnapshot();
        this.lastApplied = await applyProfile(profile, { plan: this.seatPlan });
        resetFrameWindow('apply');
        const mine = collectSample();
        if (mine.userId) {
            this._clients.set(mine.userId, { ...mine, applied: { profile, count: this.lastApplied.length } });
        }
        await pushProfile(profile, classWrites(this.seatPlan));
        await this.render({ force: true });
        ui.notifications?.info(`Applied ${profileLabel(profile)} here and on the table (${this.lastApplied.length} GM writes).`);
    }

    static async onRestore() {
        if (!this.snapshot) {
            ui.notifications?.warn('No snapshot yet. Apply Lean or Balanced first.');
            return;
        }
        this.lastApplied = await applySnapshot(this.snapshot);
        resetFrameWindow('apply');
        const mine = collectSample();
        if (mine.userId) {
            this._clients.set(mine.userId, { ...mine, applied: { profile: 'restore', count: this.lastApplied.length } });
        }
        await pushRestore();
        await this.render({ force: true });
        ui.notifications?.info('Restored this client and the table from snapshots.');
    }

    static async onPruneChat() {
        const keep = Number(game.settings.get(MODULE_ID, 'chatKeep') || 100);
        const stats = chatStats();
        const drop = Math.max(0, stats.count - keep);
        const ok = await DialogV2.confirm({
            window: { title: 'Prune chat' },
            content: `<p>Delete ${drop} oldest chat messages and keep the newest ${keep}?</p><p>This is world data. Every client loses those messages.</p>`
        });
        if (!ok) return;
        this.lastPrune = await pruneChat(keep);
        await this.render({ force: true });
        ui.notifications?.info(`Pruned ${this.lastPrune.deleted} messages. Kept ${this.lastPrune.kept}.`);
    }

    static async onHoldBaseline() {
        const held = holdPacingBaseline(collectSample());
        await this.render({ force: true });
        const name = held?.sceneName || 'this scene';
        ui.notifications?.info(`Held pacing baseline on ${name}. Apply, wait for the window to fill, then export.`);
    }

    static async onExportPdf() {
        let bridge = { seats: [] };
        try {
            bridge = await api()?.status?.() || bridge;
        } catch (error) {
            bridge = { seats: [], error: error.message };
        }
        const bytes = buildReportPdf(reportBlocks(this.reportPayload(bridge)));
        downloadPdf(`vq-optimizer-report-${stamp()}.pdf`, bytes);
    }
}

export function openGMHub() {
    if (!game.user?.isGM) {
        ui.notifications?.warn('The optimizer hub is GM only.');
        return;
    }
    const existing = foundry.applications?.instances?.get?.('vq-optimizer-gm-hub');
    if (existing) {
        existing.render({ force: true });
        existing.bringToFront?.();
        return existing;
    }
    const app = new OptimizerGMHub();
    app.render({ force: true });
    return app;
}
