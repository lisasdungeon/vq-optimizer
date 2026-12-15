/**
 * Readable letter PDF: headings, short lines, generous spacing.
 */

import { PROFILE_GLOSS, PROFILE_LABELS } from './settings-impact.js';
import { pacingCaption } from './sample.js';

function viewLine(label, view) {
    if (!view) return `${label}: n/a`;
    return `${label}: x ${view.x ?? 'n/a'}  y ${view.y ?? 'n/a'}  scale ${view.scale ?? 'n/a'}`;
}

function numDelta(label, from, to, unit = '') {
    const u = unit ? ` ${unit}` : '';
    if (from == null && to == null) return `${label}: n/a`;
    if (from === to) return `${label}: ${from}${u}`;
    return `${label}: ${from ?? 'n/a'}${u} -> ${to ?? 'n/a'}${u}`;
}

function pushBaseline(blocks, baseline, sample) {
    if (!baseline) {
        blocks.push({
            type: 'note',
            text: 'No pacing baseline held. Hold baseline on this scene, apply, wait for the window to fill, then export again for a same-scene pair.'
        });
        return;
    }
    const scene = sample?.scene || {};
    const same = baseline.sceneId && baseline.sceneId === scene.id;
    const held = new Date(baseline.at || Date.now()).toUTCString();
    blocks.push({ type: 'h2', text: 'Baseline' });
    blocks.push({ type: 'body', text: `Held ${held}    ${baseline.sceneName || 'n/a'}    id ${baseline.sceneId || 'n/a'}` });
    if (!same) {
        blocks.push({
            type: 'note',
            text: `Baseline scene differs from this report (${scene.name || 'n/a'}, id ${scene.id || 'n/a'}). Hold a new baseline here for a before/after pair.`
        });
        return;
    }
    const fps = sample?.fps || {};
    blocks.push({ type: 'note', text: 'Same scene. Window FPS, jitter, 1% low, and heap vs the held baseline.' });
    blocks.push({ type: 'body', text: numDelta('Window FPS', baseline.fps?.fps, fps.fps) });
    blocks.push({ type: 'body', text: numDelta('Frame', baseline.fps?.frameMs, fps.frameMs, 'ms') });
    blocks.push({ type: 'body', text: numDelta('1% low', baseline.fps?.fps1low, fps.fps1low) });
    blocks.push({ type: 'body', text: numDelta('Jitter', baseline.fps?.jitterMs, fps.jitterMs, 'ms') });
    blocks.push({ type: 'body', text: numDelta('Heap', baseline.heapMb, sample?.heap?.usedMb, 'MB') });
    blocks.push({ type: 'body', text: numDelta('Tokens', baseline.tokens, scene.tokens) });
    blocks.push({ type: 'body', text: numDelta('Walls', baseline.walls, scene.walls) });
    blocks.push({ type: 'body', text: viewLine('Baseline view', baseline.view) });
    blocks.push({ type: 'body', text: viewLine('This view', scene.view) });
}

function profileLine(label, value, differs, current) {
    const shown = value == null || value === '' ? 'leave' : String(value);
    if (shown === 'leave') return `${label}: leave`;
    if (differs) return `${label}: ${shown}  currently ${current}`;
    return `${label}: ${shown}`;
}

function pdfEscape(text) {
    return String(text ?? '')
        .replace(/[^\x20-\x7E]/g, '?')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');
}

function wrapLine(text, width) {
    const raw = String(text ?? '');
    if (raw.length <= width) return [raw];
    const out = [];
    let rest = raw;
    while (rest.length > width) {
        let cut = rest.lastIndexOf(' ', width);
        if (cut < 24) cut = width;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut).trimStart();
    }
    if (rest) out.push(rest);
    return out;
}

function expandBlocks(blocks) {
    const lines = [];
    for (const block of blocks) {
        if (!block || block.type === 'blank') {
            lines.push({ kind: 'blank', text: '' });
            continue;
        }
        if (block.type === 'h1') {
            lines.push({ kind: 'h1', text: block.text });
            continue;
        }
        if (block.type === 'h2') {
            lines.push({ kind: 'blank', text: '' });
            lines.push({ kind: 'h2', text: block.text });
            continue;
        }
        const width = block.type === 'note' ? 70 : 78;
        for (const part of wrapLine(block.text, width)) {
            lines.push({ kind: block.type === 'note' ? 'note' : 'body', text: part });
        }
    }
    return lines;
}

function pageContent(lines, pageNo, pageCount) {
    const ops = [];
    let y = 748;
    const write = (font, size, text) => {
        ops.push('BT', `/${font} ${size} Tf`, `48 ${y} Td`, `(${pdfEscape(text)}) Tj`, 'ET');
    };
    for (const line of lines) {
        if (y < 56) break;
        if (line.kind === 'blank') {
            y -= 10;
            continue;
        }
        if (line.kind === 'h1') {
            write('F2', 18, line.text);
            y -= 26;
            continue;
        }
        if (line.kind === 'h2') {
            write('F2', 13, line.text);
            y -= 20;
            continue;
        }
        if (line.kind === 'note') {
            write('F1', 10, line.text);
            y -= 14;
            continue;
        }
        write('F1', 11, line.text);
        y -= 15;
    }
    ops.push('BT', '/F1 9 Tf', `48 28 Td`, `(Page ${pageNo} of ${pageCount}) Tj`, 'ET');
    return ops.join('\n');
}

export function buildReportPdf(blocks) {
    const lines = expandBlocks(blocks);
    const perPage = 38;
    const chunks = [];
    for (let i = 0; i < lines.length; i += perPage) chunks.push(lines.slice(i, i + perPage));
    if (!chunks.length) chunks.push([{ kind: 'body', text: 'Empty report.' }]);

    const pageCount = chunks.length;
    const objs = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[7] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
    objs[8] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
    const pageIds = [];
    let nextId = 9;
    for (let i = 0; i < pageCount; i++) {
        const pageId = nextId++;
        const contentId = nextId++;
        pageIds.push(pageId);
        const stream = pageContent(chunks[i], i + 1, pageCount);
        objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
        objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 7 0 R /F2 8 0 R >> >> >>`;
    }
    objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`;

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    const maxId = nextId - 1;
    for (let id = 1; id <= maxId; id++) {
        offsets[id] = pdf.length;
        pdf += `${id} 0 obj\n${objs[id] || '<< >>'}\nendobj\n`;
    }
    const xrefAt = pdf.length;
    let xref = `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
    for (let id = 1; id <= maxId; id++) {
        xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += xref;
    pdf += `trailer << /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
    return new TextEncoder().encode(pdf);
}

export function reportBlocks(report) {
    const sample = report.sample || {};
    const summary = report.summary || {};
    const when = new Date(sample.at || Date.now()).toUTCString();
    const blocks = [
        { type: 'h1', text: 'Vortex Quantum Optimizer Report' },
        { type: 'body', text: when },
        { type: 'body', text: `World: ${sample.world || 'n/a'}     User: ${sample.userName || 'n/a'}` },
        { type: 'h2', text: 'Profiles' },
        {
            type: 'note',
            text: 'Each profile is a write set. If a profile value differs from Now, the line includes the current value. leave means that profile does not write the key.'
        }
    ];
    const gloss = Array.isArray(report.gloss) && report.gloss.length ? report.gloss : PROFILE_GLOSS;
    for (const entry of gloss) {
        blocks.push({ type: 'body', text: `${entry.label}: ${entry.text}` });
    }
    const capNote = sample.fps?.atCap ? 'at cap' : 'below cap';
    blocks.push(
        { type: 'h2', text: 'Live sample' },
        { type: 'note', text: pacingCaption(sample.fps) },
        { type: 'note', text: 'Window FPS and frame time share this window. Last tick is one PIXI frame. Cap is ticker.maxFPS.' },
        { type: 'body', text: `Window FPS: ${sample.fps?.fps ?? 'n/a'}    Frame: ${sample.fps?.frameMs ?? 'n/a'} ms    Cap: ${sample.fps?.maxFps ?? 'n/a'} (${capNote})` },
        { type: 'body', text: `Last tick: ${sample.fps?.lastFps ?? 'n/a'} FPS    ${sample.fps?.lastMs ?? 'n/a'} ms` },
        { type: 'body', text: `Frame min/max: ${sample.fps?.frameMinMs ?? 'n/a'} / ${sample.fps?.frameMaxMs ?? 'n/a'} ms` },
        { type: 'body', text: `Frame jitter: ${sample.fps?.jitterMs ?? 'n/a'} ms (${sample.fps?.jitterPct ?? 'n/a'}%)    1% low: ${sample.fps?.fps1low ?? 'n/a'}    spikes: ${sample.fps?.spikes ?? 0}` },
        { type: 'body', text: `Ping: ${sample.net?.latencyMs ?? 'n/a'} ms    net jitter: ${sample.net?.jitterMs ?? 'n/a'} ms` },
        { type: 'body', text: `Heap: ${summary.heapLabel || 'n/a'}` },
        { type: 'body', text: `Scene: ${summary.sceneLabel || 'n/a'}` },
        { type: 'body', text: `Scene id: ${sample.scene?.id || 'n/a'}    A before/after pair uses this same id.` },
        { type: 'body', text: `Items in this report: ${(report.groups || []).reduce((n, group) => n + (group.id === 'writes' ? 0 : (group.rows || []).length), 0)}` }
    );
    pushBaseline(blocks, report.baseline, sample);
    const scene = sample.scene;
    if (scene?.loaded) {
        blocks.push(
            { type: 'h2', text: 'This scene' },
            { type: 'body', text: `${scene.width} x ${scene.height} px    padding ${scene.padding}` },
            { type: 'body', text: `Tokens ${scene.tokens}    Walls ${scene.walls}    Lights ${scene.lights}    Tiles ${scene.tiles}` },
            { type: 'body', text: `Sounds ${scene.sounds}    Drawings ${scene.drawings}    Notes ${scene.notes}` },
            { type: 'body', text: `Token vision ${scene.tokenVision ? 'on' : 'off'}    Fog ${scene.fogExploration ? 'on' : 'off'}    Weather ${scene.weather || 'none'}` },
            { type: 'body', text: viewLine('View', scene.view) }
        );
    }
    for (const group of report.groups || []) {
        blocks.push({ type: 'h2', text: group.title });
        if (group.blurb) blocks.push({ type: 'note', text: group.blurb });
        blocks.push({ type: 'note', text: `${(group.rows || []).length} items in this section.` });
        for (const row of group.rows || []) {
            blocks.push({ type: 'blank' });
            const role = row.writable ? 'writes' : 'shows';
            blocks.push({ type: 'body', text: `${row.name}    (${role})` });
            blocks.push({ type: 'body', text: `Now: ${row.current}` });
            blocks.push({
                type: 'body',
                text: profileLine(PROFILE_LABELS.lean, row.lean, row.leanChanges, row.current)
            });
            blocks.push({
                type: 'body',
                text: profileLine(PROFILE_LABELS.balanced, row.balanced, row.balancedChanges, row.current)
            });
            blocks.push({
                type: 'body',
                text: profileLine(PROFILE_LABELS.power, row.power, row.powerChanges, row.current)
            });
            blocks.push({ type: 'note', text: `FPS: ${row.how}` });
            blocks.push({ type: 'note', text: `Heap: ${row.heap}` });
            if (!row.available) blocks.push({ type: 'note', text: 'This key is not on this Foundry version.' });
            if (row.error) blocks.push({ type: 'note', text: `Error: ${row.error}` });
        }
    }
    if (report.applied?.length) {
        blocks.push({ type: 'h2', text: 'Last apply' });
        for (const row of report.applied) {
            if (row.error) blocks.push({ type: 'body', text: `${row.name}: ${row.error}` });
            else blocks.push({ type: 'body', text: `${row.name}: ${row.from} -> ${row.to}` });
            if (row.how) blocks.push({ type: 'note', text: row.how });
        }
    }
    if (report.prune) {
        blocks.push({ type: 'h2', text: 'Chat prune' });
        blocks.push({ type: 'body', text: `Deleted ${report.prune.deleted} messages. Kept ${report.prune.kept}.` });
    }
    if (report.bridge?.seats?.length) {
        blocks.push({ type: 'h2', text: 'Quantum Bridge' });
        for (const seat of report.bridge.seats) {
            blocks.push({
                type: 'body',
                text: seat.ok ? `${seat.id}: online    in-flight ${seat.inFlight}` : `${seat.id}: down    ${seat.error || ''}`
            });
        }
    }
    if (report.clients?.length) {
        blocks.push({ type: 'h2', text: 'Table clients' });
        for (const client of report.clients) {
            blocks.push({
                type: 'body',
                text: `${client.userName || client.userId}: FPS ${client.fps ?? client.fps?.fps ?? 'n/a'}    jitter ${client.jitterMs ?? 'n/a'} ms    ping ${client.ping ?? client.net?.latencyMs ?? 'n/a'}    heap ${client.heap ?? client.heap?.usedMb ?? 'n/a'} MB    ${client.profile || ''}`
            });
        }
    }
    return blocks;
}

export function downloadPdf(filename, bytes) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}
