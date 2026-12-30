// Resolve SillyTavern host modules across single-user, multi-user nested
// extension directories, subpath reverse proxies, and local test fixtures.
export function resolveHostModuleUrls(baseUrl, relativePath) {
    const clean = String(relativePath || '').replace(/^\/+/, '');
    const candidates = [];
    try {
        const base = new URL(baseUrl);
        const marker = '/scripts/extensions/';
        const idx = base.pathname.indexOf(marker);
        if (idx >= 0) {
            const rootPrefix = base.pathname.slice(0, idx + 1);
            candidates.push(new URL(rootPrefix + clean, base.origin).href);
        }
        const fallback = new URL('../../../../' + clean, base).href;
        if (!candidates.includes(fallback)) candidates.push(fallback);
    } catch {
        // Ignore malformed base URLs; callers treat missing host modules as optional.
    }
    return candidates;
}

// Read live exports, not a copied boolean or a theme's button appearance.
export function createGenerationReader(host, getContext, fallback) {
    const read = () => {
        const context = getContext();
        for (const [owner, label] of [[host, 'host'], [context, 'context']]) {
            try {
                if (typeof owner?.isGenerating === 'function') {
                    const value = owner.isGenerating();
                    if (typeof value === 'boolean') { read.source=label+'.isGenerating'; return value; }
                }
            } catch { /* Older hosts may not expose this function. */ }
        }
        if (context?.groupId == null || context.groupId === '') {
            try { if(typeof host?.is_send_press==='boolean'){read.source='host.is_send_press';return host.is_send_press;} } catch {}
        }
        read.source='compatibility';
        return fallback();
    };
    read.source='unread';
    return read;
}
