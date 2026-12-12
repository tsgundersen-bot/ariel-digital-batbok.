'use strict';
const {createHash, createHmac, randomUUID}=require('node:crypto');
const TUYA=new Set(['https://openapi.tuyaeu.com','https://openapi-weaz.tuyaeu.com']);
class Failure extends Error { constructor(code,message){super(message);this.code=code;} }
const fail=(code,message)=>{throw new Failure(code,message);};
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(x);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);

function createBridge({getConfig,fetcher=globalThis.fetch,now=Date.now,nonce=randomUUID}){
  const tokens=new Map();
  async function request(url,options,vendor){
    try{
      const r=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
      if(!r.ok)throw Error();
      return await r.json();
    }catch{fail('unavailable',vendor+' svarte ikke eller avviste forespørselen.');}
  }
  async function token(key,get){
    const memo=tokens.get(key);
    if(memo&&memo.exp>now()+60000)return memo.value;
    const {value,seconds}=await get();
    if(typeof value!=='string'||!value||!Number.isFinite(seconds)||seconds<=0)
      fail('unavailable','Kunne ikke fornye enhetstilgangen.');
    tokens.set(key,{value,exp:now()+seconds*1000});
    return value;
  }
  async function nest(n,alias,operation,payload){
    if(!object(n)||!validId(n.projectId)||!object(n.cameras))fail('failed-precondition','Kameratilgang er ikke satt opp.');
    if(!['port','starboard'].includes(alias))fail('invalid-argument','Ukjent kamera.');
    const id=n.cameras[alias];
    if(!validId(id))fail('failed-precondition','Dette kameraet er ikke koblet til.');
    if(!['clientId','clientSecret','refreshToken'].every(k=>typeof n[k]==='string'&&n[k]))
      fail('failed-precondition','Kameratilgang er ikke satt opp.');
    let command,params;
    if(operation==='camera.start'){
      if(typeof payload.offer!=='string'||payload.offer.length>24000||
        !payload.offer.startsWith('v=0\r\n')||!payload.offer.endsWith('\r\n')||
        [...payload.offer.matchAll(/^m=(audio|video|application) /gm)].map(m=>m[1]).join(',')!=='audio,video,application')
        fail('invalid-argument','Ugyldig forespørsel om livebilde.');
      command='GenerateWebRtcStream';params={offerSdp:payload.offer};
    }else{
      if(typeof payload.session!=='string'||!payload.session||payload.session.length>4096)
        fail('invalid-argument','Ugyldig kameraøkt.');
      command='StopWebRtcStream';params={mediaSessionId:payload.session};
    }
    const access=await token('nest:'+n.projectId,async()=>{
      const json=await request('https://oauth2.googleapis.com/token',{method:'POST',
        headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({client_id:n.clientId,client_secret:n.clientSecret,refresh_token:n.refreshToken,grant_type:'refresh_token'})},'Google');
      return {value:json.access_token,seconds:Number(json.expires_in)};
    });
    const json=await request('https://smartdevicemanagement.googleapis.com/v1/enterprises/'+n.projectId+'/devices/'+id+':executeCommand',
      {method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
      body:JSON.stringify({command:'sdm.devices.commands.CameraLiveStream.'+command,params})},'Google Nest');
    if(operation==='camera.stop')return {stopped:true};
    const v=json.results;
    if(typeof v?.answerSdp!=='string'||typeof v?.mediaSessionId!=='string'||!Number.isFinite(Date.parse(v.expiresAt)))
      fail('unavailable','Kameraet returnerte ikke en gyldig strøm.');
    return {answer:v.answerSdp,session:v.mediaSessionId,expiresAt:v.expiresAt};
  }
  async function tuya(t,operation,payload){
    if(!object(t)||!validId(t.deviceId)||!TUYA.has(t.origin)||!['clientId','clientSecret'].every(k=>typeof t[k]==='string'&&t[k]))
      fail('failed-precondition','Avfukteren er ikke koblet til.');
    if(operation==='dehumidifier.power'&&typeof payload.on!=='boolean')
      fail('invalid-argument','Velg av eller på.');
    const send=async(method,path,auth,body)=>{
      const bodyText=body===undefined?'':JSON.stringify(body);
      const hash=createHash('sha256').update(bodyText).digest('hex');
      const stamp=String(now()),n=nonce();
      const signed=t.clientId+(auth||'')+stamp+n+[method,hash,'',path].join('\n');
      const headers={client_id:t.clientId,sign:createHmac('sha256',t.clientSecret).update(signed).digest('hex').toUpperCase(),
        sign_method:'HMAC-SHA256',t:stamp,nonce:n};
      if(auth)headers.access_token=auth;
      if(bodyText)headers['Content-Type']='application/json';
      const json=await request(t.origin+path,{method,headers,body:bodyText||undefined},'Tuya');
      if(json.success!==true)fail('unavailable','Tuya avviste forespørselen. Sjekk tilgang og at enheten er på nett.');
      return json;
    };
    const access=await token('tuya:'+t.origin+':'+t.clientId,async()=>{
      const {result}=await send('GET','/v1.0/token?grant_type=1');
      return {value:result?.access_token,seconds:Number(result?.expire_time)};
    });
    const base='/v1.0/iot-03/devices/'+t.deviceId;
    if(operation==='dehumidifier.power'){
      if(t.allowPower!==true||!validId(t.powerCode))fail('failed-precondition','Av/på er ikke bekreftet for denne modellen.');
      const {result}=await send('POST',base+'/commands',access,{commands:[{code:t.powerCode,value:payload.on}]});
      if(result!==true)fail('unavailable','Tuya bekreftet ikke kommandoen.');
      return {accepted:true};
    }
    const json=await send('GET',base+'/status',access);
    if(!Array.isArray(json.result))fail('unavailable','Avfukteren returnerte ingen status.');
    const read=k=>validId(k)?json.result.find(x=>x.code===k)?.value:null;
    const on=read(t.powerCode), raw=read(t.humidityCode);
    const scale=Number.isInteger(t.humidityScale)&&t.humidityScale>=0&&t.humidityScale<=3?t.humidityScale:0;
    const humidity=typeof raw==='number'?raw/(10**scale):null;
    return {on:typeof on==='boolean'?on:null,humidity:humidity!==null&&humidity>=0&&humidity<=100?humidity:null,
      canSetPower:t.allowPower===true&&validId(t.powerCode),
      providerStatusAt:Number.isFinite(json.t)?new Date(json.t).toISOString():null};
  }
  return async function run(auth,payload){
    if(!auth?.uid)fail('unauthenticated','Logg inn med Google for å åpne enhetene.');
    const config=await getConfig();
    if(!object(config)||typeof config.ownerUid!=='string'||config.ownerUid!==auth.uid)
      fail('permission-denied','Denne kontoen har ikke tilgang til Ariels enheter.');
    if(!object(payload))fail('invalid-argument','Ugyldig forespørsel.');
    switch(payload.action){
      case 'capabilities':
        return {cameras:['port','starboard'].filter(k=>validId(config.nest?.cameras?.[k])),
          dehumidifier:validId(config.tuya?.deviceId)};
      case 'camera.start':
      case 'camera.stop': return nest(config.nest,payload.camera,payload.action,payload);
      case 'dehumidifier.status':
      case 'dehumidifier.power': return tuya(config.tuya,payload.action,payload);
      default: return fail('invalid-argument','Ukjent handling.');
    }
  };
}
module.exports={createBridge,Failure};
