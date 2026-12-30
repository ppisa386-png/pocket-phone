import { createPresetAssembly } from './src/preset-assembly.js?v=1.2.104';
import { createCalendar } from './src/calendar.js?v=1.2.104';
import { createCalendarBridge } from './src/calendar-story.js?v=1.2.104';
import { createDaily } from './src/daily.js?v=1.2.104';
import { createWeather } from './src/weather.js?v=1.2.104';
import { createDailyBridge } from './src/daily-story.js?v=1.2.104';
import { createAssets } from './src/assets.js?v=1.2.104';
import { createAssetBridge } from './src/assets-story.js?v=1.2.104';
import { createOpinionBridge } from './src/x-opinion.js?v=1.2.104';
import { createAmazon } from './src/amazon.js?v=1.2.103';
import { createFood } from './src/food.js?v=1.2.104';
import { createPaymentRequest } from './src/payment-request.js?v=1.2';
import { createDeliveryBridge } from './src/delivery.js?v=1.2.104';
import { createGenerationReader, resolveHostModuleUrls } from './src/host-state.js?v=1.2.104';
import { createDiagnostics } from './src/diagnostics.js?v=1.2.66';
import { createX } from './src/x.js?v=1.2.103';
import { createChatApp } from './src/chat-apps.js?v=1.2.103';
import { latestMemory } from './src/external-memory.js?v=1.2.53';
import { createApiClient, createKeyStore } from './src/api.js?v=1.2.103';
import { captureHostRequest } from './src/api-context.js?v=1.2.104';
import { MODULE_KEY, VERSION } from './src/config.js?v=1.2.104';
import { mountPhone } from './src/ui.js?v=1.2.104';
import { createPhoneMemory, hostGenerationState } from './src/memory.js?v=1.2.104';
import { createPhoneService } from './src/phone.js?v=1.2.103';
import { createContinuityBridge } from './src/continuity.js?v=1.2.103';
import { normalizeSettings } from './src/config.js?v=1.2.104';

import { createStoryPhoneBridge } from './src/story-phone.js?v=1.2.104';

const keyStore = createKeyStore();
const diagnostics = createDiagnostics({version:VERSION,getSecrets:()=>keyStore.secrets()});
// Capture only errors belonging to this extension, never unrelated host errors.
const extensionUrl = new URL('.',import.meta.url).href;
const lifecycleAbort = new AbortController();
if (typeof globalThis.window?.addEventListener === 'function') {
    window.addEventListener('error', event => { if (event.filename?.startsWith(extensionUrl)) diagnostics.add(event.error || event.message, '脚本'); }, { signal: lifecycleAbort.signal });
    window.addEventListener('unhandledrejection', event => { if (String(event.reason?.stack || '').includes(extensionUrl)) diagnostics.add(event.reason, '异步任务'); }, { signal: lifecycleAbort.signal });
}

let modelClient;
let presetAssembly;
let incomingWatcher;
let controller;
let memory;
let phoneService;
let continuityBridge;
let deliveryBridge;
let opinionBridge;
let assetBridge;
let dailyBridge;
let calendarBridge;
let extensionPanel;
let observer;
let readyUnsubscribe = null;
let starting = false;

async function importHostModule(relativePath) {
    for (const href of resolveHostModuleUrls(import.meta.url, relativePath)) {
        try { return await import(href); }
        catch { /* Try the next candidate path. */ }
    }
    return null;
}

// Keep the settings panel available while the runtime is fully stopped.
// Destroying services also invalidates pending writes and prompt hooks.
function stopRuntime() {
    observer?.disconnect(); observer = null;
    controller?.destroy(); controller = null;
    modelClient?.cancel(); modelClient = null;
    presetAssembly?.destroy(); presetAssembly = null;
    for (const service of [incomingWatcher, continuityBridge, deliveryBridge, opinionBridge, assetBridge, dailyBridge, calendarBridge, phoneService, memory]) service?.destroy();
    incomingWatcher = continuityBridge = deliveryBridge = opinionBridge = assetBridge = dailyBridge = calendarBridge = phoneService = memory = null;
}

export function teardown() {
    readyUnsubscribe?.(); readyUnsubscribe = null;
    stopRuntime();
    extensionPanel?.remove(); extensionPanel = null;
    lifecycleAbort.abort();
}

async function start() {
    if (starting || controller) return;
    starting = true;
    try {
        const context = globalThis.SillyTavern?.getContext?.();
        if (!context?.extensionSettings || typeof context.saveSettingsDebounced !== 'function') {
            throw new Error('当前酒馆未提供扩展设置接口，请更新酒馆后重试。');
        }
        const [response, enamelResponse, foodResponse, wechatResponse, weatherStyleResponse, weatherFontsResponse, dailyStyleResponse, calendarStyleResponse] = await Promise.all([
            fetch(new URL('./style.css?v=1.2.93', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./style-enamel.css?v=1.2.31', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./style-food.css?v=1.2.34', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./style-wechat.css?v=1.2.71', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./style-weather.css?v=1.2.71', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./assets/weather/fonts/weather-fonts.css', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./style-daily.css?v=1.2.45', import.meta.url), { cache: 'no-cache' }),
            fetch(new URL('./style-calendar.css?v=1.2.61', import.meta.url), { cache: 'no-cache' }),
        ]);
        if (!response.ok || !enamelResponse.ok || !foodResponse.ok || !wechatResponse.ok ||
            !weatherStyleResponse.ok || !weatherFontsResponse.ok || !dailyStyleResponse.ok || !calendarStyleResponse.ok)
            throw new Error('无法读取榴莲手机样式或天气字体，请检查安装包是否完整。');
        const weatherFontBase = new URL('./assets/weather/fonts/', import.meta.url).href;
        const weatherFonts = (await weatherFontsResponse.text()).replaceAll('__WEATHER_FONT_BASE__/', weatherFontBase);
        const styles = await response.text() + '\n' + await enamelResponse.text() +
            '\n' + await foodResponse.text() + '\n' + await wechatResponse.text() +
            '\n' + await weatherStyleResponse.text() + '\n' + weatherFonts + '\n' + await dailyStyleResponse.text() + '\n' + (await calendarStyleResponse.text()).replaceAll('__CALENDAR_ASSET_BASE__/',new URL('./assets/calendar/',import.meta.url).href);
        const hostModule = await importHostModule('script.js');
        const generationState = createGenerationReader(hostModule, () => globalThis.SillyTavern.getContext(), hostGenerationState);
        const completionModule = await importHostModule('scripts/openai.js');
        function mountRuntime(showSettings = false) {
            presetAssembly = createPresetAssembly({
                getContext: () => globalThis.SillyTavern.getContext(),
                getSettings: () => normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),
                getHost: () => completionModule || {},
            });
            const enabled = normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]).enabled;
            modelClient = createApiClient({ getContext: () => globalThis.SillyTavern.getContext(), getSettings: () => normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]), getKey: (url, profileId) => keyStore.get(url, profileId === undefined ? normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]).apiProfileId : profileId), prepareRequest: captureHostRequest, presetAssembly });
            if (enabled) {
                memory = createPhoneMemory({
                    assetEnabled: () => normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]).apps.assets,
                    getGenerationState:generationState,
                    getContext: () => globalThis.SillyTavern.getContext(),
                    onError: error => {diagnostics.add(error,'记录保存');globalThis.toastr?.error?.(error.message, '榴莲手机');},
                });
                phoneService = createPhoneService({
                    modelClient, onError:(error,source)=>diagnostics.add(error,source),
                    memory, getContext: () => globalThis.SillyTavern.getContext(),
                    getSettings: () => normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),
                });
                continuityBridge = createContinuityBridge({
                    getContext: () => globalThis.SillyTavern.getContext(),
                    getSettings: () => normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),
                    onError: error => {diagnostics.add(error,'正文同步');globalThis.toastr?.error?.('本次未能同步手机记录，请检查记录格式或酒馆版本。', '榴莲手机');},
                });
                deliveryBridge=createDeliveryBridge({
                    getContext:()=>globalThis.SillyTavern.getContext(),
                    getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),
                    onError:error=>diagnostics.add(error,'订单配送'),
                });
                opinionBridge=createOpinionBridge({getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),onError:e=>diagnostics.add(e,'舆情衔接')});
                assetBridge=createAssetBridge({getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),onError:e=>diagnostics.add(e,'小榴莲正文同步')});
                calendarBridge=createCalendarBridge({memory,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),onError:e=>diagnostics.add(e,'日历正文提醒')});
                dailyBridge=createDailyBridge({getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),onError:e=>diagnostics.add(e,'日报正文衔接')});
                incomingWatcher = createStoryPhoneBridge({getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),onError:e=>diagnostics.add(e,'正文通信')});
            }
            const paymentRequest = enabled ? createPaymentRequest({getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY])}) : null;
            const adapter = {
                presetAssembly,
                weatherAssetBase:new URL('./assets/weather/',import.meta.url).href,
                foodAssetBase:new URL('./assets/food/',import.meta.url).href,
                wechatAssetBase:new URL('./assets/wechat/',import.meta.url).href,
                calendar:enabled ? createCalendar({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext()}) : null,
                daily:enabled ? createDaily({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY])}) : null,
                weather:enabled ? createWeather({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY])}) : null,
                assets:enabled ? createAssets({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY])}) : null,
                storyChat:()=>globalThis.SillyTavern.getContext().chat||[],
                paymentRequest,
                amazon:enabled ? createAmazon({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),paymentRequest}) : null,
                food:enabled ? createFood({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY]),paymentRequest}) : null,
                api: modelClient, keyStore, diagnostics,
                memoryStatus: settings => latestMemory(globalThis.SillyTavern.getContext(), settings),
                continuitySupported: continuityBridge?.supported ?? false,
                phone: phoneService,
                ...Object.fromEntries(['whatsapp','wechat'].map(app=>[app,enabled ? createChatApp({app,memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY])}) : null])),
                x: enabled ? createX({memory,phone:phoneService,getContext:()=>globalThis.SillyTavern.getContext(),getSettings:()=>normalizeSettings(globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY])}) : null,
                userName:()=>globalThis.SillyTavern.getContext().name1,
                memory,
                load: () => globalThis.SillyTavern.getContext().extensionSettings[MODULE_KEY],
                save(settings) {
                    const current = globalThis.SillyTavern.getContext();
                    current.extensionSettings[MODULE_KEY] = settings;
                    current.saveSettingsDebounced();
                },
                connectionName() {
                    const current = globalThis.SillyTavern.getContext();
                    return current.mainApi ? '连接类型：' + current.mainApi : '';
                },
                onChange(settings) {
                    const checkbox = extensionPanel?.querySelector('[data-pp-visibility]');
                    if (checkbox) checkbox.checked = settings.launcherVisible;
                    const master = extensionPanel?.querySelector('[data-pp-enabled]');
                    if (master) master.checked = settings.enabled;
                    if (settings.enabled !== enabled) {
                        const wasOpen = controller?.isOpen();
                        stopRuntime();
                        mountRuntime(wasOpen);
                    }
                },
            };
            controller = mountPhone({ adapter, styles });
            if (showSettings) controller.openSettings();
        }
        mountRuntime();
        // Install only the small entry controls into SillyTavern's extension drawer.
        // Phone UI lives in a Shadow DOM to avoid affecting SillyTavern or other extensions.
        function attachPanel() {
            if (extensionPanel?.isConnected) return true;
            const target = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
            if (!target) return false;
            // Remove any stale drawer left by a prior evaluation so IDs stay unique.
            document.getElementById('personal-pocket-phone-extension-settings')?.remove();
            extensionPanel = document.createElement('div');
            extensionPanel.id = 'personal-pocket-phone-extension-settings';
            extensionPanel.className = 'extension_container';
            extensionPanel.innerHTML = '<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>榴莲手机</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>' +
                '<div class="inline-drawer-content"><p style="font-size:.85em;opacity:.75">v' + VERSION + ' · 开发测试版</p><label class="checkbox_label"><span>启用榴莲手机</span><input type="checkbox" data-pp-enabled></label><label class="checkbox_label"><input type="checkbox" data-pp-visibility><span>显示悬浮入口</span></label>' +
                '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0"><button type="button" class="menu_button" data-pp-open>打开手机设置</button><button type="button" class="menu_button" data-pp-reset>重置悬浮位置</button></div></div></div>';
            // Host themes may give .menu_button an icon-sized/min-content width.
            // Keep these two text controls horizontal without changing host CSS.
            for (const button of extensionPanel.querySelectorAll('button')) {
                for (const [property, value] of Object.entries({
                    width: 'auto', 'min-width': 'max-content', flex: '0 0 auto',
                    'white-space': 'nowrap', 'word-break': 'normal',
                    'writing-mode': 'horizontal-tb', display: 'inline-flex',
                    'align-items': 'center', 'justify-content': 'center', padding: '8px 12px',
                })) button.style.setProperty(property, value, 'important');
            }
            const visibility = extensionPanel.querySelector('[data-pp-visibility]');
            const master = extensionPanel.querySelector('[data-pp-enabled]');
            master.checked = controller?.getSettings().enabled ?? true;
            master.addEventListener('change', () => { if (!controller) return; if (!controller.setEnabled(master.checked)) master.checked = controller.getSettings().enabled; });
            visibility.checked = controller?.getSettings().launcherVisible ?? true;
            visibility.addEventListener('change', () => controller?.setLauncherVisible(visibility.checked));
            extensionPanel.querySelector('[data-pp-open]').addEventListener('click', () => controller?.openSettings());
            extensionPanel.querySelector('[data-pp-reset]').addEventListener('click', () => controller?.resetPosition());
            target.append(extensionPanel);
            return true;
        }
        if (!attachPanel()) {
            observer = new MutationObserver(() => { if (attachPanel()) { observer.disconnect(); observer = null; } });
            observer.observe(document.body, { childList: true, subtree: true });
        }
        // Each App may use a saved API profile and its own model; others follow the shared connection.
        console.info('[榴莲手机] v' + VERSION + ' 已加载');
    } catch (error) {
        diagnostics.add(error,'初始化');
        stopRuntime();
        console.error('[榴莲手机] 初始化失败', error);
        globalThis.toastr?.error?.(error.message, '榴莲手机');
    } finally {
        starting = false;
    }
}

function boot() {
    const context = globalThis.SillyTavern?.getContext?.();
    const bus = context?.eventSource;
    const types = context?.event_types ?? context?.eventTypes ?? {};
    const readyEvent = types.APP_READY;
    if (readyEvent && (typeof bus?.once === 'function' || typeof bus?.on === 'function')) {
        const onReady = () => {
            readyUnsubscribe?.(); readyUnsubscribe = null;
            start();
        };
        if (typeof bus.once === 'function') {
            bus.once(readyEvent, onReady);
            readyUnsubscribe = () => {
                if (typeof bus.removeListener === 'function') bus.removeListener(readyEvent, onReady);
                else bus.off?.(readyEvent, onReady);
            };
        } else {
            bus.on(readyEvent, onReady);
            readyUnsubscribe = () => {
                if (typeof bus.removeListener === 'function') bus.removeListener(readyEvent, onReady);
                else bus.off?.(readyEvent, onReady);
            };
        }
    } else {
        // Compatibility path for versions without APP_READY: the extension entry
        // is loaded after the public SillyTavern context becomes available.
        start();
    }
}

if (typeof globalThis.jQuery === 'function') globalThis.jQuery(() => boot());
else if (typeof globalThis.document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
}

