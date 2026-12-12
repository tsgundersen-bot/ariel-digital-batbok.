'use strict';
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {defineJsonSecret}=require('firebase-functions/params');
const {createBridge,Failure}=require('./ariel-core.cjs');
const config=defineJsonSecret('ARIEL_DEVICE_CONFIG');
const bridge=createBridge({getConfig:()=>config.value()});
exports.arielDevices=onCall({region:'europe-west1',secrets:[config],cors:['https://tsgundersen-bot.github.io'],
  maxInstances:2,timeoutSeconds:35,memory:'256MiB'},async request=>{
  try{return await bridge(request.auth,request.data);}
  catch(e){
    if(e instanceof Failure)throw new HttpsError(e.code,e.message);
    throw new HttpsError('internal','Kunne ikke kontakte Ariels enheter.');
  }
});
