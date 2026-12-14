/**
 * Drop old world chat messages. GM only.
 */

export function chatStats() {
    const list = [...(game.messages?.contents ?? game.messages ?? [])];
    return {
        count: list.length,
        oldest: list[0]?.timestamp ?? null,
        newest: list[list.length - 1]?.timestamp ?? null
    };
}

export async function pruneChat(keep) {
    if (!game.user?.isGM) throw new Error('Only the GM can prune chat');
    const keepCount = Math.max(0, Math.floor(Number(keep) || 0));
    const list = [...(game.messages?.contents ?? [])].sort(
        (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
    );
    const drop = list.slice(0, Math.max(0, list.length - keepCount));
    if (!drop.length) {
        return { deleted: 0, kept: list.length, requestedKeep: keepCount };
    }
    const ids = drop.map((msg) => msg.id).filter(Boolean);
    await ChatMessage.deleteDocuments(ids);
    return {
        deleted: ids.length,
        kept: Math.min(keepCount, list.length - ids.length),
        requestedKeep: keepCount
    };
}
