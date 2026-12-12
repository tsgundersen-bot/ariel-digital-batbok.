function waitForIce(pc){
  if(pc.iceGatheringState==='complete')return Promise.resolve();
  return new Promise(resolve=>{
    const change=()=>{if(pc.iceGatheringState==='complete')done();};
    const timer=setTimeout(done,2500);
    function done(){clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);resolve();}
    pc.addEventListener('icegatheringstatechange',change);change();
  });
}
export function setupDevices(auth,invoke,observeAuth){
  const $=id=>document.getElementById(id);
  const page=$('ariel-devices'),message=$('devices-message'),video=$('devices-video');
  const refresh=$('devices-refresh'),stop=$('devices-stop'),actions=$('devices-actions');
  const cameraButtons=[...page.querySelectorAll('[data-camera]')];
  const controlButtons=[...page.querySelectorAll('[data-device-power]')];
  let current=null,activeUid=null,revision=0;
  const show=text=>{message.textContent=text;};
  const call=body=>invoke(body).then(r=>r.data);
  function stopStream(report,remote=true){
    const s=current;current=null;
    if(s){clearTimeout(s.timer);s.pc.close();if(remote&&s.session&&auth.currentUser?.uid===s.uid)
      void call({action:'camera.stop',camera:s.camera,session:s.session}).catch(()=>{});}
    video.srcObject=null;video.hidden=true;stop.hidden=true;
    if(report)show(report);
  }
  function describe(e){
    const code=e?.code;
    if(code==='functions/permission-denied')return 'Denne Google-kontoen har ikke tilgang til Ariels enheter.';
    if(code==='functions/failed-precondition')return 'Enheten eller funksjonen er ikke ferdig konfigurert.';
    return 'Kunne ikke kontakte enheten. Sjekk nett og prøv igjen.';
  }
  function reset(){
    actions.hidden=true;cameraButtons.forEach(b=>{b.hidden=true;});
    $('devices-humidity').hidden=true;controlButtons.forEach(b=>{b.disabled=true;});
  }
  async function status(){
    if(!auth.currentUser)return;
    const req=++revision;
    refresh.disabled=true;reset();
    show('Henter tilkoblinger …');
    try{
      const data=await call({action:'capabilities'});
      if(req!==revision)return;
      cameraButtons.forEach(b=>{b.hidden=!data.cameras.includes(b.dataset.camera);});
      actions.hidden=data.cameras.length===0&&!data.dehumidifier;
      show(actions.hidden?'Ingen enheter er koblet til ennå.':'Velg et kamera for å se live.');
      if(!data.dehumidifier)return;
      const target=$('devices-humidity');target.hidden=false;target.textContent='Henter status for avfukter …';
      let d;
      try{d=await call({action:'dehumidifier.status'});}
      catch(e){if(req===revision)target.textContent='Avfukter: '+describe(e);return;}
      if(req!==revision)return;
      target.textContent='Sist rapportert: '+(d.humidity===null?'fuktighet ikke tilgjengelig':d.humidity+' % luftfuktighet')+
        ' · '+(d.on===null?'drift ikke tilgjengelig':d.on?'på':'av')+
        '. Dette er ikke en bekreftelse på at avfukteren er tilkoblet nå.';
      controlButtons.forEach(b=>{b.disabled=!d.canSetPower;});
    }catch(e){if(req===revision)show(describe(e));}
    finally{if(req===revision)refresh.disabled=false;}
  }
  refresh.onclick=status;
  for(const b of controlButtons)b.onclick=async()=>{
    const on=b.dataset.devicePower==='on';
    if(!auth.currentUser||!window.confirm((on?'Slå på':'Slå av')+' avfukteren på Ariel?'))return;
    const uid=auth.currentUser.uid;
    controlButtons.forEach(x=>{x.disabled=true;});
    try{
      await call({action:'dehumidifier.power',on});
      if(auth.currentUser?.uid!==uid)return;
      await status();
      if(auth.currentUser?.uid===uid)show('Kommandoen er mottatt. Sjekk avfukterens rapporterte status under.');
    }catch(e){if(auth.currentUser?.uid===uid)show(describe(e));}
  };
  for(const b of cameraButtons)b.onclick=async()=>{
    const uid=auth.currentUser?.uid;
    if(!uid||!globalThis.RTCPeerConnection)return show('Livebilde krever innlogging og en nettleser med WebRTC.');
    stopStream();
    const camera=b.dataset.camera;
    const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    const s={pc,camera,uid};current=s;stop.hidden=false;
    const stream=new MediaStream();
    pc.ontrack=e=>{if(current!==s)return;stream.addTrack(e.track);if(e.track.kind==='video'){video.srcObject=stream;video.hidden=false;show('Livebilde');void video.play().catch(()=>{});}};
    pc.onconnectionstatechange=()=>{if(current===s&&pc.connectionState==='failed')stopStream('Klarte ikke å koble til kameraet.');};
    show('Starter livebilde …');
    try{
      pc.addTransceiver('audio',{direction:'recvonly'});
      pc.addTransceiver('video',{direction:'recvonly'});
      pc.createDataChannel('dataSendChannel');
      await pc.setLocalDescription(await pc.createOffer());
      await waitForIce(pc);
      if(current!==s)return;
      const d=await call({action:'camera.start',camera,offer:pc.localDescription.sdp});
      if(current!==s){if(auth.currentUser?.uid===uid)void call({action:'camera.stop',camera,session:d.session}).catch(()=>{});return;}
      s.session=d.session;
      await pc.setRemoteDescription({type:'answer',sdp:d.answer});
      if(current===s)s.timer=setTimeout(()=>stopStream('Livebildet er avsluttet. Trykk for å starte på nytt.'),
        Math.max(0,Math.min(300000,Date.parse(d.expiresAt)-Date.now())));
    }catch(e){if(current===s)stopStream(describe(e));}
  };
  stop.onclick=()=>stopStream('Livebildet er avsluttet.');
  const out=document.getElementById('googlelogout');
  out?.addEventListener('click',()=>stopStream(),{capture:true});
  new MutationObserver(()=>{if(page.hidden)stopStream();}).observe(page,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopStream('Livebildet er avsluttet.');});
  window.addEventListener('pagehide',()=>stopStream(undefined,false));
  observeAuth(auth,user=>{
    const uid=user?.uid||null;if(uid!==activeUid)stopStream(undefined,false);
    ++revision;activeUid=uid;reset();refresh.disabled=!uid;
    show(uid?'Trykk Oppdater for å hente status.':'Logg inn med Google under Innstillinger. Bare eierkontoen får tilgang.');
  });
}
