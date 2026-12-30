import { TASK_SCHEMAS, modelProtocolError } from './task-contracts.js?v=1.2.104';
import { exactStoryTime } from './story-clock.js?v=1.2.104';
import { walletCurrency, majorAmount, validCurrency } from './currency.js?v=1.2';
import { publicationScenePrompt } from './social-context.js?v=1.2';
import { parseAppObject } from './model-json.js?v=1.2.79';
import { requireCash, moneyMinor } from './assets-core.js?v=1.2.103';
import { readStoryClock } from './story-clock.js?v=1.2.104';
import { localizedPerson, sameNamedPerson } from './names.js?v=1.2';
import { smsCategory, commReplyClassification } from './comm-context.js?v=1.2.103';
// Fictional Snapchat: all media/calls are text roleplay; no real social API,
// microphone, camera, geolocation, payment or media hosting is used.
export const snapItems = (state, type) => Object.values(state.snapchat || {}).filter(item => item.type === type);
export const snapProfile = (state, name = 'user') => ({id:'profile',type:'profile',alias:name,location:'',sharing:false,...state.snapchat?.profile,currency:walletCurrency(state)});
export const snapExpired = (item, now = Date.now()) => now - item.createdAt >= 86400000;
export const snapUnread = state => snapItems(state,'message').filter(m=>m.role==='assistant'&&!m.read).length + snapItems(state,'account').filter(a=>a.friend==='incoming').length;
// The journal rolls both the floor marker and story checks back with their source floor.
export function snapStoryRefreshState(state, revision = state.revision) {
    const refreshed = state.snapchat?.storyRefresh?.revision === (revision ?? 'root');
    const pending = snapItems(state,'story').filter(s=>s.author==='user'&&!s.reactionsChecked&&!snapExpired(s));
    return {refreshed,pending,allowed:!refreshed||pending.length>0};
}
const setSnap = value => ({collection:'snapchat',key:value.id,value});
export function parseSnapObject(raw, label = 'Snapchat') {
    try { return parseAppObject(raw); }
    catch (error) {
        const local = value => value?.replaceAll('资产评估',label).replaceAll('账本',label+' 数据').replaceAll('金额','邀请或消息');
        throw Object.assign(new Error(local(error.message)), {code:error.code,diagnostic:local(error.diagnostic)});
    }
}
const text = (value,max=6000) => typeof value==='string' ? value.trim().slice(0,max) : '';
const required = (value,label,max=6000) => { const result=text(value,max);if(!result)throw new Error('请填写'+label+'。');return result; };
export function snapAmount(value,currency='USD') {
    if (!validCurrency(currency) || !/^\d{1,9}(?:\.\d+)?$/.test(String(value).trim())) throw Error('转账金额或币种无效。');
    const result=moneyMinor(String(value).trim(),false,currency);
    if(!result) throw Error('金额必须大于 0。');
    return result;
}
const currencyOf = value => { if(!/^[A-Z]{3}$/.test(value||''))throw new Error('币种请填写三个大写字母，例如 USD。');return value; };
const newRecord=(type,fields)=>({id:crypto.randomUUID(),type,createdAt:Date.now(),...fields});

export function createSnapchat({memory,phone,getContext,getSettings,app = 'snapchat'}) {
    const appName = {snapchat:'Snapchat',whatsapp:'WhatsApp',wechat:'微信'}[app];
    if (!appName) throw new Error('未知聊天应用。');
    const cashName = app === 'snapchat' ? 'Snapcash' : appName + ' 转账';
    const cashSource = app === 'snapchat' ? 'snapcash' : app;
    const snapItems = (state,type) => Object.values(state[app] || {}).filter(i=>i.type===type);
    const setSnap = value => ({collection:app,key:value.id,value});
    const accountBy = (state,id) => {const a=state[app]?.[id];if(a?.type!=='account')throw new Error('账号已不可用。');return a;};
    const friendBy = (state,id) => {const a=accountBy(state,id);if(a.friend!=='friends'||a.blocked)throw new Error('需要先成为好友，且不能处于拉黑状态。');return a;};
    const mediaKinds=['text','voice','image','video',...(app==='wechat'?['music']:[])];
    const threadFor=(state,id)=>snapItems(state,'message').filter(m=>m.accountId===id&&m.status!=='queued').sort((a,b)=>a.createdAt-b.createdAt);
    const run=work=>phone.appTask(async(view,current,request)=>{
        if(!current())throw new Error(appName+' 已关闭或聊天已变化。');
        const ticket=await memory.begin(view);
        const commit=async changes=>{if(!current())throw new Error('聊天已变化，本次操作已取消。');if(changes.length)await memory.commit(ticket,changes);};
        return work(view.state,current,request,commit,view.revision,ticket);
    },app);
    const profile=state=>snapProfile({snapchat:state[app],assets:state.assets},getContext().name1);
    function target(state,account) {
        return {id:account.characterId||account.id,name:account.name,channel:app,alias:profile(state).alias,identityKnown:account.identityKnown===true};
    }
    function rules(state,account=null) {
        const p=profile(state);
        return getSettings().prompts.general+'\n'+getSettings().prompts[app]+'\n这是 '+appName+' 文字扮演任务。媒体用文字描述；语音只含可听见内容，视频通话仅限镜头内可见和可听见内容。不得替 user 发言，不产生真实操作。'+
            '\n当前 user 公开网名：'+JSON.stringify(p.alias)+'。'+(account?'当前对方账号：'+JSON.stringify({name:account.name,handle:account.handle})+'；对方'+(account.identityKnown?'已通过此前披露知道账号的真实身份。':'不知道这个账号是谁。后台真人对应、角色卡、user 人设、私人剧情和记忆都不能据此暴露账号身份；只能认识网名及本账号公开过的内容。'):'发现账号不等于知道账号背后的真实身份。')+
            '\n仅使用对应账号已知的信息，不将正文中的私人剧情写成公开动态或据此公开 user 身份。user 未共享的位置不得显示给别人。'+
            (account?'\n本账号此前互动与转账：'+JSON.stringify(Object.values(state[app]||{}).filter(i=>i.accountId===account.id&&['call','transfer'].includes(i.type)).slice(-20))+'\nuser 向好友公开的故事：'+JSON.stringify(snapItems(state,'story').filter(i=>i.author==='user'&&!snapExpired(i)).slice(-8).map(i=>({id:i.id,kind:i.kind,text:i.text,comments:(i.comments||[]).filter(c=>c.accountId===account.id),liked:(i.friendLikes||[]).includes(account.id)})))+'\nuser 共享位置：'+JSON.stringify(p.sharing?p.location:null):'')+
            '\n只输出本任务指定 JSON，内容语言遵守酒馆预设。';
    }
    const ask=(state,account,request,current,prompt,validate,actors=[])=>request(rules(state,account)+'\n'+prompt,validate,current,account?target(state,account):null,{retries:0,jsonSchema:prompt.includes('动态评论。')?TASK_SCHEMAS.snapComment:undefined,memoryQuery:{actors:(account?[account]:actors).map(a=>({id:a.id,name:a.name,aliases:a.aliases})),names:(account?[account]:snapItems(state,'account').filter(a=>a.friend==='friends'&&!a.blocked)).flatMap(a=>[a.name,...(a.aliases||[])]),topic:prompt},parseResponse:raw=>parseSnapObject(raw,appName),outputContract:'当前任务是 '+appName+'，不续写正文或状态栏。最终只返回本任务要求的单个完整 JSON 对象，不能返回多个候选；保留预设语言与身份隔离规则。'});
    const knownAtContact=(state,account)=>account.identityKnown||profile(state).alias===getContext().name1;
    function ledger(transfer) {
        return {collection:'assets',key:cashSource+':'+transfer.id,value:{id:cashSource+':'+transfer.id,type:'cash_transaction',source:cashSource,transferId:transfer.id,currency:transfer.currency,amountMinor:transfer.amountMinor,
            deltaMinor:transfer.direction==='incoming'?transfer.amountMinor:-transfer.amountMinor,counterparty:transfer.accountId,memo:transfer.direction==='incoming'?appName+' 收款':appName+' 转出',day:readStoryClock(getContext().chat).day,createdAt:Date.now()}};
    }
    function replyData(data,currency) {
        if(!['reply','no_reply'].includes(data.status))throw new Error(appName+' 回复格式不正确。');
        const source=data.messages??(data.text?[{kind:data.kind,text:data.text}]:[]);
        if(!Array.isArray(source)||source.length>8)throw new Error(appName+' 消息格式不正确。');
        const messages=source.map(m=>({kind:mediaKinds.includes(m.kind)?m.kind:'text',text:text(m.text)}));
        if(data.status==='reply'&&(!messages.length||messages.some(m=>!m.text)))throw new Error('回复没有文字内容。');
        if(messages.some(m=>m.text.length>600))throw new Error('回复过长，请分成简短消息。');
        if(data.transfer){snapAmount(data.transfer.amount,data.transfer.currency);if(currency && data.transfer.currency!==currency)throw Error('转账请使用账本币种 '+currency+'。');}
        return {status:data.status,messages:data.status==='reply'?messages:[],transfer:data.transfer,category:smsCategory(data.category)};
    }
    async function answerMessage(state,account,message,request,current,commit) {
        const batch=message.batchId?threadFor(state,account.id).filter(m=>m.role==='user'&&m.batchId===message.batchId):[message];
        const batchIds=new Set(batch.map(m=>m.id));
        const thread=threadFor(state,account.id);
        const batchAtEnd=thread.slice(-batch.length).every((m,i)=>m.id===batch[i].id);
        // The current batch is sent in full immediately below. Preserve the
        // existing 60-record window and chronological order. Retrying an older
        // batch with later messages must retain its original place as well.
        const history=thread.slice(-60).filter(m=>!batchAtEnd||!batchIds.has(m.id));
        const result=await ask(state,account,request,current,'当前任务：'+appName+' 聊天。回应 user 本次连续发送的一组内容，不仅是末尾一句。聊天像现实即时通信：通常一句话一条消息，简短自然，按需要回复 1—3 条；不写长篇大论或小说旁白，不为凑条数重复。双方聊天资料（本次 user 消息另列在后）：'+JSON.stringify(history.map(m=>({role:m.role,kind:m.kind,text:m.text})))+
            '\n本次 user 消息：'+JSON.stringify(batch.map(m=>({kind:m.kind,text:m.text})))+
            '\n只输出 {"status":"reply 或 no_reply","messages":[{"kind":"text/voice/image/video","text":"一条简短消息、语音转写或媒体描述"}],"category":"可选A或B：日常闲聊为A，约定/待办/持续请求/情感纠纷或仍在发展的具体事件为B"}。语言和翻译要求遵守预设。转账币种：'+(walletCurrency(state)||'按 user 常住地区确定；依据不足不发送转账')+'。不转账时省略 transfer；如角色自愿转账，可附 transfer:{"amount":"金额字符串","currency":"当地三位货币代码","memo":"附言"}；仅为待收款邀请，不自动收款。',data=>replyData(data,walletCurrency(state)));
        const changes=batch.map(m=>setSnap({...m,status:result.status==='reply'?'answered':'no_reply'}));
        const time=Math.max(Date.now(),...threadFor(state,account.id).map(m=>m.createdAt+1));
        result.messages.forEach((m,i)=>{
            const id='reply:'+message.id+(i?':'+i:'');
            changes.push(setSnap({id,type:'message',accountId:account.id,role:'assistant',kind:m.kind,text:m.text,replyTo:message.id,createdAt:time+i/1000,read:false}));
            if(result.category)changes.push(...commReplyClassification(app,id,account.id,result.category));
        });
        if(result.transfer)changes.push(setSnap({id:'transfer:'+message.id,type:'transfer',accountId:account.id,direction:'incoming',status:'pending',amountMinor:snapAmount(result.transfer.amount,result.transfer.currency),currency:currencyOf(result.transfer.currency),memo:text(result.transfer.memo,300),createdAt:time}));
        await commit(changes);
    }
    return {
        async open(){await memory.read();},
        saveProfile(values){return run(async(state,_c,_r,commit)=>{
            const p=profile(state);await commit([setSnap({...p,alias:required(values.alias,'网名',60),currency:walletCurrency(state),location:text(values.location,200),sharing:values.sharing===true})]);
        });},
        discover(query=''){return run(async(state,current,request,commit)=>{
            const data=await ask(state,null,request,current,'当前任务：'+appName+' 新增联系人。搜索 '+JSON.stringify(text(query,100))+ '。'+
                '\n根据当前设定判断哪些人物确实有 '+appName+' 账号，不能因为是亲友或已有电话号码就自动添加；不合适用空数组。char 默认用真名、各只有一个账户。仅发现账号，不自动成为好友。可返回合理的待接受邀请。输出 {"accounts":[{"name":"姓名","handle":"唯一账号名","has_account":true,"invitation":"none 或 incoming"}]}，最多 10 个。',d=>{if(!Array.isArray(d.accounts)||d.accounts.length>10)throw new Error('账号搜索结果格式不正确。');return d.accounts;});
            const changes=[],used=new Set(),handles=new Set();
            for(const item of data){if(item.has_account!==true)continue;const identity=localizedPerson(item,getContext(),snapItems(state,'account')),name=identity.name,handle=text(item.handle,60).replace(/^@/,'');if(!name||!handle||/[\s<>]/.test(handle))continue;
                const characterId=identity.cardId;
                const old=snapItems(state,'account').find(a=>(characterId&&a.characterId===characterId)||sameNamedPerson(a,identity)||a.handle.toLowerCase()===handle.toLowerCase());
                if(old){if(old.name!==name||(!old.characterId&&characterId)||identity.aliases.some(alias=>!old.aliases?.includes(alias))){const next={...old,name,aliases:identity.aliases,characterId:old.characterId||characterId};state[app][old.id]=next;changes.push(setSnap(next));}continue;}
                if(used.has(name)||handles.has(handle.toLowerCase())||name===getContext().name1)continue;used.add(name);handles.add(handle.toLowerCase());
                const account=newRecord('account',{name,aliases:identity.aliases,handle,characterId,friend:item.invitation==='incoming'?'incoming':'none',identityKnown:false,blocked:false});state[app][account.id]=account;changes.push(setSnap(account));
            }
            await commit(changes);return {added:changes.length};
        });},
        invite(id){return run(async(state,current,request,commit)=>{
            const account=accountBy(state,id);if(account.blocked||account.friend==='friends')throw new Error('无需再次添加这个账号。');
            const known={...account,identityKnown:knownAtContact(state,account)};
            const data=await ask(state,known,request,current,'当前任务：'+appName+' 好友邀请。user 请求添加对方。根据角色决定，输出 {"status":"friends 或 pending 或 declined"}。',d=>{if(!['friends','pending','declined'].includes(d.status))throw new Error('好友邀请结果格式不正确。');return d;});
            await commit([setSnap({...known,friend:data.status})]);
        });},
        inviteMany(ids){return run(async(state,current,request,commit)=>{
            if(!Array.isArray(ids)||!ids.length)throw new Error('请先勾选要添加的人。');
            const selected=[...new Set(ids)].map(id=>accountBy(state,id));
            if(selected.some(a=>a.blocked||['friends','incoming'].includes(a.friend)))throw new Error('选择中有已处理或不可添加的账号，请重新选择。');
            const accounts=selected.map(a=>({...a,identityKnown:knownAtContact(state,a)}));
            const data=await ask(state,null,request,current,'当前任务：批量 '+appName+' 好友邀请。只处理下列已勾选账号，每人独立决定接受、等待或拒绝；不强制全部通过。各账号之间不能共享私人认知，identityKnown=false 时只知道公开网名，不得依据后台真人对应关系认出 user。账号资料：'+JSON.stringify(accounts.map(({id,name,handle,characterId,identityKnown})=>({id,name,handle,characterId,identityKnown})))+'\n只输出 {"results":[{"id":"给定账号ID","status":"friends 或 pending 或 declined"}]}。每个给定 ID 恰好一次，不增不漏。',d=>{
                if(!Array.isArray(d.results)||d.results.length!==accounts.length)throw new Error('好友邀请结果人数不匹配，本次未保存。');
                const expected=new Set(accounts.map(a=>a.id)),seen=new Set();
                for(const row of d.results){if(!row||!expected.has(row.id)||seen.has(row.id)||!['friends','pending','declined'].includes(row.status))throw new Error('好友邀请结果含未知、重复账号或无效状态，本次未保存。');seen.add(row.id);}
                return new Map(d.results.map(row=>[row.id,row.status]));
            });
            await commit(accounts.map(a=>setSnap({...a,friend:data.get(a.id)})));
            return {friends:accounts.filter(a=>data.get(a.id)==='friends').length,pending:accounts.filter(a=>data.get(a.id)==='pending').length,declined:accounts.filter(a=>data.get(a.id)==='declined').length};
        });},
        accept(id,accept){return run(async(state,_c,_r,commit)=>{const a=accountBy(state,id);if(a.blocked||a.friend!=='incoming')throw new Error('邀请已处理。');await commit([setSnap({...a,friend:accept?'friends':'declined',...(a.inboundRequest?{inboundRequest:accept?'accepted':'declined'}:{}),identityKnown:accept?knownAtContact(state,a):a.identityKnown})]);});},
        block(id,value){return run(async(state,_c,_r,commit)=>{const a=accountBy(state,id);const changes=[setSnap({...a,blocked:value})];for(const call of snapItems(state,'call').filter(c=>c.accountId===id&&c.status==='connected'))changes.push(setSnap({...call,status:'ended'}));await commit(changes);});},
        reveal(id){return run(async(state,_c,_r,commit)=>{const a=friendBy(state,id);await commit([setSnap({...a,identityKnown:true}),setSnap(newRecord('message',{accountId:id,role:'user',kind:'text',text:'我是 '+getContext().name1+'。',status:'sent',read:true}))]);});},
        queueMessage(id,kind,value){return run(async(state,_c,_r,commit)=>{
            friendBy(state,id);if(!mediaKinds.includes(kind))throw new Error('消息类型不可用。');
            const message=newRecord('message',{accountId:id,role:'user',kind,text:required(value,'消息内容'),status:'queued',read:true});
            await commit([setSnap(message)]);return message.id;
        });},
        flushMessages(id){return run(async(state,current,request,commit)=>{
            const a=friendBy(state,id),queued=snapItems(state,'message').filter(m=>m.accountId===id&&m.role==='user'&&m.status==='queued');
            if(!queued.length)throw new Error('请先填写消息。');
            const batchId=crypto.randomUUID(),batch=queued.map(m=>({...m,status:'pending',batchId,storyTime:exactStoryTime(getContext().chat)})),last=batch.at(-1);
            await commit(batch.map(setSnap));
            const fresh=await memory.read(),ticket=await memory.begin(fresh);
            try{await answerMessage(fresh.state,a,last,request,current,async changes=>{if(!current())throw new Error('聊天已变化。');await memory.commit(ticket,changes);});}
            catch(error){if(current())await memory.commit(ticket,batch.map(m=>setSnap({...m,status:'failed'})));throw error;}
        });},
        editMessage(id,value){return run(async(state,_c,_r,commit)=>{
            const m=state[app][id];if(m?.type!=='message'||m.role!=='assistant')throw new Error('只能修改对方的消息。');
            await commit([setSnap({...m,text:required(value,'消息内容')})]);
        });},
        rerollMessage(id){return run(async(state,current,request,commit)=>{
            const m=state[app][id];if(m?.type!=='message'||m.role!=='assistant')throw new Error('只能重新生成对方的消息。');
            const a=friendBy(state,m.accountId),thread=threadFor(state,a.id),before=thread.slice(0,thread.findIndex(x=>x.id===id));
            const result=await ask(state,a,request,current,'当前任务：仅重写选中的一条 '+appName+' 消息。只用它之前的聊天，不预知后续；简短自然，通常一句话。保持消息类型，不生成其他消息，不触发或改变转账。此前聊天：'+JSON.stringify(before.map(({role,kind,text})=>({role,kind,text})))+'\n被选中的消息：'+JSON.stringify({kind:m.kind,text:m.text})+'\n输出 {"text":"这条消息的新内容"}。',d=>({text:required(d.text,'回复内容',600)}));
            await commit([setSnap({...m,text:result.text})]);
        });},
        deleteMessage(id){return run(async(state,_c,_r,_commit,_revision,ticket)=>{
            if(state[app][id]?.type!=='message')throw new Error('这条消息已不存在。');
            await memory.eraseRecord(ticket,app,id);
        });},
        send(id,kind,value){return run(async(state,current,request,commit)=>{
            const a=friendBy(state,id);if(!mediaKinds.includes(kind))throw new Error('消息类型不可用。');
            const message=newRecord('message',{accountId:id,role:'user',kind,text:required(value,'消息内容'),status:'pending',read:true});
            await commit([setSnap(message)]);
            const fresh=await memory.read();const nextTicket=await memory.begin(fresh);
            try{await answerMessage(fresh.state,a,message,request,current,async changes=>{if(!current())throw new Error('聊天已变化。');await memory.commit(nextTicket,changes);});}
            catch(error){if(current())await memory.commit(nextTicket,[setSnap({...message,status:'failed'})]);throw error;}
        });},
        retryMessage(id){return run(async(state,current,request,commit)=>{const m=state[app][id];if(m?.type!=='message'||m.role!=='user'||!['failed','pending'].includes(m.status))throw new Error('此消息不需要重试。');const a=friendBy(state,m.accountId);const last=m.batchId?threadFor(state,a.id).filter(x=>x.role==='user'&&x.batchId===m.batchId).at(-1):m;await answerMessage(state,a,last,request,current,commit);});},
        markRead(id){return run(async(state,_c,_r,commit)=>{await commit(threadFor(state,id).filter(m=>m.role==='assistant'&&!m.read).map(m=>setSnap({...m,read:true})));});},
        call(id,mode,value='',callId=null){return run(async(state,current,request,commit)=>{
            const a=friendBy(state,id);if(!['voice','video'].includes(mode))throw new Error('通话类型不可用。');
            if(!callId&&snapItems(state,'call').some(c=>c.status==='connected'))throw new Error('请先挂断当前通话。');
            const old=callId?state[app][callId]:null;if(callId&&(old?.type!=='call'||old.accountId!==id||old.status!=='connected'))throw new Error('通话已结束。');
            const turns=old?[...old.turns,{role:'user',text:required(value,'通话内容')}]:[];
            const data=await ask(state,a,request,current,'当前任务：'+appName+' '+(mode==='voice'?'语音通话，只允许听觉内容。':'视频通话，可描述镜头内画面与声音，不写镜头外或内心。')+(old?'通话已接通，回应 user。':'user 拨出，决定接听或未接。')+'记录：'+JSON.stringify(turns)+'\n输出 {"status":"answered 或 no_answer","text":"对方回复","category":"可选A或B：日常闲聊为A，约定/持续事项为B"}。',d=>{if(!['answered','no_answer'].includes(d.status)||d.status==='answered'&&!text(d.text))throw new Error('通话回复格式不正确。');return d;});
            if(data.status==='answered')turns.push({role:'assistant',text:text(data.text)});
            const record={...(old||newRecord('call',{})),accountId:id,mode,status:data.status==='answered'?'connected':'no_answer',turns};
            const changes=[setSnap(record)];
            if(data.category)changes.push(...commReplyClassification(app,record.id,id,data.category,state));
            await commit(changes);
        });},
        hangup(id){return run(async(state,_c,_r,commit)=>{const call=state[app][id];if(call?.type==='call')await commit([setSnap({...call,status:'ended'})]);});},
        publish(kind,value){return run(async(state,_c,_r,commit)=>{if(!['image','video'].includes(kind))throw new Error('故事请选择照片或视频。');await commit([setSnap(newRecord('story',{author:'user',name:profile(state).alias,kind,text:required(value,'故事内容'),comments:[],liked:false}))]);});},
        refresh(tab){return run(async(state,current,request,commit,revision)=>{
            if(!['stories','spotlight','map'].includes(tab))throw new Error('页面不可刷新。');
            const refreshState=tab==='stories'?snapStoryRefreshState(state,revision):null;
            if(refreshState&&!refreshState.allowed)throw new Error('本回合已刷新好友故事；发布新故事后可查看好友的新互动。');
            const friends=snapItems(state,'account').filter(a=>a.friend==='friends'&&!a.blocked).map(a=>({id:a.id,name:a.name,handle:a.handle,identityKnown:knownAtContact(state,a)}));
            const reactionsOnly=refreshState?.refreshed===true;
            const pending=refreshState?.pending||[];
            const spec=tab==='stories'?(reactionsOnly?'本回合好友故事已刷新，只检查下列新发布的 user 故事的好友互动，items 必须为空数组，不再生成好友故事。':'只为给定好友生成已发布的照片/视频故事。每项 {accountId,kind:"image/video",text}。')+
                '\n同时按每位好友的关系、性格、当前处境以及是否有条件看到/回应，自行决定是否给下列故事点赞或简短回复；可以只有点赞，也可以无人互动，不要求每人回应，不为凑数互动。只允许列表中已添加且未拉黑的好友。各账号认知独立，identityKnown 为 false 时不能依据后台人设或私人剧情认出 user；不得把某人私下知道的事变成所有好友都知道，不虚构 user 发言。回复语言遵循当前预设的对白与翻译规则。'+
                '\n待检查的 user 故事（只可针对这些ID互动）：'+JSON.stringify(pending.map(({id,kind,text})=>({id,kind,text})))+publicationScenePrompt(getContext(),pending)+
                '\n输出 {"items":[],"reactions":[{"storyId":"给定故事ID","accountId":"好友ID","liked":true,"text":"回复或空字符串","category":"可选A或B：闲聊回应为A，约定或持续事项为B"}]}。同一好友对同一故事最多一项，无互动返回 reactions:[]。'
                :tab==='spotlight'?'生成陌生人/创作者公开短视频。每项 {name,text}，text 是视频画面、声音与字幕的文字描述。':'生成好友明确共享的位置或世界各地公开动态。每项 {accountId:"给定好友ID（公开动态省略accountId）",name,place,text,shared:true}；不得泄漏不分享位置的好友。';
            const data=await ask(state,null,request,current,'当前任务：'+appName+' '+tab+' 刷新。'+spec+'好友列表：'+JSON.stringify(friends)+'\n'+(tab==='stories'?'items 最多 5 条。':'输出 {"items": [...]}，最多 5 条。')+'不替 user 发布内容。',d=>{
                if(!Array.isArray(d.items)||d.items.length>5||reactionsOnly&&d.items.length)throw new Error('动态内容格式不正确。');
                if(tab!=='stories')return {items:d.items,reactions:[]};
                const reactions=d.reactions??(pending.length?null:[]);
                if(!Array.isArray(reactions)||reactions.length>friends.length*pending.length)throw new Error('故事互动格式不正确。');
                const seen=new Set();
                for(const r of reactions){
                    const key=JSON.stringify([r?.storyId,r?.accountId]);
                    if(!r||!pending.some(s=>s.id===r.storyId)||!friends.some(a=>a.id===r.accountId)||seen.has(key)||typeof r.liked!=='boolean'||typeof r.text!=='string'||r.text.length>2000||!r.liked&&!r.text.trim())throw new Error('故事互动包含无效好友、故事或重复内容。');
                    seen.add(key);
                }
                return {items:d.items,reactions:reactions.map(r=>({...r,category:smsCategory(r.category)}))};
            },tab==='stories'?friends.map(a=>state[app][a.id]):[]);
            const items=data.items;
            const changes=[];
            for(const item of items){const a=friends.find(a=>a.id===item.accountId);if(tab==='stories'&&!a)continue;if(tab==='map'&&(item.shared!==true||item.accountId&&!a))continue;
                const body=text(item.text);if(!body)continue;
                changes.push(setSnap(newRecord(tab==='stories'?'story':tab==='spotlight'?'clip':'location',{author:a?.id||'public',name:a?.name||text(item.name,100)||'创作者',kind:item.kind==='image'?'image':'video',text:body,place:text(item.place,200),comments:[],liked:false})));
            }
            if(refreshState){
                for(const story of pending){
                    const reactions=data.reactions.filter(r=>r.storyId===story.id);
                    const likes=[...new Set([...(story.friendLikes||[]),...reactions.filter(r=>r.liked).map(r=>r.accountId)])];
                    const comments=[...(story.comments||[]),...reactions.filter(r=>r.text.trim()).map(r=>({accountId:r.accountId,name:friends.find(a=>a.id===r.accountId).name,text:r.text.trim(),createdAt:Date.now()}))];
                    changes.push(setSnap({...story,reactionsChecked:true,reactionsCheckedAt:Date.now(),friendLikes:likes,comments}));
                    // Story replies are timing entries too; likes default to A locally.
                    for(const r of reactions)if(r.text.trim()&&r.category)
                        changes.push(...commReplyClassification(app,story.id+'#comment:'+r.accountId,r.accountId,r.category,state));
                }
                changes.push(setSnap({id:'storyRefresh',type:'story_refresh',revision:revision??'root'}));
            }
            await commit(changes);
        });},
        like(id){return run(async(state,_c,_r,commit)=>{const item=state[app][id];if(!['story','clip'].includes(item?.type))throw new Error('动态不存在。');await commit([setSnap({...item,liked:!item.liked,likedAt:Date.now()})]);});},
        comment(id,value){return run(async(state,current,request,commit)=>{const item=state[app][id];if(!['story','clip'].includes(item?.type))throw new Error('动态不存在。');const content=required(value,'评论');const a=state[app][item.author];
            if(a?.blocked)throw new Error('此账号已拉黑。');
            const reply=item.author==='user'?{text:''}:await ask(state,a?.type==='account'?a:null,request,current,publicationScenePrompt(getContext(),[item])+'当前任务：'+appName+' 动态评论。动态：'+JSON.stringify({name:item.name,text:item.text})+'；user 网名 '+JSON.stringify(profile(state).alias)+' 评论：'+JSON.stringify(content)+'。仅生成作者的简短回复或不回复，输出 {"text":"回复或空字符串"}。',d=>{if(typeof d?.text!=='string')throw modelProtocolError('phone_social_comment_reply',['text'],'动态评论回复字段不完整');return {text:text(d.text,1000)};});
            const comments=[...(item.comments||[]),{name:profile(state).alias,text:content,createdAt:Date.now()},...(reply.text?[{name:item.name,text:reply.text,createdAt:Date.now()+1}]:[])];await commit([setSnap({...item,comments})]);
        });},
        transfer(id,amount,currency,memo){return run(async(state,_c,_r,commit)=>{friendBy(state,id);const currentCurrency=walletCurrency(state);if(!currentCurrency)throw Error('请先在小榴莲建立账本。');if(currency&&currency!==currentCurrency)throw Error('请使用账本货币 '+currentCurrency+'。');const t=newRecord('transfer',{accountId:id,direction:'outgoing',status:'pending',amountMinor:snapAmount(amount,currentCurrency),currency:currentCurrency,memo:text(memo,300)});requireCash(state,t.amountMinor,t.currency);await commit([setSnap(t)]);return t.id;});},
        settle(id,accept=true){return run(async(state,current,request,commit)=>{
            const t=state[app][id];if(t?.type!=='transfer'||t.status!=='pending')throw new Error('这笔转账已处理。');const a=accept?friendBy(state,t.accountId):null;
            let status=accept?'accepted':'declined';
            if(accept&&walletCurrency(state)&&t.currency!==walletCurrency(state))throw Error('旧转账币种与当前账本不同，请取消并以当前币种重发。');
            if(t.direction==='outgoing'&&accept){requireCash(state,t.amountMinor,t.currency,t.id);const data=await ask(state,a,request,current,'当前任务：'+cashName+' 收款判断。user 转账 '+JSON.stringify({amount:majorAmount(t.amountMinor,t.currency),currency:t.currency,memo:t.memo})+'。决定是否收下，输出 {"status":"accepted 或 declined 或 pending"}。',d=>{if(!['accepted','declined','pending'].includes(d.status))throw new Error('收款结果格式不正确。');return d;});status=data.status;}
            const updated={...t,status};await commit([setSnap(updated),...(status==='accepted'?[ledger(updated)]:[])]);
        });},
    };
}
