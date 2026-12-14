/**
 * Quantum Bridge client for both VQ seats.
 * Same contract as the VQ HTTP/2 bridges: /quantum-bridge/status|components|process.
 */

function trimSlash(url) {
    return String(url || '').trim().replace(/\/+$/, '');
}

function canUseNodeHttp2() {
    if (typeof window !== 'undefined') return false;
    return Boolean(globalThis.process?.versions?.node);
}

async function requestHttp2(baseUrl, path, { method = 'GET', body, secret } = {}) {
    const http2 = await import('http2');
    const target = new URL(baseUrl);
    const connectUrl = `${target.protocol}//${target.host}`;
    const client = http2.connect(connectUrl, {
        rejectUnauthorized: target.hostname !== '127.0.0.1' && target.hostname !== 'localhost'
    });
    return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            client.close();
            reject(new Error(`Quantum Bridge timeout ${connectUrl}${path}`));
        }, 30000);
        client.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        const headers = {
            ':method': method,
            ':path': path,
            ...bridgeHeaders(secret)
        };
        const stream = client.request(headers);
        const chunks = [];
        stream.on('data', (chunk) => chunks.push(chunk));
        stream.on('error', (error) => {
            clearTimeout(timer);
            client.close();
            reject(error);
        });
        stream.on('end', () => {
            clearTimeout(timer);
            client.close();
            const raw = Buffer.concat(chunks.map((chunk) => Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))).toString('utf8');
            try {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.success === false && parsed.error) {
                    reject(new Error(parsed.error));
                    return;
                }
                resolve(parsed);
            } catch {
                reject(new Error(raw || 'empty Quantum Bridge response'));
            }
        });
        if (body == null) stream.end();
        else stream.end(JSON.stringify(body));
    });
}

function bridgeHeaders(secret) {
    const headers = {
        'content-type': 'application/json',
        'x-vq-bridge-internal': '1'
    };
    if (secret) headers['x-vq-bridge-secret'] = secret;
    return headers;
}

async function parseJsonResponse(response) {
    const raw = await response.text();
    let body;
    try {
        body = JSON.parse(raw);
    } catch {
        body = { success: false, error: raw || `HTTP ${response.status}` };
    }
    if (!response.ok) {
        const error = new Error(body.error || `HTTP ${response.status}`);
        error.status = response.status;
        error.body = body;
        throw error;
    }
    return body;
}

export class QuantumBridge {
    constructor(readConfig) {
        this.readConfig = typeof readConfig === 'function' ? readConfig : () => readConfig;
    }

    config() {
        const cfg = this.readConfig() || {};
        return {
            vq1: trimSlash(cfg.vq1),
            vq2: trimSlash(cfg.vq2),
            secret: String(cfg.secret || '').trim()
        };
    }

    seats() {
        const { vq1, vq2 } = this.config();
        const list = [];
        if (vq1) list.push({ id: 'vq1', url: vq1 });
        if (vq2) list.push({ id: 'vq2', url: vq2 });
        return list;
    }

    async request(baseUrl, path, { method = 'GET', body } = {}) {
        const { secret } = this.config();
        if (canUseNodeHttp2()) {
            return requestHttp2(baseUrl, path, { method, body, secret });
        }
        const response = await fetch(`${baseUrl}${path}`, {
            method,
            headers: bridgeHeaders(secret),
            body: body == null ? undefined : JSON.stringify(body)
        });
        return parseJsonResponse(response);
    }

    async statusSeat(seat) {
        try {
            const body = await this.request(seat.url, '/quantum-bridge/status');
            return {
                ok: true,
                id: seat.id,
                url: seat.url,
                seat: body.seat || seat.id,
                inFlight: Number(body.inFlight || 0),
                bridges: body.bridges || null,
                peer: body.peer || null,
                body
            };
        } catch (error) {
            return {
                ok: false,
                id: seat.id,
                url: seat.url,
                inFlight: Number.POSITIVE_INFINITY,
                error: error.message
            };
        }
    }

    async status() {
        const rows = await Promise.all(this.seats().map((seat) => this.statusSeat(seat)));
        return {
            success: rows.some((row) => row.ok),
            seats: rows
        };
    }

    pickSeat(rows) {
        const live = rows.filter((row) => row.ok).sort((a, b) => a.inFlight - b.inFlight);
        return live;
    }

    async process(query, context = {}) {
        const seats = this.seats();
        if (!seats.length) {
            throw new Error('Set VQ seat 1 and seat 2 Quantum Bridge URLs in module settings');
        }
        const ranked = this.pickSeat(await Promise.all(seats.map((seat) => this.statusSeat(seat))));
        if (!ranked.length) {
            throw new Error('No VQ Quantum Bridge seat is reachable');
        }
        const payload = {
            type: 'vq.peer-process',
            query,
            context: { ...context, bridged: true, fromSeat: 'foundry' }
        };
        let lastError;
        for (const seat of ranked) {
            try {
                const body = await this.request(seat.url, '/quantum-bridge/process', {
                    method: 'POST',
                    body: payload
                });
                return { ...body, via: seat.id, viaUrl: seat.url };
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError || new Error('Quantum Bridge process failed');
    }

    async components() {
        const ranked = this.pickSeat(await Promise.all(this.seats().map((seat) => this.statusSeat(seat))));
        if (!ranked.length) {
            throw new Error('No VQ Quantum Bridge seat is reachable');
        }
        const body = await this.request(ranked[0].url, '/quantum-bridge/components');
        return { ...body, via: ranked[0].id, viaUrl: ranked[0].url };
    }
}
