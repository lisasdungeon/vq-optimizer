/**
 * Pull the Foundry class table off a Quantum Bridge process reply.
 * The write-set lives on the VQ seat (foundry.table-class.v1).
 */

export const ALGORITHM_ID = 'foundry.table-class.v1';

export function sameValue(a, b) {
    if (Object.is(a, b)) return true;
    if (typeof a === 'boolean' || typeof b === 'boolean') return Boolean(a) === Boolean(b);
    if (typeof a === 'number' || typeof b === 'number') {
        const na = Number(a);
        const nb = Number(b);
        return Number.isFinite(na) && Number.isFinite(nb) && na === nb;
    }
    if (a == null || b == null) return a == null && b == null;
    return String(a) === String(b);
}

export function extractClassPlan(body) {
    const organs = body?.data?.organs;
    if (!Array.isArray(organs)) return null;
    for (const entry of organs) {
        const result = entry?.result;
        if (result?.algorithm === ALGORITHM_ID && Array.isArray(result.rows)) return result;
    }
    return null;
}

export function classProcessContext(profile, keys) {
    return {
        organ: 'foundry-table',
        method: 'plan',
        profile,
        now: { keys }
    };
}

export function classWrites(plan) {
    if (Array.isArray(plan?.targets)) return plan.targets;
    return (plan?.rows || [])
        .filter((row) => row.next != null)
        .map((row) => ({ key: row.key, to: row.next, group: row.group, name: row.name }));
}
