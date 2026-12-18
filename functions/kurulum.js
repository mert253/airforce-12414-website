import { adminClient } from '../server/lib/supabase.js';

const site = 'https://team12414.com';
const expires = Date.parse('2026-12-20T21:00:00Z');
const target = '88ddeef3e382327ced4cac8bbac31678b2c8f2ec83f789be535b3242cd80e137';
const headers = {'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'};

export async function onRequest({request,env}) {
  const url = new URL(request.url);
  if (url.origin !== site || Date.now() >= expires || !env.SUPABASE_SECRET_KEY)
    return new Response('Kurulum kapalı.', {status:410,headers});
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== site || request.headers.get('Content-Type') !== 'application/json' || Number(request.headers.get('Content-Length')) > 512)
      return new Response(null,{status:403,headers});
    const body = await request.json().catch(()=>null);
    const email = String(body?.email || '').trim().toLowerCase();
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email));
    const hex = Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    if(hex !== target) return new Response('Bu adres için kurulum kapalı.',{status:403,headers});
    const client = adminClient(env);
    const key = env.SUPABASE_SECRET_KEY.trim();
    const fail = (reason)=>new Response('Kurulum denetimi: '+reason,{status:503,headers});
    if(!/^sb_secret_[A-Za-z0-9_-]+$/.test(key) && !key.startsWith('eyJ'))return fail('sunucu anahtarı biçimi geçersiz');
    const upstream=await fetch(env.SUPABASE_URL+'/rest/v1/member_grants?select=member_id&grant=eq.admin&limit=1',{headers:{apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})}}).catch(()=>null);
    if(!upstream)return fail('bağlantı kurulamadı');
    if(!upstream.ok)return fail('veritabanı HTTP '+upstream.status);
    const data=await upstream.json();
    if(!Array.isArray(data) || data.length) return new Response('Kurulum kapalı.',{status:409,headers});
    const result = await client.auth.admin.inviteUserByEmail(email,{redirectTo:site+'/kurulum'});
    if(result.error) {
      const code = String(result.error.code || result.error.status).replace(/[^a-z0-9_]/gi,'').slice(0,60);
      return new Response('Davet gönderilemedi ('+code+').',{status:400,headers});
    }
    return new Response('Davet gönderildi. E-postandaki bağlantıyı aç.',{headers});
  }
  if(request.method !== 'GET') return new Response(null,{status:405,headers});
  const nonce = crypto.randomUUID();
  const auth = 'https://gkfhzhxmqazqdqobglhd.supabase.co';
  return new Response(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hesap kurulumu | AIR FORCE</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{background:#091527;color:#f5f6fb;font:16px/1.5 system-ui;margin:0}main{max-width:440px;margin:12vh auto;padding:26px}strong,a{color:#edcd88}input,button{display:block;width:100%;font:inherit;padding:12px;border-radius:6px;border:0;margin:6px 0 18px}button{background:#edcd88;color:#091527;font-weight:bold;cursor:pointer}button:disabled{opacity:.6}h1{line-height:1.2}</style>
<main><strong>A.I.R FORCE · 12414</strong><h1>Hesap kurulumu</h1>
<form id="invite" hidden><label>Takım e-postan<input type="email" name="email" autocomplete="email" maxlength="120" required></label><button>Davet gönder</button></form>
<form id="password" hidden><label>Yeni şifre (en az 12 karakter)<input name="pw" type="password" autocomplete="new-password" minlength="12" maxlength="72" required></label><label>Şifreyi tekrarla<input name="repeat" type="password" autocomplete="new-password" required></label><button>Şifremi kaydet</button></form>
<p id="note" role="status"></p><a href="/panel/">Üye girişine dön</a></main>
<script nonce="${nonce}">
const params=new URLSearchParams(location.hash.slice(1));
history.replaceState(null,'','/kurulum');
const token=params.get('access_token');
const note=document.getElementById('note');
const form=document.getElementById(token?'password':'invite');
if(params.has('error')) note.textContent='Bağlantı geçersiz veya süresi dolmuş.';
else form.hidden=false;
form.onsubmit=async e=>{
 e.preventDefault();
 const fields=new FormData(form);
 const button=form.querySelector('button');
 button.disabled=true;
 try {
  if(!token){
   const r=await fetch('/kurulum',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:fields.get('email')})});
   note.textContent=await r.text();
   if(r.ok)form.hidden=true;
   return;
  }
  if(fields.get('pw')!==fields.get('repeat')){note.textContent='Şifreler eşleşmiyor.';return}
  const r=await fetch('${auth}/auth/v1/user',{method:'PUT',headers:{'Content-Type':'application/json',apikey:${JSON.stringify(env.SUPABASE_PUBLISHABLE_KEY)},Authorization:'Bearer '+token},body:JSON.stringify({password:fields.get('pw')})});
  if(!r.ok){note.textContent='Şifre kaydedilemedi. Bağlantıyı ve şifre koşullarını kontrol et.';return}
  form.reset();form.hidden=true;
  note.textContent='Şifren kaydedildi. Üyelik etkinleştirilince giriş yapabilirsin.';
 }catch{note.textContent='Bağlantı kurulamadı. Tekrar dene.'}finally{button.disabled=false}
};
</script></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self' ${auth}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`}});
}
