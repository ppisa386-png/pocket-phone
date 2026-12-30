import { createPresetAssemblyPanel } from './preset-assembly-view.js?v=1.2.103';
import { createCalendarPanel } from './calendar-view.js?v=1.2.104';
import {paperDraft} from './daily-core.js?v=1.2.103';
import { bindInputViewport } from './input-viewport.js?v=1.2';
import { createDailyPanel } from './daily-view.js?v=1.2.103';
import { createWeatherPanel, nextThemeChange } from './weather-view.js?v=1.2.104';
import { storyTime, displayStoryDate } from './story-clock.js?v=1.2.104';
import { createAssetPanel } from './assets-view.js?v=1.2.104';
import { createAmazonPanel } from './amazon-view.js?v=1.2.103';
import { createFoodPanel } from './food-view.js?v=1.2.103';
import { bindComposerKeys } from './composer.js?v=1.2';
import { createXPanel } from './x-view.js?v=1.2.103';
import { xUnread } from './x.js?v=1.2.103';
import { createChatPanel } from './chat-view.js?v=1.2.103';
import { chatUnread } from './chat-apps.js?v=1.2.103';
import { createSnapPanel } from './snapchat-view.js?v=1.2.104';
import { snapUnread } from './snapchat.js?v=1.2.103';
import { createApiPanel } from './api-view.js?v=1.2.103';
import { isBlocked } from './contact-events.js?v=1.2';
import { createPressMenu } from './press-menu.js?v=1.2.104';
import { APPS, PROMPTS, VERSION, LAUNCHER_SIZE, normalizeSettings, clampPosition, appearanceSettingsPatch } from './config.js?v=1.2.104';
import { icon } from './icons.js?v=1.2.57';
import { enamelIcon, enamelLauncherArt, enamelParticles } from './enamel-icons.js?v=1.2.57';
import { renderMessagesScreen } from './messages-view.js?v=1.2.103';
import { unreadMessages, messageParticipants } from './messages.js?v=1.2';
import { renderPhoneScreen } from './phone-view.js?v=1.2.103';

const SECTIONS = [
    { id: 'appearance', name: '外观', icon: 'display', note: '主题、悬浮球、壁纸、字号与大小' },
    { id: 'api', name: 'API', icon: 'api', note: '模型连接' },
    { id: 'apps', name: 'App 管理', icon: 'apps', note: '选择桌面上显示的应用' },
    { id: 'prompts', name: '提示词', icon: 'prompts', note: '按功能分别编辑' },
    { id: 'contact', name: '主动联系', icon: 'phone', note: '允许角色主动联系' },
    { id: 'errors', name: '报错记录', icon: 'prompts', note: '查看与复制运行报错' },
    { id: 'retry', name: '失败重试', icon: 'retry', note: '设置自动重试次数' },
];

function esc(value) {
    return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function mountPhone({ adapter, styles, container = document.body }) {
    let settings = normalizeSettings(adapter.load());
    const visibleApps = APPS.filter(app => app.id !== 'snapchat');
    let route = 'home';
    let history = [];
    let promptId = 'general';
    let phoneTab = 'history';
    let phoneView = { contacts: {}, calls: {}, busy: false, error: '' };
    function viewFor(app) {
        if (!phoneView.requests) return phoneView;
        const channels = ['phone','messages'].includes(app) ? [app,'contacts','incoming'] : [app];
        const running = channels.find(kind => Object.hasOwn(phoneView.requests, kind));
        const failed = channels.find(kind => phoneView.failures?.[kind]);
        return {...phoneView, busy: !!running, requestKind: running, progress: phoneView.requests[running] || '',
            error: phoneView.failures?.[failed] || '', errorKind: failed};
    }
    let selectedCallId = null;
    let callDraft = '';
    let previousActiveCallId = null;
    let contactSearchOpen=false,contactQuery='',smsEditing=null;
    let selectedSMSContactId = null;
    let pickingSMSContact = false;
    let smsDrafts = Object.create(null);
    let smsRenderKey = '';
    let opened = false;
    let lastFocused = null;
    let dragging = null;
    let suppressClickUntil = 0;
    let pendingLauncherClick = false;
    let destroyed = false;
    let noticeTimeout;
    const lifetime = new AbortController();
    const host = document.createElement('div');
    host.id = 'personal-pocket-phone-root';
    // Keep the widget out of theme stacking/transform contexts when supported.
    // A manual popover is non-modal: the rest of SillyTavern remains usable.
    const topLayerAvailable = typeof host.showPopover === 'function';
    if (topLayerAvailable) host.setAttribute('popover', 'manual');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    shadow.append(style);
    const layer = document.createElement('div');
    layer.className = 'pp-layer';
    layer.style.setProperty('--pp-launcher-size', LAUNCHER_SIZE + 'px');
    layer.innerHTML = '<button type="button" class="pp-launcher" aria-label="打开榴莲手机" title="打开榴莲手机 · 拖动可移动" aria-expanded="false">' + icon('launcher') + enamelLauncherArt() + enamelParticles() + '<span class="pp-launcher-badge" hidden></span></button>' +
        '<section class="pp-phone" role="dialog" aria-label="榴莲手机" hidden>' +
        '<div class="pp-phone-scale">' +
        '<div class="pp-topline"><span class="pp-status-time"></span><span class="pp-island"></span></div>' +
        '<header class="pp-header"><button type="button" data-action="back" class="pp-icon-button" aria-label="返回">' + icon('back') + '</button><span class="pp-title"></span><button type="button" data-action="close" class="pp-icon-button" aria-label="收起手机">' + icon('close') + '</button></header>' +
        '<main class="pp-content"></main><div class="pp-toast" role="status" aria-live="polite" hidden></div>' +
        '<footer class="pp-footer"><button type="button" data-action="home" aria-label="回到桌面"><span></span></button></footer>' +
        '</div>' +
        '<button type="button" class="pp-resize" aria-label="调整窗口大小" title="拖动调整窗口大小"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 14l-6 6M20 8 8 20"/></svg></button></section>';
    shadow.append(layer);
    container.append(host);
    if (topLayerAvailable) {
        try { host.showPopover(); }
        catch { host.removeAttribute('popover'); }
    }
    const launcher = shadow.querySelector('.pp-launcher');
    const phone = shadow.querySelector('.pp-phone');
    const content = shadow.querySelector('.pp-content');
    const inputViewport = bindInputViewport({ shadow, phone, content, signal: lifetime.signal });
    const title = shadow.querySelector('.pp-title');
    const noticeElement = shadow.querySelector('.pp-toast');
    const apiPanel = createApiPanel({ adapter, getSettings: () => settings, persist, redraw: () => { if (!destroyed && route === 'api') renderAPI(); } });

    const chatPanels=Object.fromEntries(['whatsapp','wechat'].map(app=>[app,createChatPanel({app,adapter,assetBase:adapter.wechatAssetBase||'assets/wechat/',getView:()=>viewFor(app),redraw:()=>{if(!destroyed&&opened&&route==='app:'+app)renderChat(app);},notice})]));
    const currentChat=()=>chatPanels[route.slice(4)];
    function renderChat(app) {
        pressMenu.close(true);
        const active=shadow.activeElement,field=active?.dataset.chatField;
        const selection=field&&['TEXTAREA','INPUT'].includes(active.tagName)&&active.type!=='number'?[active.selectionStart,active.selectionEnd]:null;
        const old=content.querySelector('.pp-chat-scroll'),scroll=old?.scrollTop||0,page=old?.dataset.chatPage,count=old?.dataset.chatCount;
        content.innerHTML=chatPanels[app].html();
        const body=content.querySelector('.pp-chat-scroll');
        if(body)body.scrollTop=content.querySelector('.is-thread')&&(page!==body.dataset.chatPage||count!==body.dataset.chatCount)?body.scrollHeight:page===body.dataset.chatPage?scroll:0;
        const next=field?Array.from(content.querySelectorAll('[data-chat-field]')).find(el=>el.dataset.chatField===field):null;
        if(next){next.focus({preventScroll:true});if(selection&&selection[0]!==null)next.setSelectionRange(...selection);}
        queueMicrotask(()=>{if(opened&&route==='app:'+app)void chatPanels[app].readVisible();});
    }

    const snapPanel = createSnapPanel({adapter,getView:()=>viewFor('snapchat'),redraw:()=>{if(!destroyed&&opened&&route==='app:snapchat')renderSnapchat();},notice});

    function renderSnapchat() {
        pressMenu.close(true);
        const active=shadow.activeElement;const field=active?.dataset.snapField;
        const selection=field&&active.tagName==='TEXTAREA'?[active.selectionStart,active.selectionEnd]:null;
        const old=content.querySelector('.pp-snap-body');
        const scroll=old?.scrollTop||0,page=old?.dataset.snapPage,count=old?.dataset.snapCount;
        const clipsScroll=content.querySelector('.pp-snap-clips')?.scrollTop;
        content.innerHTML=snapPanel.html();
        const body=content.querySelector('.pp-snap-body');
        if(body)body.scrollTop=body.querySelector('.pp-snap-thread')&&(page!==body.dataset.snapPage||count!==body.dataset.snapCount)?body.scrollHeight:page===body.dataset.snapPage?scroll:0;
        const clips=content.querySelector('.pp-snap-clips');if(clips&&clipsScroll!=null)clips.scrollTop=clipsScroll;
        const next=field?Array.from(content.querySelectorAll('[data-snap-field]')).find(el=>el.dataset.snapField===field):null;
        if(next){next.focus({preventScroll:true});if(selection)next.setSelectionRange(...selection);}
        queueMicrotask(()=>{if(opened&&route==='app:snapchat')void snapPanel.readVisible();});
    }

    const xPanel = createXPanel({adapter,getView:()=>viewFor('x'),redraw:()=>{if(!destroyed&&opened&&route==='app:x')renderX();},notice});
    function renderX() {
        pressMenu.close(true);
        const active=shadow.activeElement,field=active?.dataset.xField;
        const selection=field&&active.tagName==='TEXTAREA'?[active.selectionStart,active.selectionEnd]:null;
        const old=content.querySelector('.pp-x-body'),scroll=old?.scrollTop||0,page=old?.dataset.xPage,count=old?.dataset.xCount;
        content.innerHTML=xPanel.html();
        const mediaDraft=content.querySelector('.pp-x-compose [data-x-field="imageDescription"]');
        if(mediaDraft?.value){
            mediaDraft.style.height='30px';
            mediaDraft.style.height=Math.min(110,Math.max(30,mediaDraft.scrollHeight))+'px';
        }
        const body=content.querySelector('.pp-x-body');
        if(body)body.scrollTop=body.dataset.xThread==='true'&&(page!==body.dataset.xPage||count!==body.dataset.xCount)?body.scrollHeight:page===body.dataset.xPage?scroll:0;
        const next=field?Array.from(content.querySelectorAll('[data-x-field]')).find(el=>el.dataset.xField===field):null;
        if(next){next.focus({preventScroll:true});if(selection)next.setSelectionRange(...selection);}
        queueMicrotask(()=>{if(opened&&route==='app:x')void xPanel.readVisible();});
    }

    const calendarPanel=createCalendarPanel({adapter,getView:()=>viewFor('calendar'),redraw:()=>{if(!destroyed&&opened&&route==='app:calendar')renderCalendar();},notice});
    function renderCalendar(){const scroll=content.scrollTop;const active=shadow.activeElement;const action=active?.dataset?.calendarAction;const id=active?.dataset?.calendarId;const field=active?.name;const selection=typeof active?.selectionStart==='number'?[active.selectionStart,active.selectionEnd]:null;content.innerHTML=calendarPanel.html();content.scrollTop=scroll;if(action){const next=[...content.querySelectorAll('[data-calendar-action]')].find(el=>el.dataset.calendarAction===action&&el.dataset.calendarId===id);next?.focus({preventScroll:true});}else if(field){const next=[...content.querySelectorAll('[data-calendar-form] [name]')].find(el=>el.name===field);next?.focus({preventScroll:true});if(selection&&next?.setSelectionRange)try{next.setSelectionRange(...selection);}catch{}}}
    shadow.addEventListener('input',event=>{if(event.target.closest('[data-calendar-form]'))calendarPanel.change(event.target.name,event.target.value);},{signal:lifetime.signal});
    shadow.addEventListener('submit',event=>{if(event.target.matches('[data-calendar-form]')){event.preventDefault();void calendarPanel.submit();}},{signal:lifetime.signal});
    const dailyPanel=createDailyPanel({adapter,getView:()=>viewFor('daily'),redraw:()=>{if(!destroyed&&opened&&route==='app:daily')renderDaily();},notice,editPart:editDailyPart});
    const weatherPanel=createWeatherPanel({adapter,getView:()=>viewFor('weather'),redraw:()=>{if(!destroyed&&opened&&route==='app:weather')renderWeather();},editLocation:editWeatherLocation,assetBase:adapter.weatherAssetBase||'assets/weather/'});
    function editWeatherLocation(previousCity) {
        if(!adapter.weather?.editLocation||shadow.querySelector('.pp-weather-location-editor'))return;
        const dialog=document.createElement('dialog');
        dialog.className='pp-daily-editor pp-weather-location-editor';
        dialog.setAttribute('aria-label','修改天气地点');
        dialog.innerHTML='<form><h3>修改地点</h3><div><label>当前位置<input type="text" maxlength="60" required autocomplete="off"></label></div><p role="status"></p><footer><button type="button">取消</button><button type="submit">保存</button></footer></form>';
        const form=dialog.querySelector('form'),field=form.querySelector('input'),save=form.querySelector('[type="submit"]');
        field.value=previousCity;
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
        form.querySelector('[type="button"]').onclick=()=>dialog.close();
        form.onsubmit=async event=>{
            event.preventDefault();event.stopPropagation();
            if(save.disabled)return;
            save.disabled=true;
            try{
                const result=await adapter.weather.editLocation(field.value,previousCity);
                if(!result?.ok)throw Error(result?.error||'地点修改失败，请重试。');
                if(dialog.open)dialog.close();
            }catch(error){form.querySelector('[role="status"]').textContent=error.message;}
            finally{save.disabled=false;}
        };
        shadow.append(dialog);
        dialog.showModal();
        field.focus();
    }
    function editDailyPart(id,scope) {
        const before=paperDraft(phoneView,id);
        if(!before||!adapter.daily?.editEdition||shadow.querySelector('.pp-daily-editor'))return;
        const draft=structuredClone(before),isArticle=scope?.kind==='article';
        const article=isArticle?draft.articles.find(row=>row.id===scope.id):null;
        if(isArticle&&!article)return;
        const meta={publication:['报头',100],date:['刊登日期',10,'date'],location:['地区',80]};
        const rows=isArticle
            ?[['section','栏目',80],['headline','标题',500],['summary','导语',2000,'textarea'],['body','正文',20000,'textarea']]
            :[[scope.field,meta[scope.field]?.[0]||'内容',meta[scope.field]?.[1]||100,meta[scope.field]?.[2]]];
        const dialog=document.createElement('dialog');
        dialog.className='pp-daily-editor';dialog.setAttribute('aria-label',isArticle?'编辑这篇报道':'编辑报纸信息');
        dialog.innerHTML='<form><h3>'+(isArticle?'编辑这篇报道':'编辑'+rows[0][1])+'</h3><div></div><p role="status"></p><footer><button type="button">取消</button><button type="submit">保存</button></footer></form>';
        const form=dialog.querySelector('form'),fields=form.querySelector('div');
        const field=(parent,row,key,title,max,type='text')=>{
            const label=document.createElement('label'),input=document.createElement(type==='textarea'?'textarea':'input');
            label.textContent=title;if(type!=='textarea')input.type=type;else input.rows=key==='body'?6:3;
            input.maxLength=max;input.value=row[key]??'';input.required=!['section','location','date'].includes(key);
            input.oninput=()=>{row[key]=input.value;};label.append(input);parent.append(label);
        };
        for(const [key,label,max,type] of rows)field(fields,isArticle?article:draft,key,label,max,type);
        dialog.addEventListener('close', () => dialog.remove(), {once:true});
        dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
        form.querySelector('[type="button"]').onclick = () => dialog.close();
        form.onsubmit = async event => {
            event.preventDefault();
            event.stopPropagation();
            const save = form.querySelector('[type="submit"]');
            if (save.disabled) return;
            save.disabled = true;
            try {
                const result = await adapter.daily.editEdition(id,before,draft);
                if (!result?.ok) throw Error(result?.error || '请稍后再保存。');
                if (dialog.open) dialog.close();
            } catch (error) {
                form.querySelector('[role="status"]').textContent = error.message;
            } finally { save.disabled = false; }
        };
        shadow.append(dialog);
        dialog.showModal();
    }
    function renderDaily(){pressMenu.close(true);const scroll=content.scrollTop;content.innerHTML=dailyPanel.html();content.scrollTop=scroll;}
    // 昼夜主题定时切换：只在天气页打开时挂载，对齐下一个 06:00/16:00/20:00
    // 边界精确触发；只重绘界面，不触碰天气数据、请求或存档。
    let weatherThemeTimer = null;
    function clearWeatherThemeTimer() { if (weatherThemeTimer) { clearTimeout(weatherThemeTimer); weatherThemeTimer = null; } }
    function scheduleWeatherTheme() {
        clearWeatherThemeTimer();
        const delay = Math.max(1000, Math.min(nextThemeChange(new Date()) - Date.now(), 2147483647));
        weatherThemeTimer = setTimeout(() => {
            weatherThemeTimer = null;
            if (destroyed) return;
            if (opened && route === 'app:weather') renderWeather();
            scheduleWeatherTheme();
        }, delay);
    }
    function renderWeather(){
        pressMenu.close(true);
        const previous=content.querySelector('.pp-weather-scroll'),scroll=previous?.scrollTop||0;
        content.innerHTML=weatherPanel.html();
        const next=content.querySelector('.pp-weather-scroll');
        if(next)next.scrollTop=scroll;
        const backdrop=content.querySelector('.pp-weather-background img');
        const photo=content.querySelector('.pp-weather')?.dataset.photo||'day';
        phone.dataset.weatherPhoto=photo;
        // Inline shadow styles resolve CSS url() against SillyTavern, not the
        // extension folder. Use the fully qualified asset URL from index.js.
        if(backdrop)phone.style.setProperty('--weather-photo','url("'+backdrop.src.replace(/"/g,'%22')+'")');
        scheduleWeatherTheme();
    }
    function pressActions(target){
        const kind=target.dataset.press;
        if(kind==='chat-message')return currentChat()?.press(target)||[];
        if(kind==='snap-message')return snapPanel.press(target);
        if(kind==='sms-message'){
            const id=target.dataset.smsMessage,message=phoneView.messages?.[id];
            if(!message)return [];
            const view=viewFor('messages'),busy=!!(phoneView.busy||view.busy),blocked=isBlocked(view,message.contactId,'messages'),actions=[];
            if(message.role==='assistant'){
                actions.push({icon:'edit',label:'修改短信',disabled:busy,run:()=>{smsEditing={id,text:message.text};renderMessages();}});
                actions.push({icon:'refresh',label:'重新生成短信',disabled:busy||blocked,run:()=>phoneAction(()=>adapter.phone.rerollMessage(id))});
            }
            actions.push({icon:'delete',label:'删除短信',danger:true,disabled:busy,run:()=>{
                if(!window.confirm('确认删除这条短信？删除后将从手机记录和手机记忆中移除，无法恢复。'))return;
                if(smsEditing?.id===id)smsEditing=null;
                phoneAction(()=>adapter.phone.deleteMessage(id));
            }});
            return actions;
        }
        if(kind==='asset-row')return assetPanel.press(target);
        if(kind==='daily-article'||kind==='daily-meta'||kind==='daily-archive')return dailyPanel.press(target);
        if(kind==='weather-location')return weatherPanel.press(target);
        if(String(kind).startsWith('x-'))return xPanel.press(target);
        return [];
    }
    const pressMenu=createPressMenu({shadow,root:layer,phone,getActions:pressActions,signal:lifetime.signal});
    const assetPanel=createAssetPanel({adapter,getView:()=>viewFor('assets'),redraw:()=>{if(!destroyed&&opened&&route==='app:assets')renderAssets();},notice});
    function renderAssets(){pressMenu.close(true);
        const old=content.querySelector('.pp-asset-body'), scroll=old?.scrollTop||0, page=old?.dataset.assetPage;
        content.innerHTML=assetPanel.html();
        const body=content.querySelector('.pp-asset-body');
        if(body?.dataset.assetPage===page)body.scrollTop=scroll;
    }
    const shopScroll=new Map();
    const shopPanel=createAmazonPanel({adapter,getView:()=>viewFor('amazon'),redraw:()=>{if(!destroyed&&opened&&route==='app:amazon')renderAmazon();},notice});
    function renderAmazon(){
        const active=shadow.activeElement,field=active?.dataset.shopField;
        const selection=field&&active.type==='text'?[active.selectionStart,active.selectionEnd]:null;
        const old=content.querySelector('.pp-shop-body');
        if(old)shopScroll.set(old.dataset.shopPage,old.scrollTop);
        content.innerHTML=shopPanel.html();
        const body=content.querySelector('.pp-shop-body');if(body)body.scrollTop=shopScroll.get(body.dataset.shopPage)||0;
        const next=field?Array.from(content.querySelectorAll('[data-shop-field]')).find(el=>el.dataset.shopField===field):null;
        if(next){next.focus({preventScroll:true});if(selection)next.setSelectionRange(...selection);}
    }
    const foodScroll=new Map();
    const foodPanel=createFoodPanel({adapter,getView:()=>viewFor('food'),redraw:()=>{if(!destroyed&&opened&&route==='app:food')renderFood();},notice,assetBase:adapter.foodAssetBase||'assets/food/'});
    function renderFood(){
        const active=shadow.activeElement,field=active?.dataset.foodField;
        const selection=field&&active.type==='text'?[active.selectionStart,active.selectionEnd]:null;
        const old=content.querySelector('.pp-food-body');
        if(old)foodScroll.set(old.dataset.foodPage,old.scrollTop);
        const oldMenu=content.querySelector('.pp-food-menu');
        if(oldMenu)foodScroll.set(oldMenu.dataset.foodMenu,oldMenu.scrollTop);
        content.innerHTML=foodPanel.html();
        const body=content.querySelector('.pp-food-body');if(body)body.scrollTop=foodScroll.get(body.dataset.foodPage)||0;
        const menu=content.querySelector('.pp-food-menu');if(menu)menu.scrollTop=foodScroll.get(menu.dataset.foodMenu)||0;
        const next=field?Array.from(content.querySelectorAll('[data-food-field]')).find(el=>el.dataset.foodField===field):null;
        if(next){next.focus({preventScroll:true});if(selection)next.setSelectionRange(...selection);}
    }

    function notice(message) {
        noticeElement.textContent = message;
        noticeElement.hidden = false;
        clearTimeout(noticeTimeout);
        noticeTimeout = setTimeout(() => { noticeElement.hidden = true; }, 2600);
    }

    function persist(patch) {
        const previous = settings;
        settings = normalizeSettings({ ...settings, ...patch });
        try {
            adapter.save(settings);
        } catch (error) {
            adapter.diagnostics?.add(error,'设置保存');
            settings = previous;
            applyAppearance();
            notice('设置保存失败，请检查储存空间后重试。');
            console.error('[榴莲手机] 无法保存设置', error);
            return false;
        }
        applyAppearance();
        adapter.onChange?.(settings);
        return true;
    }

    // 窗口宽高直接驱动 CSS 容器查询，所有 App 原生自适应排版。
    function applyAppearance() {
        // Opt-in enamel mode inherits classic LIGHT App colors while only its
        // home/system chrome uses the new skin. Branded interiors are untouched.
        layer.dataset.theme = settings.theme === 'enamel' ? 'light' : settings.theme;
        layer.dataset.skin = settings.theme === 'enamel' ? 'enamel' : 'classic';
        layer.dataset.launcher = settings.launcherStyle;
        if (settings.launcherStyle !== 'enamel') launcher.classList.remove('pp-haze-burst');
        layer.dataset.wallpaper = settings.theme === 'enamel' ? settings.enamelWallpaper : settings.wallpaper;
        layer.style.setProperty('--pp-font-size', settings.fontSize + 'px');
        layer.style.setProperty('--pp-phone-width', settings.phoneWidth + 'px');
        layer.style.setProperty('--pp-phone-height', settings.phoneHeight + 'px');
        launcher.hidden = !settings.enabled || !settings.launcherVisible;
        const badge = launcher.querySelector('.pp-launcher-badge');
        badge.hidden = !settings.apps.phone || !unreadCalls();
    }

    function viewport() { return { width: window.innerWidth, height: window.innerHeight }; }

    function placeLauncher() {
        const view = viewport();
        const saved = settings.position;
        const point = clampPosition(saved ? { x: saved.x * (view.width - LAUNCHER_SIZE), y: saved.y * (view.height - LAUNCHER_SIZE) } : null, view);
        launcher.style.left = point.x + 'px';
        launcher.style.top = point.y + 'px';
    }

    function unreadCalls() { return Object.values(phoneView.calls || {}).filter(call => call.direction === 'incoming' && !call.read).length; }
    function appButton(app) {
        const unread = app.id === 'messages' ? unreadMessages(phoneView.messages) : app.id === 'phone' ? unreadCalls() : chatPanels[app.id] ? chatUnread(phoneView,app.id) : app.id === 'snapchat' ? snapUnread(phoneView) : app.id === 'x' ? xUnread(phoneView) : 0;
        const badge = unread ? '<span class="pp-app-badge" aria-label="' + unread + (app.id === 'phone' ? ' 条待处理来电' : ' 条未读消息') + '">' + (unread > 99 ? '99+' : unread) + '</span>' : '';
        return '<button type="button" class="pp-app" data-app="' + app.id + '" aria-label="打开' + app.name + '"><span class="pp-app-icon pp-app-' + app.id + '" style="--app-color:' + app.color + '">' + (settings.theme === 'enamel' ? enamelIcon(app.id) || icon(app.id) : icon(app.id)) + badge + '</span><span class="pp-app-name">' + app.name + '</span></button>';
    }

    function renderHome() {
        const enabled = visibleApps.filter(app => settings.apps[app.id]);
        content.innerHTML = '<div class="pp-home"><div class="pp-home-clock"><div class="pp-date"></div><div class="pp-big-time"></div></div>' +
            '<div class="pp-app-grid">' + enabled.filter(app => !app.dock).map(appButton).join('') + '</div>' +
            '<div class="pp-dock">' + enabled.filter(app => app.dock).map(appButton).join('') + appButton({ id: 'settings', name: '设置', color: '#778298' }) + '</div></div>';
        updateClock();
    }

    function renderSettings() {
        content.innerHTML = '<div class="pp-page"><div class="pp-card">' +
            SECTIONS.map(section => '<button type="button" class="pp-setting-row" data-section="' + section.id + '"><span class="pp-section-icon">' + icon(section.icon) + '</span><span><strong>' + section.name + '</strong><small>' + section.note + '</small></span><span class="pp-row-chevron">' + icon('chevron') + '</span></button>').join('') +
            '</div><p class="pp-footnote">榴莲手机 ' + VERSION + ' · 开发测试版</p></div>';
    }

    function selectField(id, label, entries, selected) {
        return '<label class="pp-field"><span>' + label + '</span><select data-setting="' + id + '">' + entries.map(([value, text]) => '<option value="' + value + '"' + (selected === value ? ' selected' : '') + '>' + text + '</option>').join('') + '</select></label>';
    }

    function renderAppearance() {
        const isEnamel = settings.theme === 'enamel';
        const appearanceWallpapers = isEnamel ? [['haze','柔雾纸'],['violet','暮紫'],['ocean','海蓝'],['sand','暖砂'],['graphite','石墨']] : [['violet','暮紫'],['ocean','海蓝'],['sand','暖砂'],['graphite','石墨']];
        const selectedWallpaper = isEnamel ? settings.enamelWallpaper : settings.wallpaper;
        content.innerHTML = '<div class="pp-page"><div class="pp-card pp-form">' +
            selectField('theme', '主题', [['dark', '深色'], ['light', '浅色'], ['enamel', '柔雾珐琅']], settings.theme) +
            selectField('launcherStyle', '悬浮球样式', [['classic', '经典悬浮球'], ['enamel', '霜华晶球']], settings.launcherStyle) +
            '<div class="pp-field pp-wallpaper-field"><span>壁纸</span><div class="pp-swatches">' + appearanceWallpapers.map(([value, name]) => '<button type="button" class="pp-swatch" data-wallpaper="' + value + '" aria-label="' + name + '壁纸" aria-pressed="' + (selectedWallpaper === value) + '"><span></span><small>' + name + '</small></button>').join('') + '</div></div>' +
            '<label class="pp-field"><span>字号 <output data-output="fontSize">' + settings.fontSize + '</output></span><input type="range" min="14" max="20" step="1" data-setting="fontSize" value="' + settings.fontSize + '"></label>' +
            '<label class="pp-field"><span>窗口宽度 <output data-output="phoneWidth">' + settings.phoneWidth + '</output></span><input type="range" min="300" max="640" step="10" data-setting="phoneWidth" value="' + settings.phoneWidth + '"></label></div><p class="pp-footnote">小屏幕会自动适配可用宽度；拖动手机右下角手柄可像小窗一样调整大小。</p></div>';
    }

    function renderErrors() {
        const log=adapter.diagnostics?.text()||'';
        content.innerHTML='<div class="pp-page"><p class="pp-footnote" data-running-version>当前运行：榴莲手机 '+VERSION+'。历史报错可能来自旧版本；更新插件后请刷新酒馆页面。</p><div class="pp-api-actions"><button type="button" class="pp-text-button" data-action="copy-errors">复制报错</button><button type="button" class="pp-text-button" data-action="refresh-errors">刷新</button><button type="button" class="pp-text-button" data-action="clear-errors">清空记录</button></div><textarea class="pp-log-output" data-error-log readonly aria-label="报错记录">'+esc(log)+'</textarea><p class="pp-footnote">'+(log?'保留最近最多 100 条报错；JSON 解析失败附脱敏后的模型返回文本，仅在当前浏览器保存。':'暂无报错。')+(adapter.diagnostics?.persistent()===false?' 当前浏览器无法保存记录，刷新后可能丢失。':'')+'</p></div>';
    }
    async function copyErrors() {
        const text=adapter.diagnostics?.text()||'';
        if(!text){notice('暂无报错可复制。');return;}
        try { await navigator.clipboard.writeText(text);notice('报错已复制。'); }
        catch {
            const field=content.querySelector('[data-error-log]');field?.focus();field?.select();
            try { if(document.execCommand('copy')){notice('报错已复制。');return;} } catch {}
            notice('请长按报错内容，选择复制。');
        }
    }

    function renderAPI() {
        const active = shadow.activeElement, field = active?.dataset.apiField, scroll = content.scrollTop;
        const selection = field && ['text','password','url','search','tel'].includes(active.type) ? [active.selectionStart, active.selectionEnd] : null;
        content.innerHTML = apiPanel.html();
        const next = field ? Array.from(content.querySelectorAll('[data-api-field]')).find(el => el.dataset.apiField === field) : null;
        if (next) { content.scrollTop = scroll; next.focus({preventScroll:true}); if (selection) next.setSelectionRange(...selection); }
        inputViewport.update();
    }

    let appSettingsTab = 'switches';
    const assemblyPanel = createPresetAssemblyPanel({ adapter, getSettings: () => settings, persist,
        redraw: () => { if (!destroyed && route === 'apps' && appSettingsTab === 'assembly') renderApps(); },
        active: () => !destroyed && opened && route === 'apps' && appSettingsTab === 'assembly' });
    const appModelState = new Map();
    let appModelSerial = 0;
    async function fetchAppModels(app) {
        const choice = settings.appConnections?.[app];
        const profile = settings.apiProfiles.find(p => p.id === choice?.profileId);
        if (!profile || profile.api.mode !== 'independent') return;
        const serial = ++appModelSerial;
        const current = () => !destroyed && appModelState.get(app)?.serial === serial &&
            settings.appConnections?.[app]?.profileId === profile.id &&
            settings.apiProfiles.some(p => p.id === profile.id && p.api.baseUrl === profile.api.baseUrl);
        appModelState.set(app,{serial,profileId:profile.id,models:[],busy:true,status:'正在获取模型…'});
        renderApps();
        try {
            if (!adapter.api) throw new Error('仅在酒馆内连接 API 后可以获取模型。');
            const key = adapter.keyStore?.get(profile.api.baseUrl,profile.id) || '';
            const models = await adapter.api.models(profile.api,key,current);
            if (!current()) return;
            appModelState.set(app,{serial,profileId:profile.id,models,busy:false,status:models.length?'请选择模型，或手动填写模型 ID。':'服务未返回模型列表，可手动填写模型 ID。'});
        } catch (error) {
            if (!current()) return;
            adapter.diagnostics?.add(error,'App 模型列表');
            appModelState.set(app,{serial,profileId:profile.id,models:[],busy:false,status:error.message});
        }
        if (!destroyed && route === 'apps' && appSettingsTab === 'connections') renderApps();
    }
    function renderApps() {
        const scroll = content.scrollTop;
        const switches = '<div class="pp-card">' + visibleApps.map(app => '<label class="pp-toggle-row"><span class="pp-small-app pp-app-' + app.id + '" style="--app-color:' + app.color + '">' + icon(app.id) + '</span><span>' + app.name + '</span><input type="checkbox" role="switch" data-enabled="' + app.id + '"' + (settings.apps[app.id] ? ' checked' : '') + ' aria-label="启用' + app.name + '"><span class="pp-switch" aria-hidden="true"></span></label>').join('') + '</div><p class="pp-footnote">关闭后从桌面隐藏，已有内容保留。设置始终可用。</p>';
        const connections = '<p class="pp-footnote">每个 App 可独立选择已保存方案及模型；未单独设置的 App 使用「API 设置」中的全局连接。切换不修改酒馆正文模型。</p>' +
            (!settings.apiProfiles.length ? '<div class="pp-card pp-info">暂无已保存的 API 方案。请先前往「API 设置」点击「新增方案」。</div>' : '') +
            visibleApps.map(app => {
                const choice = settings.appConnections?.[app.id];
                const profile = settings.apiProfiles.find(p => p.id === choice?.profileId);
                const model = choice?.model || '';
                const data = appModelState.get(app.id);
                const state = data?.profileId === profile?.id ? data : null;
                return '<section class="pp-card pp-app-connection-row"><div class="pp-app-connection-heading"><span class="pp-small-app pp-app-' + app.id + '" style="--app-color:' + app.color + '">' + icon(app.id) + '</span><strong>' + esc(app.name) + '</strong></div>' +
                    '<label class="pp-field"><span>连接方案</span><select data-app-connection-profile="' + app.id + '"><option value="">跟随全局设置</option>' +
                    settings.apiProfiles.map(p => '<option value="' + esc(p.id) + '"' + (choice?.profileId === p.id ? ' selected' : '') + '>' + esc(p.name) + (p.api.mode === 'host' ? ' · 跟随酒馆' : '') + '</option>').join('') + '</select></label>' +
                    (profile?.api.mode === 'independent' ?
                        '<label class="pp-field"><span>此 App 使用的模型 ID</span><input type="text" data-app-model-id="' + app.id + '" value="' + esc(model) + '" maxlength="300" autocomplete="off" spellcheck="false" placeholder="' + esc(profile.api.model || '输入模型 ID') + '"></label>' +
                        '<div class="pp-api-actions"><button type="button" class="pp-text-button" data-app-get-models="' + app.id + '"' + (state?.busy ? ' disabled' : '') + '>获取模型</button></div>' +
                        (state?.models?.length ? '<label class="pp-field"><span>已获取的模型</span><select data-app-model-choice="' + app.id + '"><option value="">选择模型</option>' +
                            state.models.map(id => '<option value="' + esc(id) + '"' + ((model || profile.api.model) === id ? ' selected' : '') + '>' + esc(id) + '</option>').join('') + '</select></label>' : '') +
                        (state?.status ? '<p class="pp-footnote" role="status">' + esc(state.status) + '</p>' : '') +
                        '<p class="pp-footnote">留空时使用此方案的默认模型' + (profile.api.model ? '：' + esc(profile.api.model) : '（尚未设置）') + '。</p>'
                        : profile ? '<p class="pp-footnote">此方案跟随酒馆模型，无法单独指定模型 ID。</p>' : '') +
                    '</section>';
            }).join('');
        content.innerHTML = '<div class="pp-page pp-app-settings-page"><div class="pp-app-settings-body">' +
            (appSettingsTab === 'switches' ? switches : appSettingsTab === 'assembly' ? assemblyPanel.html() : connections) +
            '</div><nav class="pp-app-settings-tabs" aria-label="App 管理分页">' +
            '<button type="button" data-app-settings-tab="switches" aria-pressed="' + (appSettingsTab === 'switches') + '">开关</button>' +
            '<button type="button" data-app-settings-tab="connections" aria-pressed="' + (appSettingsTab === 'connections') + '">连接方式</button>' +
            '<button type="button" data-app-settings-tab="assembly" aria-pressed="' + (appSettingsTab === 'assembly') + '">自定义组装</button>' +
            '</nav></div>';
        content.scrollTop = scroll;
    }
    function renderPrompts() {
        content.innerHTML = '<div class="pp-page"><label class="pp-field pp-prompt-select"><span>功能</span><select data-prompt-selector>' + Object.entries(PROMPTS).filter(([id]) => !['snapchat','incoming','incomingMessages','storyContact'].includes(id)).map(([id, prompt]) => '<option value="' + id + '"' + (id === promptId ? ' selected' : '') + '>' + prompt.name + '</option>').join('') + '</select></label>' +
            '<label class="pp-editor-label" for="pp-prompt-editor">提示词内容</label><textarea id="pp-prompt-editor" class="pp-editor" data-prompt-editor spellcheck="false" maxlength="30000"></textarea><div class="pp-editor-footer"><span class="pp-save-status" aria-live="polite">修改后自动保存</span><button type="button" class="pp-text-button" data-action="reset-prompt">恢复此项默认</button></div><p class="pp-footnote">内容语言以酒馆预设为准。联系方式识别、电话、主动来电、主动短信、短信、WhatsApp、微信、X 和正文衔接提示词现已生效；其余用于后续功能。</p></div>';
        content.querySelector('[data-prompt-editor]').value = settings.prompts[promptId];
    }

    function renderContactSettings() {
        content.innerHTML = '<div class="pp-page"><div class="pp-card pp-form">' +
            selectField('proactiveEnabled', '允许主动联系', [['true', '开启'], ['false', '关闭']], String(settings.proactiveEnabled)) + (settings.proactiveEnabled?selectField('proactiveFrequency','主动联系频率',[['low','低'],['medium','中'],['high','高']],settings.proactiveFrequency):'') + '</div></div>';
    }

    function renderRetry() {
        content.innerHTML = '<div class="pp-page"><div class="pp-card pp-form"><label class="pp-field"><span>失败后自动重试次数</span><input class="pp-number" type="number" inputmode="numeric" min="0" max="15" step="1" data-setting="retries" value="' + settings.retries + '" aria-describedby="pp-retry-help"></label></div><p id="pp-retry-help" class="pp-footnote">填写 0—15 的整数。0 表示不自动重试；次数不包含首次请求，成功后立即停止。</p><p class="pp-footnote">此设置用于联系人识别、来电判断、电话和短信回应的请求失败重试。</p></div>';
    }

    function contactSearchHTML() {
        return contactSearchOpen?'<form data-contact-search class="pp-card pp-form"><label class="pp-field"><span>联系人姓名</span><input data-contact-query value="'+esc(contactQuery)+'" maxlength="100" placeholder="姓名或部分名字" required></label><div class="pp-api-actions"><button type="submit" class="pp-text-button"'+(viewFor('contacts').busy?' disabled':'')+'>确认添加</button><button type="button" class="pp-text-button" data-contact-cancel>取消</button></div></form>':'';
    }
    function openContactSearch(){contactSearchOpen=true;route==='app:phone'?renderPhone():renderMessages();content.querySelector('[data-contact-query]')?.focus();}
    function renderPhone() {
        const input = shadow.querySelector('[data-phone-draft]');
        const focused = input && shadow.activeElement === input;
        const selection = input ? [input.selectionStart, input.selectionEnd] : null;
        const scroll = content.scrollTop;
        content.innerHTML = renderPhoneScreen(viewFor('phone'), phoneTab, selectedCallId, callDraft);
        if(phoneTab==='contacts')content.querySelector('.pp-phone-toolbar')?.insertAdjacentHTML('afterend',contactSearchHTML());
        content.scrollTop = scroll;
        const next = shadow.querySelector('[data-phone-draft]');
        if (focused && next) { next.focus({ preventScroll: true }); next.setSelectionRange(...selection); }
        if (Object.values(phoneView.calls || {}).some(call => call.direction === 'incoming' && !call.read && ['ended', 'declined', 'missed', 'interrupted'].includes(call.status))) phoneAction(() => adapter.phone.markCallsRead());
    }
    function renderMessages() {
        pressMenu.close(true);
        const input = shadow.querySelector('[data-sms-draft]');
        const focused = input && shadow.activeElement === input;
        const selection = input ? [input.selectionStart, input.selectionEnd] : null;
        const scroll = (content.querySelector('.pp-sms-bubbles') || content).scrollTop;
        const count = Object.values(phoneView.messages || {}).filter(item => item.contactId === selectedSMSContactId).length;
        const key = selectedSMSContactId + ':' + count;
        content.innerHTML = renderMessagesScreen(viewFor('messages'), selectedSMSContactId, pickingSMSContact, smsDrafts, smsEditing);
        if(pickingSMSContact===true)content.insertAdjacentHTML('afterbegin',contactSearchHTML());
        const scroller = content.querySelector('.pp-sms-bubbles') || content;
        scroller.scrollTop = key === smsRenderKey ? scroll : scroller.scrollHeight;
        smsRenderKey = key;
        const next = shadow.querySelector('[data-sms-draft]');
        if (focused && next && !next.disabled) { next.focus({ preventScroll: true }); next.setSelectionRange(...selection); }
        if (opened && selectedSMSContactId && unreadMessages(phoneView.messages, selectedSMSContactId)) {
            phoneAction(() => adapter.phone.markMessagesRead(selectedSMSContactId));
        }
    }
    function phoneAction(action) {
        if (!adapter.phone) { notice('请在酒馆中连接 API 后使用通信功能。'); return; }
        Promise.resolve().then(action).catch(error => {adapter.diagnostics?.add(error,'手机操作');notice(error.message);});
    }

    function renderEmptyApp(id) {
        const app = visibleApps.find(item => item.id === id);
        const words = {
            phone: phoneTab === 'contacts' ? ['暂无联系人', '点击「新增联系人」添加。'] : ['暂无通话记录', '电话功能将在下一阶段接入。'],
            messages: ['暂无短信', '短信功能将在后续阶段接入。'],
            snapchat: ['Snapchat', '暂无内容。'],
            x: ['X', '暂无动态。'],
            amazon: ['Amazon', '暂无订单。'],
        };
        const [heading, detail] = words[id];
        content.innerHTML = '<div class="pp-empty-app"><div class="pp-empty"><span class="pp-empty-icon">' + icon(id === 'phone' && phoneTab === 'contacts' ? 'person' : app.id) + '</span><h2>' + heading + '</h2><p>' + detail + '</p></div>' +
            (id === 'phone' ? '<nav class="pp-phone-tabs" aria-label="电话页面"><button type="button" data-phone-tab="history" aria-pressed="' + (phoneTab === 'history') + '">' + icon('phone') + '<span>电话</span></button><button type="button" data-phone-tab="contacts" aria-pressed="' + (phoneTab === 'contacts') + '">' + icon('person') + '<span>联系人</span></button></nav>' : '') + '</div>';
    }

    function render() {
        if (destroyed) return;
        pressMenu.close(true);
        if (!settings.enabled && (route === 'home' || route.startsWith('app:'))) { route = 'settings'; history = []; }
        phone.dataset.home = String(route === 'home');
        phone.dataset.activeApp = route.startsWith('app:') ? route.slice(4) : '';
        shadow.querySelector('[data-action="back"]').hidden = route === 'home';
        const app = visibleApps.find(item => route === 'app:' + item.id);
        title.textContent = route === 'home' ? '' : route === 'settings' ? '设置' : app ? app.name : SECTIONS.find(section => section.id === route)?.name || '';
        if (route === 'home') renderHome();
        else if (route === 'settings') renderSettings();
        else if (route === 'appearance') renderAppearance();
        else if (route === 'api') renderAPI();
        else if (route === 'errors') renderErrors();
        else if (route === 'apps') renderApps();
        else if (route === 'prompts') renderPrompts();
        else if (route === 'contact') renderContactSettings();
        else if (route === 'retry') renderRetry();
        else if (app?.id === 'phone') renderPhone();
        else if (app?.id === 'messages') renderMessages();
        else if (chatPanels[app?.id]) renderChat(app.id);
        else if (app?.id === 'snapchat') renderSnapchat();
        else if (app?.id === 'x') renderX();
        else if (app?.id === 'calendar') renderCalendar();
        else if (app?.id === 'daily') renderDaily();
        else if (app?.id === 'weather') renderWeather();
        else if (app?.id === 'assets') renderAssets();
        else if (app?.id === 'amazon') renderAmazon();
        else if (app?.id === 'food') renderFood();
        else if (app) renderEmptyApp(app.id);
        if (route !== 'app:weather') clearWeatherThemeTimer();
        content.scrollTop = route === 'app:messages' && selectedSMSContactId ? content.scrollHeight : 0;
        updateClock();
    }

    function navigate(next) {
        if (!settings.enabled && next.startsWith('app:')) return;
        if (next === route) return;
        history.push(route);
        route = next;
        render();
        shadow.querySelector('[data-action="back"]').focus({ preventScroll: true });
        if (next === 'app:phone') phoneAction(() => adapter.phone.open());
        if (next === 'app:messages') phoneAction(() => adapter.phone.openMessages());
        if (next === 'app:calendar' && adapter.calendar) phoneAction(() => adapter.calendar.open());
        if (next === 'app:daily' && adapter.daily) phoneAction(() => adapter.daily.open());
        if (next === 'app:weather' && adapter.weather) phoneAction(() => adapter.weather.open());
        if (next === 'app:assets' && adapter.assets) phoneAction(() => adapter.assets.open());
        if (next === 'app:amazon' && adapter.amazon) phoneAction(() => adapter.amazon.open());
        if (next === 'app:food' && adapter.food) phoneAction(() => adapter.food.open());
        if (next === 'app:x' && adapter.x) phoneAction(() => adapter.x.open());
        if (chatPanels[next.slice(4)] && adapter[next.slice(4)]) phoneAction(()=>adapter[next.slice(4)].open());
        if (next === 'app:snapchat' && adapter.snapchat) phoneAction(() => adapter.snapchat.open());
    }

    function open() {
        if (opened) return;
        lastFocused = document.activeElement;
        opened = true;
        route = 'home'; history = []; selectedSMSContactId = null; pickingSMSContact = false; smsEditing = null; contactSearchOpen = false;
        phone.hidden = false;
        if(windowPosition){const point={...windowPosition};phone.style.height='';phone.style.bottom='';phone.style.top='';movePhone(point.x,point.y);}
        launcher.setAttribute('aria-expanded', 'true');
        launcher.setAttribute('aria-label', '收起榴莲手机');
        render();
        shadow.querySelector('[data-action="close"]').focus({ preventScroll: true });
    }

    function close() {
        // Hiding the window does not own or cancel service/model lifetimes.
        opened = false;
        phone.hidden = true;
        launcher.setAttribute('aria-expanded', 'false');
        launcher.setAttribute('aria-label', '打开榴莲手机');
        if (settings.enabled && settings.launcherVisible) launcher.focus({ preventScroll: true });
        else if (lastFocused?.isConnected && lastFocused !== host) lastFocused.focus?.({ preventScroll: true });
    }

    function updateClock() {
        if (!opened) return;
        for(const el of content.querySelectorAll('[data-snap-expiry]'))el.textContent=Date.now()-Number(el.dataset.snapExpiry)>=86400000?'已过期':'24 小时内';
        const clockValue = storyTime(adapter.storyChat?.() || []);
        const time = clockValue.time || '—';
        shadow.querySelector('.pp-status-time').textContent = time;
        const clock = content.querySelector('.pp-big-time');
        if (clock) clock.textContent = time;
        const date = content.querySelector('.pp-date');
        if (date) date.textContent = displayStoryDate(clockValue.date);
    }

    shadow.addEventListener('pointerdown', () => { pendingLauncherClick = false; }, { capture: true, signal: lifetime.signal });
    shadow.addEventListener('click', event => {
        if (pendingLauncherClick && Date.now() < suppressClickUntil) {
            pendingLauncherClick = false; event.preventDefault(); event.stopImmediatePropagation();
        }
    }, { capture: true, signal: lifetime.signal });

    shadow.addEventListener('click', event => {
        const target = event.target.closest('button');
        if (!target) return;
        if(target.dataset.calendarAction){void calendarPanel.action(target.dataset.calendarAction,target.dataset.calendarId).then(()=>{if(['add','edit'].includes(target.dataset.calendarAction))content.querySelector('[data-calendar-form] [name="name"]')?.focus();});return;}
        if(target.dataset.dailyAction){void dailyPanel.action(target.dataset.dailyAction,target.dataset.dailyId);return;}
        if(target.dataset.weatherAction){void weatherPanel.action(target.dataset.weatherAction);return;}
        if(target.dataset.assetAction){
            const editHost=target.closest('[data-asset-edit]');
            const fields=editHost?Object.fromEntries(Array.from(editHost.querySelectorAll('[data-asset-field]'),input=>[input.dataset.assetField,input.value])):undefined;
            void assetPanel.action(target.dataset.assetAction,target.dataset.assetTab,content.querySelector('[data-asset-rate]')?.value,fields);return;}
        if(target.dataset.shopAction){void shopPanel.action(target.dataset.shopAction,target.dataset.shopId);return;}
        if(target.dataset.foodAction){void foodPanel.action(target.dataset.foodAction,target.dataset.foodId,target.dataset.foodShop);return;}
        if (target.dataset.xAction) { void xPanel.action(target.dataset.xAction,target.dataset.xId); return; }
        if (target.dataset.chatAction) { void currentChat()?.action(target.dataset.chatAction,target.dataset.chatId); return; }
        if (target.dataset.snapAction) { void snapPanel.action(target.dataset.snapAction,target.dataset.snapId); return; }
        if (target.dataset.apiAction) { void apiPanel.action(target.dataset.apiAction); return; }
        if (target.dataset.assemblyAction) { assemblyPanel.action(target.dataset.assemblyAction); return; }
        if (target.dataset.appSettingsTab) { appSettingsTab = target.dataset.appSettingsTab; content.scrollTop = 0; renderApps(); return; }
        if (target.dataset.appGetModels) { void fetchAppModels(target.dataset.appGetModels); return; }
        const action = target.dataset.action;
        if (action === 'copy-errors') void copyErrors();
        if (action === 'refresh-errors') renderErrors();
        if (action === 'clear-errors') {adapter.diagnostics?.clear();renderErrors();}
        if (action === 'close') { event.stopPropagation(); close(); }
        if (action === 'home') { route = 'home'; history = []; render(); }
        if (action === 'back') {
            if(contactSearchOpen){contactSearchOpen=false;render();}
            else if(route==='app:messages'&&(selectedSMSContactId||pickingSMSContact)){
                if(smsEditing){smsEditing=null;}else{selectedSMSContactId=null;pickingSMSContact=false;}
                renderMessages();
            }else if(currentChat()?.back()){return;}
            else if(route==='app:snapchat'&&snapPanel.back()){return;}
            else if(route==='app:x'&&xPanel.back()){return;}
            else if(route==='app:calendar'&&calendarPanel.back()){return;}
            else if(route==='app:daily'&&dailyPanel.back()){return;}
            else if(route==='app:amazon'&&shopPanel.back()){return;}
            else if(route==='app:food'&&foodPanel.back()){return;}
            else if(route==='app:phone'&&selectedCallId){selectedCallId=null;phoneTab='history';renderPhone();}
            else {route = history.pop() || 'home'; render();}
        }
        if (target.dataset.app) navigate(target.dataset.app === 'settings' ? 'settings' : 'app:' + target.dataset.app);
        if (target.dataset.section) navigate(target.dataset.section);
        if (target.dataset.wallpaper) {
            const key = settings.theme === 'enamel' ? 'enamelWallpaper' : 'wallpaper';
            if (persist({ [key]: target.dataset.wallpaper })) {
                shadow.querySelectorAll('[data-wallpaper]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.wallpaper === settings[key])));
            }
        }
        if (target.dataset.phoneTab) { phoneTab = target.dataset.phoneTab; selectedCallId = null; renderPhone(); }
        if (target.hasAttribute('data-phone-sync')) openContactSearch();
        if (target.hasAttribute('data-contact-bulk')) phoneAction(() => adapter.phone.addEstablishedContacts(route === 'app:messages' ? 'messages' : 'phone'));
        if (target.dataset.phoneDial) phoneAction(() => adapter.phone.dial(target.dataset.phoneDial));
        if (target.dataset.phoneRecord) { selectedCallId = target.dataset.phoneRecord; callDraft = ''; renderPhone(); }
        if (target.hasAttribute('data-phone-list')) { selectedCallId = null; phoneTab = 'history'; renderPhone(); }
        if (target.hasAttribute('data-phone-hangup')) phoneAction(async () => { await adapter.phone.hangup(); selectedCallId = phoneView.activeCallId; phoneTab = 'history'; callDraft = ''; renderPhone(); });
        if (target.hasAttribute('data-phone-answer')) phoneAction(() => adapter.phone.answer());
        if (target.hasAttribute('data-phone-decline')) phoneAction(() => adapter.phone.decline());
        if (target.hasAttribute('data-phone-check-incoming')) phoneAction(() => adapter.phone.checkIncoming());
        if (target.hasAttribute('data-phone-retry')) phoneAction(() => adapter.phone.retry());
        if (target.hasAttribute('data-sms-new')) { pickingSMSContact = true; selectedSMSContactId = null; renderMessages(); }
        if (target.hasAttribute('data-sms-back')) { pickingSMSContact = false; selectedSMSContactId = null; renderMessages(); }
        if (target.hasAttribute('data-sms-blocklist')) { pickingSMSContact = 'blocked'; selectedSMSContactId = null; renderMessages(); }
        if (target.dataset.blockId) phoneAction(() => adapter.phone.setBlocked(target.dataset.blockId, target.dataset.blockChannel, target.dataset.blockValue === 'true'));
        if (target.dataset.smsContact) { selectedSMSContactId = target.dataset.smsContact; pickingSMSContact = false; renderMessages(); }
        if (target.hasAttribute('data-sms-sync')) openContactSearch();
        if(target.hasAttribute('data-contact-cancel')){contactSearchOpen=false;render();}
        if(target.hasAttribute('data-sms-edit-cancel')){smsEditing=null;renderMessages();}
        if (target.dataset.smsRetry) phoneAction(() => adapter.phone.retryMessage(target.dataset.smsRetry));
        if (action === 'reset-prompt' && persist({ prompts: { ...settings.prompts, [promptId]: PROMPTS[promptId].text } })) { renderPrompts(); notice('已恢复此项默认提示词'); }
    }, { signal: lifetime.signal });

    bindComposerKeys(shadow, {
        signal:lifetime.signal,
        async queue(input){
            if(viewFor('contacts').busy)return;
            if(input.hasAttribute('data-sms-draft')){
                const id=selectedSMSContactId,draft=input.value;
                if(!draft.trim()||!adapter.phone)return;
                const result=await adapter.phone.queueMessage(id,draft);
                if(result?.value?.saved&&smsDrafts[id]===draft)delete smsDrafts[id];
                if(opened&&route==='app:messages'&&selectedSMSContactId===id){renderMessages();content.querySelector('[data-sms-draft]')?.focus({preventScroll:true});}
            }else if(input.dataset.chatField==='message'){
                const app=route.slice(4);await chatPanels[app]?.queueCurrent();
                if(opened&&route==='app:'+app)content.querySelector('[data-chat-field="message"]')?.focus({preventScroll:true});
            }else{
                await snapPanel.queueCurrent();
                if(opened&&route==='app:snapchat')content.querySelector('[data-snap-field="message"]')?.focus({preventScroll:true});
            }
        },
        onError:error=>{adapter.diagnostics?.add(error,'消息输入');notice(error.message);},
    });

    shadow.addEventListener('submit', event => {
        if(event.target.hasAttribute('data-contact-search')){
            event.preventDefault();const query=contactQuery.trim();if(!query)return;
            const sourceApp = route === 'app:messages' ? 'messages' : 'phone';
            phoneAction(async()=>{const result=await adapter.phone.scan(query, sourceApp);if(result?.ok){contactSearchOpen=false;render();}});return;
        }
        if(event.target.hasAttribute('data-sms-edit-form')){
            event.preventDefault();const edit=smsEditing;if(!edit)return;
            phoneAction(async()=>{const result=await adapter.phone.editMessage(edit.id,edit.text);if(result?.ok){smsEditing=null;renderMessages();}});return;
        }
        if(event.target.dataset.shopForm){event.preventDefault();void shopPanel.submit(event.target);return;}
        if(event.target.dataset.foodForm){event.preventDefault();void foodPanel.submit(event.target);return;}
        if(event.target.dataset.xForm){event.preventDefault();void xPanel.submit(event.target);return;}
        if(event.target.dataset.chatForm){event.preventDefault();void currentChat()?.submit(event.target);return;}
        if(event.target.dataset.snapForm){event.preventDefault();void snapPanel.submit(event.target);return;}
        if (event.target.hasAttribute('data-sms-form')) {
            event.preventDefault();
            const contactId = selectedSMSContactId;
            const draft = smsDrafts[contactId] || '';
            phoneAction(async () => {
                const result = await adapter.phone.flushMessages(contactId, draft);
                if (result?.value?.saved && smsDrafts[contactId] === draft) delete smsDrafts[contactId];
                if (opened && route === 'app:messages') renderMessages();
            });
            return;
        }
        if (!event.target.hasAttribute('data-phone-form')) return;
        event.preventDefault();
        const text = callDraft.trim();
        if (text) phoneAction(async () => { callDraft = ''; await adapter.phone.say(text); });
    }, { signal: lifetime.signal });

    shadow.addEventListener('change', event => {
        const target = event.target;
        if (target.dataset.assemblyField) { assemblyPanel.change(target.dataset.assemblyField, target.value); return; }
        if (target.hasAttribute('data-assembly-entry')) { assemblyPanel.check(target.dataset.assemblyEntry, target.checked); return; }
        if(target.dataset.shopField){shopPanel.input(target);return;}
        if(target.dataset.foodField){foodPanel.input(target);return;}
        if(target.dataset.xField){xPanel.input(target);return;}
        if(target.dataset.chatField){currentChat()?.input(target);return;}
        if(target.dataset.snapField||target.dataset.snapSelect){snapPanel.input(target);return;}
        if (target.dataset.apiField === 'connectionProfile') { void apiPanel.action('profile-select:' + target.value); return; }
        if (target.dataset.apiField && target.tagName === 'SELECT') { apiPanel.input(target.dataset.apiField, target.value); return; }
        if (target.dataset.appConnectionProfile) {
            const app = target.dataset.appConnectionProfile;
            const next = { ...settings.appConnections };
            if (target.value && settings.apiProfiles.some(p => p.id === target.value)) next[app] = {profileId:target.value,model:''};
            else delete next[app];
            if (!persist({appConnections:next})) notice('连接方案保存失败。');
            appModelState.delete(app); renderApps(); return;
        }
        const modelApp = target.dataset.appModelId || target.dataset.appModelChoice;
        if (modelApp) {
            const choice = settings.appConnections?.[modelApp];
            if (!choice) return;
            const model = target.value.trim().slice(0,300);
            if (!persist({appConnections:{...settings.appConnections,[modelApp]:{...choice,model}}})) notice('模型设置保存失败。');
            renderApps(); return;
        }
        if (target.dataset.enabled) persist({ apps: { ...settings.apps, [target.dataset.enabled]: target.checked } });
        if (target.hasAttribute('data-prompt-selector')) { promptId = target.value; renderPrompts(); }
        if (target.dataset.setting) {
            const key = target.dataset.setting;
            let value = target.value;
            if (['fontSize', 'phoneWidth', 'retries'].includes(key)) {
                value = Number(value);
                if (target.value.trim() === '' || !Number.isInteger(value) || !target.checkValidity()) {
                    target.value = settings[key];
                    notice(key === 'retries' ? '请填写 0—15 的整数' : '请填写有效数值');
                    return;
                }
            }
            if (['proactiveEnabled'].includes(key)) value = value === 'true';
            if (persist(appearanceSettingsPatch(settings, key, value))) {
                if(key==='proactiveEnabled')renderContactSettings();
                if(key==='theme')renderAppearance();
                const output = shadow.querySelector('[data-output="' + key + '"]');
                if (output) output.textContent = settings[key];
            }
        }
    }, { signal: lifetime.signal });

    shadow.addEventListener('input', event => {
        if(event.target.hasAttribute('data-contact-query')){contactQuery=event.target.value;return;}
        if(event.target.hasAttribute('data-sms-edit-text')){if(smsEditing)smsEditing.text=event.target.value;return;}
        if(event.target.dataset.shopField){shopPanel.input(event.target);return;}
        if(event.target.dataset.foodField){foodPanel.input(event.target);return;}
        if(event.target.dataset.xField){xPanel.input(event.target);return;}
        if(event.target.dataset.chatField){currentChat()?.input(event.target);return;}
        if(event.target.dataset.snapField){snapPanel.input(event.target);return;}
        if (event.target.dataset.apiField && event.target.tagName !== 'SELECT') {
            apiPanel.input(event.target.dataset.apiField, event.target.value);
            if (event.target.dataset.apiField === 'baseUrl') { const keyInput = shadow.querySelector('[data-api-field="key"]'); if (keyInput) keyInput.value = apiPanel.keyValue(); }
            const status = shadow.querySelector('[data-api-status]'); if (status) { status.textContent = '尚未保存。'; status.dataset.kind = ''; }
            return;
        }
        if (event.target.hasAttribute('data-sms-draft') && selectedSMSContactId) smsDrafts[selectedSMSContactId] = event.target.value;
        if (event.target.hasAttribute('data-phone-draft')) callDraft = event.target.value;
        if (event.target.hasAttribute('data-prompt-editor')) {
            const saved = persist({ prompts: { ...settings.prompts, [promptId]: event.target.value } });
            content.querySelector('.pp-save-status').textContent = saved ? '已更新' : '保存失败';
        }
        if (event.target.type === 'range') {
            const key = event.target.dataset.setting;
            const output = shadow.querySelector('[data-output="' + key + '"]');
            if (output) output.textContent = event.target.value;
        }
    }, { signal: lifetime.signal });

    function toggleLauncher() {
        if (settings.launcherStyle === 'enamel' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            // Do not restart an already-playing jewel reveal on rapid taps.
            // Opening/closing the phone stays immediate and independent.
            if (!launcher.classList.contains('pp-haze-burst')) launcher.classList.add('pp-haze-burst');
        }
        opened ? close() : open();
    }
    // The open phone covers the launcher: lift only the active bloom above it,
    // then restore the original stacking order when the 680ms SVG transition ends.
    launcher.addEventListener('animationend', event => {
        if (event.animationName === 'pp-frost-bloom') launcher.classList.remove('pp-haze-burst');
    }, { signal: lifetime.signal });
    launcher.addEventListener('click', event => {
        event.stopPropagation();
        if (Date.now() < suppressClickUntil) return;
        toggleLauncher();
    }, { signal: lifetime.signal });

    launcher.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.isPrimary === false) return;
        event.stopPropagation();
        const rect = launcher.getBoundingClientRect();
        dragging = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false, threshold: event.pointerType === 'touch' ? 12 : 6 };
        try { launcher.setPointerCapture(event.pointerId); } catch { /* Some embedded browsers reject capture. */ }
    }, { signal: lifetime.signal });

    launcher.addEventListener('pointermove', event => {
        if (!dragging || event.pointerId !== dragging.id) return;
        const dx = event.clientX - dragging.x;
        const dy = event.clientY - dragging.y;
        if (Math.hypot(dx, dy) > dragging.threshold) dragging.moved = true;
        if (!dragging.moved) return;
        const point = clampPosition({ x: dragging.left + dx, y: dragging.top + dy }, viewport());
        launcher.style.left = point.x + 'px';
        launcher.style.top = point.y + 'px';
    }, { signal: lifetime.signal });

    function endDrag(event) {
        if (!dragging || event.pointerId !== dragging.id) return;
        if (dragging.moved) {
            const rect = launcher.getBoundingClientRect();
            persist({ position: { x: rect.left / Math.max(1, window.innerWidth - LAUNCHER_SIZE), y: rect.top / Math.max(1, window.innerHeight - LAUNCHER_SIZE) } });
        } else if (event.type === 'pointerup') {
            // Handle a tap here: Android browsers may omit the later click.
            toggleLauncher();
        }
        pendingLauncherClick = true;
        suppressClickUntil = Date.now() + 750;
        event.stopPropagation();
        if (launcher.hasPointerCapture(event.pointerId)) launcher.releasePointerCapture(event.pointerId);
        dragging = null;
    }
    launcher.addEventListener('pointerup', endDrag, { signal: lifetime.signal });
    launcher.addEventListener('pointercancel', endDrag, { signal: lifetime.signal });
    const phoneHandle = shadow.querySelector('.pp-topline');
    phoneHandle.title = '拖动顶部移动手机';
    let windowDrag = null;
    let windowPosition = null;
    function movePhone(x, y) {
        const rect = phone.getBoundingClientRect();
        const point = {x:Math.max(4,Math.min(x,Math.max(4,window.innerWidth-rect.width-4))),
            y:Math.max(4,Math.min(y,Math.max(4,window.innerHeight-rect.height-4)))};
        // Keep dragged windows responsive when a keyboard opens and closes.
        // The user's saved height wins on every viewport width — a resize must
        // never snap a resized window back to near-fullscreen.
        phone.style.height = 'min(' + settings.phoneHeight + 'px, calc(100dvh - ' + (window.innerWidth <= 480 ? 20 : 24) + 'px))';
        phone.style.bottom = 'auto'; phone.style.right = 'auto';
        phone.style.left = point.x + 'px'; phone.style.top = point.y + 'px';
        windowPosition = point;
    }
    phoneHandle.addEventListener('pointerdown', event => {
        if(event.button !== 0 || event.isPrimary === false) return;
        const rect=phone.getBoundingClientRect();
        windowDrag={id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
        try {phoneHandle.setPointerCapture(event.pointerId);} catch { /* Embedded browser fallback. */ }
        event.preventDefault();event.stopPropagation();
    }, {signal:lifetime.signal});
    phoneHandle.addEventListener('pointermove', event => {
        if(!windowDrag || windowDrag.id!==event.pointerId)return;
        movePhone(windowDrag.left+event.clientX-windowDrag.x,windowDrag.top+event.clientY-windowDrag.y);
    }, {signal:lifetime.signal});
    function finishWindowDrag(event) {
        if(windowDrag?.id!==event.pointerId)return;
        windowDrag=null;
        if(phoneHandle.hasPointerCapture(event.pointerId))phoneHandle.releasePointerCapture(event.pointerId);
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])phoneHandle.addEventListener(event,finishWindowDrag,{signal:lifetime.signal});
    // Floating-window resize: drag the corner grip like a small-window app.
    const resizeGrip = shadow.querySelector('.pp-resize');
    let windowResize = null;
    resizeGrip.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.isPrimary === false) return;
        const rect = phone.getBoundingClientRect();
        if (!windowPosition) {
            // First resize anchors the window top-left so it grows right/down.
            phone.style.height = ''; phone.style.bottom = 'auto'; phone.style.right = 'auto';
            phone.style.left = rect.left + 'px'; phone.style.top = rect.top + 'px';
            windowPosition = { x: rect.left, y: rect.top };
        }
        windowResize = { id: event.pointerId, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height };
        try { resizeGrip.setPointerCapture(event.pointerId); } catch { /* Embedded browser fallback. */ }
        event.preventDefault(); event.stopPropagation();
    }, { signal: lifetime.signal });
    resizeGrip.addEventListener('pointermove', event => {
        if (!windowResize || windowResize.id !== event.pointerId) return;
        const view = viewport();
        const width = Math.round(Math.max(280, Math.min(windowResize.width + event.clientX - windowResize.x, view.width - 16)));
        const height = Math.round(Math.max(460, Math.min(windowResize.height + event.clientY - windowResize.y, view.height - 16)));
        phone.style.width = width + 'px'; phone.style.height = height + 'px';
    }, { signal: lifetime.signal });
    function finishWindowResize(event) {
        if (!windowResize || windowResize.id !== event.pointerId) return;
        windowResize = null;
        if (resizeGrip.hasPointerCapture(event.pointerId)) resizeGrip.releasePointerCapture(event.pointerId);
        const rect = phone.getBoundingClientRect(), view = viewport();
        const width = Math.round(Math.max(280, Math.min(rect.width, view.width - 16)));
        const height = Math.round(Math.max(460, Math.min(rect.height, view.height - 16)));
        persist({ phoneWidth: width, phoneHeight: height });
        phone.style.width = ''; phone.style.height = '';
    }
    for (const event of ['pointerup', 'pointercancel']) resizeGrip.addEventListener(event, finishWindowResize, { signal: lifetime.signal });
    window.addEventListener('resize', () => {
        placeLauncher();
        if(windowPosition){
            const point={...windowPosition};phone.style.height='';
            // Reset to responsive dimensions before clamping after rotation.
            phone.style.bottom='';phone.style.top='';
            if(opened)movePhone(point.x,point.y);
        }
    }, { signal: lifetime.signal });
    // 天气昼夜主题：回到前台时按手机本地时间重判一次（页面隐藏期间定时器不可靠）。
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && opened && route === 'app:weather') renderWeather();
    }, { signal: lifetime.signal });
    shadow.addEventListener('keydown', event => {
        if (event.key === 'Escape' && opened) { event.preventDefault(); event.stopPropagation(); close(); }
    }, { signal: lifetime.signal });

    let lastScope;
    const unsubscribeMemory = adapter.memory?.subscribe(({ scope }) => {
        if (scope !== lastScope) {
            const keepSettings = lastScope === undefined && route === 'settings';
            shadow.querySelector('.pp-daily-editor')?.close();
            lastScope = scope;contactSearchOpen=false;contactQuery='';smsEditing=null;
            route = keepSettings ? 'settings' : 'home'; history = []; phoneTab = 'history'; selectedCallId = null; callDraft = '';
            Object.values(chatPanels).forEach(panel=>panel.reset());
            snapPanel.reset();xPanel.reset();shopScroll.clear();shopPanel.reset();foodScroll.clear();foodPanel.reset();assetPanel.reset();dailyPanel.reset();weatherPanel.reset();calendarPanel.reset();
            selectedSMSContactId = null; pickingSMSContact = false; smsDrafts = Object.create(null); smsRenderKey = '';
            if (opened) render();
        }
    });
    const unsubscribePhone = adapter.phone?.subscribe(view => {
        phoneView = view;
        const badge = launcher.querySelector('.pp-launcher-badge');
        const count = settings.apps.phone ? unreadCalls() : 0;
        badge.hidden = count === 0; badge.textContent = count > 99 ? '99+' : String(count);
        badge.setAttribute('aria-label', count + ' 条待处理来电');
        if (view.activeCallId && view.activeCallId !== previousActiveCallId) { selectedCallId = view.activeCallId; callDraft = ''; }
        previousActiveCallId = view.activeCallId;
        if (selectedCallId && !view.calls[selectedCallId]) selectedCallId = null;
        if (selectedSMSContactId && !messageParticipants(view)[selectedSMSContactId]) selectedSMSContactId = null;
        if (opened && route === 'app:phone') renderPhone();
        if (opened && route === 'app:messages') renderMessages();
        if (opened && currentChat()) renderChat(route.slice(4));
        if (opened && route === 'app:snapchat') renderSnapchat();
        if (opened && route === 'app:x') renderX();
        if (opened && route === 'app:calendar') renderCalendar();
        if (opened && route === 'app:daily') renderDaily();
        if (opened && route === 'app:weather') renderWeather();
        if (opened && route === 'app:assets') renderAssets();
        if (opened && route === 'app:amazon') renderAmazon();
        if (opened && route === 'app:food') renderFood();
        if (opened && route === 'home') renderHome();
        updateClock();
    });
    const clockInterval = setInterval(updateClock, 15000);
    applyAppearance();
    placeLauncher();
    return {
        open,
        close,
        openSettings() { open(); history = ['home']; route = 'settings'; render(); },
        isOpen: () => opened,
        setEnabled(enabled) { const saved = persist({ enabled: Boolean(enabled) }); render(); return saved; },
        setLauncherVisible(visible) { persist({ launcherVisible: Boolean(visible) }); },
        resetPosition() { persist({ position: null }); placeLauncher(); },
        getSettings() { return structuredClone(settings); },
        destroy() {
            destroyed = true;
            clearWeatherThemeTimer();
            pressMenu.destroy();
            apiPanel.destroy();
            assemblyPanel.destroy();
            lifetime.abort();
            unsubscribeMemory?.();
            unsubscribePhone?.();
            clearInterval(clockInterval);
            clearTimeout(noticeTimeout);
            host.remove();
        },
    };
}

