'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash,createHmac}=require('node:crypto');
const {createBridge}=require('./ariel-core.cjs');
const AUTH={uid:'owner'};
const OFFER='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 102\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const TIME=1797000000000;
function fixture(overrides={}){
  const hits=[];
  const config={ownerUid:'owner',nest:{projectId:'test-project',clientId:'g',clientSecret:'gsecret',refreshToken:'grefr',
    cameras:{port:'p-id',starboard:'s-id'}},
    tuya:{origin:'https://openapi.tuyaeu.com',clientId:'t',clientSecret:'tsecret',deviceId:'device-test',
      powerCode:'switch',humidityCode:'rh_reading',humidityScale:1,allowPower:true},...overrides};
  const run=createBridge({getConfig:()=>config,now:()=>TIME,nonce:()=>'nonce-test',fetcher:async(url,req)=>{
    hits.push({url,req});let j={};
    if(url.endsWith('oauth2.googleapis.com/token'))j={access_token:'g-access',expires_in:3600};
    else if(url.endsWith(':executeCommand'))j={results:{answerSdp:'answer',mediaSessionId:'session',expiresAt:'2026-12-12T12:00:00Z'}};
    else if(url.includes('/token?'))j={success:true,result:{access_token:'t-access',expire_time:3600}};
    else if(url.endsWith('/status'))j={success:true,t:TIME,result:[{code:'rh_reading',value:583},{code:'switch',value:false}]};
    else if(url.endsWith('/commands'))j={success:true,result:true};
    return {ok:true,json:async()=>j};
  }});
  return {run,hits,config};
}
test('unauthenticated and nonowner requests never reach vendors',async()=>{
  const {run,hits}=fixture();
  await assert.rejects(run(null,{action:'capabilities'}),{code:'unauthenticated'});
  await assert.rejects(run({uid:'other'},{action:'camera.start',camera:'port',offer:OFFER}),{code:'permission-denied'});
  assert.equal(hits.length,0);
});
test('owner sees aliases only; rejects arbitrary device and malformed SDP',async()=>{
  const {run,hits}=fixture();
  assert.deepEqual(await run(AUTH,{action:'capabilities'}),{cameras:['port','starboard'],dehumidifier:true});
  await assert.rejects(run(AUTH,{action:'camera.start',camera:'unknown',offer:OFFER}),{code:'invalid-argument'});
  await assert.rejects(run(AUTH,{action:'camera.start',camera:'port',offer:'bad'}),{code:'invalid-argument'});
  assert.equal(hits.length,0);
});
test('Nest start and stop use the allowlisted camera and cached token',async()=>{
  const {run,hits}=fixture();
  assert.equal((await run(AUTH,{action:'camera.start',camera:'port',offer:OFFER})).answer,'answer');
  assert.match(hits[1].url,/p-id:executeCommand$/);
  assert.equal(hits[1].req.headers.Authorization,'Bearer g-access');
  assert.equal(JSON.parse(hits[1].req.body).params.offerSdp,OFFER);
  await run(AUTH,{action:'camera.stop',camera:'port',session:'session'});
  assert.equal(hits.length,3);
  assert.equal(JSON.parse(hits[2].req.body).params.mediaSessionId,'session');
});
test('Tuya status scales reading and power control uses only configured code',async()=>{
  const {run,hits}=fixture();
  const v=await run(AUTH,{action:'dehumidifier.status'});
  assert.equal(v.humidity,58.3);assert.equal(v.on,false);assert.equal(v.canSetPower,true);
  await run(AUTH,{action:'dehumidifier.power',on:true,code:'ignored',deviceId:'ignored'});
  assert.equal(hits.length,3);
  const {url,req}=hits[2];
  assert.equal(new URL(url).pathname,'/v1.0/iot-03/devices/device-test/commands');
  assert.deepEqual(JSON.parse(req.body),{commands:[{code:'switch',value:true}]});
  const hash=createHash('sha256').update(req.body).digest('hex');
  const expected=createHmac('sha256','tsecret').update('tt-access'+TIME+'nonce-testPOST\n'+hash+'\n\n'+new URL(url).pathname).digest('hex').toUpperCase();
  assert.equal(req.headers.sign,expected);
});
test('does not send controls before mapping is verified',async()=>{
  const {run,hits,config}=fixture();
  config.tuya.allowPower=false;
  await assert.rejects(run(AUTH,{action:'dehumidifier.power',on:'yes'}),{code:'invalid-argument'});
  await assert.rejects(run(AUTH,{action:'dehumidifier.power',on:true}),{code:'failed-precondition'});
  assert.equal(hits.filter(x=>x.req.method==='POST').length,0);
});
