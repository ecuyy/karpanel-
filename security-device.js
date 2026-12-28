'use strict';
const device=req=>{
 const ua=String(req.headers['user-agent']||'').slice(0,400);
 const name=/OPR/.test(ua)?'Opera':/Edg/.test(ua)?'Edge':/Firefox/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'Tarayıcı';
 const os=/Android/.test(ua)?'Android':/iPad|iPhone/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Macintosh/.test(ua)?'Mac':/Linux/.test(ua)?'Linux':'';
 return [name,os].filter(Boolean).join(' · ');
};
module.exports={device};
