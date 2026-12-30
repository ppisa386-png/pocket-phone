import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION, normalizeSettings } from '../src/config.js';
import { resolveHostModuleUrls } from '../src/host-state.js';
import { createPressMenu } from '../src/press-menu.js';
import { createAssetPanel } from '../src/assets-view.js';
import { createAssetBridge } from '../src/assets-story.js';
import { createCalendarBridge } from '../src/calendar-story.js';
import { createDailyBridge } from '../src/daily-story.js';
import { createDeliveryBridge } from '../src/delivery.js';
import { createStoryPhoneBridge } from '../src/story-phone.js';
import { createOpinionBridge } from '../src/x-opinion.js';
import { createPresetAssembly } from '../src/preset-assembly.js';
import { createNarrativePrompt } from '../src/narrative-prompt.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

test('manifest.json conforms to SillyTavern extension contract without deprecated Extras fields or query strings', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    assert.equal(typeof manifest.display_name, 'string');
    assert.ok(manifest.display_name.trim().length > 0);
    assert.equal(typeof manifest.author, 'string');
    assert.ok(manifest.author.trim().length > 0);
    assert.equal(manifest.version, VERSION);
    assert.equal(pkg.version, VERSION);
    assert.match(manifest.js, /^[^?#]+\.(?:js|mjs)$/, 'manifest.js must be a clean relative .js/.mjs path without query strings');
    assert.ok(existsSync(join(root, manifest.js)), 'manifest.js must point to an existing file');
    assert.equal('requires' in manifest, false, 'deprecated empty Extras field requires should be omitted');
    assert.equal('optional' in manifest, false, 'deprecated empty Extras field optional should be omitted');
});

test('all internal ES module imports resolve to existing files and never split-brain across conflicting ?v= versions', () => {
    const files = ['index.js', ...readdirSync(join(root, 'src')).filter(n => n.endsWith('.js')).map(n => 'src/' + n)];
    const rx = /(?:from|import)\s*\(?['"](\.[^'"?]+)(\?v=[\d.]+)?['"]/g;
    const versionsByTarget = new Map();
    for (const file of files) {
        const source = readFileSync(join(root, file), 'utf8');
        const base = dirname(file);
        for (const match of source.matchAll(rx)) {
            const relPath = match[1];
            if (!relPath.endsWith('.js')) continue;
            const query = match[2] || '';
            const resolved = normalize(join(base, relPath));
            assert.ok(existsSync(join(root, resolved)), `${file} imports missing module ${relPath}`);
            if (!versionsByTarget.has(resolved)) versionsByTarget.set(resolved, new Set());
            versionsByTarget.get(resolved).add(query);
        }
    }
    const conflicts = [...versionsByTarget.entries()].filter(([, set]) => set.size > 1);
    assert.deepEqual(conflicts, [], 'every internal module must share a single ?v= specifier across all importers');
});

test('resolveHostModuleUrls handles single-user, multi-user nested, subpath reverse-proxy, and fixture roots', () => {
    assert.deepEqual(
        resolveHostModuleUrls('http://127.0.0.1:8000/scripts/extensions/third-party/pocket-phone/index.js', 'script.js'),
        ['http://127.0.0.1:8000/script.js'],
    );
    assert.deepEqual(
        resolveHostModuleUrls('http://127.0.0.1:8000/scripts/extensions/third-party/alice/pocket-phone/index.js', 'scripts/openai.js'),
        ['http://127.0.0.1:8000/scripts/openai.js', 'http://127.0.0.1:8000/scripts/scripts/openai.js'],
    );
    assert.deepEqual(
        resolveHostModuleUrls('https://example.com/tavern/scripts/extensions/third-party/alice/pocket-phone/index.js', 'script.js'),
        ['https://example.com/tavern/script.js', 'https://example.com/tavern/scripts/script.js'],
    );
    assert.deepEqual(
        resolveHostModuleUrls('http://127.0.0.1:51234/index.js', 'script.js'),
        ['http://127.0.0.1:51234/script.js'],
    );
});

test('createPressMenu cleans up shadow listeners via AbortSignal and explicit destroy', () => {
    const added = new Map();
    const removed = [];
    const shadow = {
        activeElement: null,
        addEventListener(type, fn, options) {
            added.set(type, { fn, options });
            const signal = typeof options === 'object' ? options?.signal : null;
            signal?.addEventListener('abort', () => removed.push(type), { once: true });
        },
        removeEventListener(type) { removed.push(type); },
    };
    const ac = new AbortController();
    const menu = createPressMenu({ shadow, root: { append() {} }, phone: { getBoundingClientRect: () => ({ top: 0, left: 0, right: 360, bottom: 700 }) }, getActions: () => [], signal: ac.signal });
    assert.equal(added.size, 8);
    ac.abort();
    assert.equal(removed.length, 8);
    menu.destroy();

    const removedDirect = [];
    const shadow2 = {
        activeElement: null,
        addEventListener() {},
        removeEventListener(type) { removedDirect.push(type); },
    };
    const menu2 = createPressMenu({ shadow: shadow2, root: { append() {} }, phone: { getBoundingClientRect: () => ({ top: 0, left: 0, right: 360, bottom: 700 }) }, getActions: () => [] });
    menu2.destroy();
    assert.equal(removedDirect.length, 8);
});

test('bridges and presetAssembly unsubscribe cleanly on off-only event buses, clear on CHAT_LOADED/GROUP_MEMBER_DRAFTED/MESSAGE_UPDATED, and tolerate null context', async () => {
    const createOffOnlyBus = () => {
        const map = new Map();
        return {
            on(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); },
            off(type, fn) { map.get(type)?.delete(fn); },
            emit(type, ...args) { for (const fn of [...(map.get(type) || [])]) fn(...args); },
            count(type) { return type ? (map.get(type)?.size || 0) : [...map.values()].reduce((s, set) => s + set.size, 0); },
        };
    };
    const types = Object.fromEntries([
        'GENERATION_STARTED', 'GENERATION_AFTER_COMMANDS', 'GENERATION_ENDED', 'GENERATION_STOPPED',
        'CHAT_CHANGED', 'CHAT_LOADED', 'MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED',
        'GROUP_MEMBER_DRAFTED', 'GROUP_WRAPPER_FINISHED', 'CHAT_COMPLETION_PROMPT_READY', 'CHAT_COMPLETION_SETTINGS_READY',
        'OAI_PRESET_CHANGED_BEFORE', 'OAI_PRESET_CHANGED_AFTER',
    ].map(n => [n, n]));
    const settings = normalizeSettings({});
    const bus = createOffOnlyBus();
    const prompts = new Map();
    let currentContext = {
        eventSource: bus,
        event_types: types,
        setExtensionPrompt(key, value) { prompts.set(key, value); },
        chat: [{ is_user: true, mes: 'Hi' }],
        chatMetadata: {},
    };
    const getContext = () => currentContext;
    const getSettings = () => settings;
    const memory = { read: async () => ({ scope: null, state: {} }) };

    const instances = [
        createNarrativePrompt({ getContext, key: 'test_np' }),
        createAssetBridge({ getContext, getSettings }),
        createCalendarBridge({ getContext, getSettings, memory }),
        createDailyBridge({ getContext, getSettings }),
        createDeliveryBridge({ getContext, getSettings }),
        createStoryPhoneBridge({ getContext, getSettings }),
        createOpinionBridge({ getContext, getSettings }),
        createPresetAssembly({ getContext, getSettings }),
    ];

    assert.ok(bus.count('CHAT_LOADED') >= 6, 'all narrative bridges should subscribe to CHAT_LOADED');
    assert.ok(bus.count('GROUP_MEMBER_DRAFTED') >= 6, 'all narrative bridges should subscribe to GROUP_MEMBER_DRAFTED');
    assert.ok(bus.count('MESSAGE_UPDATED') >= 6, 'all narrative bridges should subscribe to MESSAGE_UPDATED');

    // Nullish context during prepare must not throw uncaught TypeError
    currentContext = null;
    for (const inst of instances) {
        if (typeof inst.prepare === 'function') await inst.prepare('normal', {}, false);
    }

    // Double destroy must be idempotent and leave zero listeners on an off-only bus
    for (const inst of instances) { inst.destroy(); inst.destroy(); }
    assert.equal(bus.count(), 0, 'all listeners must be removed even on off-only event buses');
});

test('assets-view and press-menu escape HTML attribute values against XSS injection', async () => {
    const payload = '"><img src=x onerror=alert(1)>';
    const assetState = {
        assets: {
            wallet: { id: 'wallet', type: 'wallet', openingMinor: 10000, currency: 'USD', included: [] },
            'h1': {
                id: 'h1', type: 'holding', category: 'investment', name: 'Test Fund',
                purchaseMinor: 1000, valueMinor: 1200, details: 'ok',
                rights: { sharePercent: payload, expiresOn: payload },
            },
        },
    };
    const assetPanel = createAssetPanel({
        adapter: { assets: { update: async () => ({ ok: true, value: { switchTo: payload, switchFrom: payload } }) } },
        getView: () => assetState,
        redraw() {},
        notice() {},
    });
    await assetPanel.action('update');
    assetPanel.action('tab', 'investment');
    const editAction = assetPanel.press({ dataset: { assetId: 'h1' } }).find(a => a.icon === 'edit');
    assert.ok(editAction, 'investment holding should expose edit action');
    editAction.run();
    const assetHtml = assetPanel.html();
    assert.ok(!assetHtml.includes('<img src=x'), 'assets-view must escape sharePercent, expiresOn, and currency switch banners');
    assert.ok(assetHtml.includes('&quot;&gt;&lt;img'), 'escaped payload should appear safely in rendered markup');

    let capturedHtml = '';
    const prevDoc = globalThis.document;
    globalThis.document = {
        createElement() {
            return {
                className: '',
                style: {},
                classList: { add() {}, remove() {}, toggle() {} },
                setAttribute() {},
                querySelector() { return null; },
                getBoundingClientRect() { return { width: 100, height: 40 }; },
                addEventListener() {},
                remove() {},
                set innerHTML(val) { capturedHtml = val; },
                get innerHTML() { return capturedHtml; },
            };
        },
    };
    try {
        const listeners = new Map();
        const shadow = {
            activeElement: null,
            addEventListener(type, fn) { listeners.set(type, fn); },
            removeEventListener() {},
        };
        const menu = createPressMenu({
            shadow,
            root: { append() {} },
            phone: { getBoundingClientRect: () => ({ top: 0, left: 0, right: 360, bottom: 700 }) },
            getActions: () => [{ icon: payload, label: payload, run() {} }],
        });
        const target = {
            dataset: { press: 'item' },
            classList: { add() {}, remove() {} },
            closest(sel) { return sel === '[data-press]' ? target : null; },
            getBoundingClientRect() { return { top: 200, left: 100, width: 80, height: 30, bottom: 230 }; },
        };
        listeners.get('contextmenu')({ target, preventDefault() {} });
        assert.ok(!capturedHtml.includes('<img src=x'), 'press-menu must escape action.icon and action.label');
        assert.ok(capturedHtml.includes('&quot;&gt;&lt;img'), 'press-menu should render escaped attributes');
        menu.destroy();
    } finally {
        globalThis.document = prevDoc;
    }
});
