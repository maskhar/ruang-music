import {useEffect,useState} from 'react';
import {Copy,MonitorPlay,RotateCcw,ShieldCheck} from 'lucide-react';
import {api} from './api';

export function TvLinkSettings({roomId}:{roomId:string}){
  const [url,setUrl]=useState(''),[legacy,setLegacy]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const path=`/api/rooms/${encodeURIComponent(roomId)}/tv`;
  useEffect(()=>{let active=true;setUrl('');setLegacy(false);setError('');setMessage('');setLoading(true);
    void api<{url:string|null;legacy:boolean}>(path).then(result=>{if(active){setUrl(result.url||'');setLegacy(result.legacy);}}).catch(e=>{if(active)setError((e as Error).message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[path]);
  async function run(action:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function copyUrl(){
    try{await navigator.clipboard.writeText(url);setMessage('Tautan TV disalin.');}
    catch{
      const field=document.getElementById('room-tv-link') as HTMLInputElement|null;
      field?.select();
      if(field&&document.execCommand('copy'))setMessage('Tautan TV disalin.');
      else throw new Error('Tautan belum tersalin. Pilih URL lalu salin secara manual.');
    }
  }
  async function createNewUrl(){await run(async()=>{if(!window.confirm('Buat URL TV baru? URL lama akan dicabut dan TV yang membukanya akan terputus. Lanjutkan?'))return;const result=await api<{url:string}>(path+(legacy?'/rotate':''),'POST',{});setUrl(result.url);setLegacy(false);setMessage('URL TV baru dibuat. Salin URL setelah memeriksanya.');});}
  return <section className="room-admin-panel tv-link-settings" aria-labelledby="tv-link-title">
    <h3 id="tv-link-title"><MonitorPlay size={19} aria-hidden="true"/>Tampilan TV</h3>
    <p>URL TV hanya menampilkan lagu aktif dan antrean ruang ini. TV tidak memerlukan login dan tidak bisa memutar audio atau mengontrol player. Nama peminta tampil; nomor WhatsApp tidak.</p>
    <p>Siapa pun yang memegang URL dapat melihat tampilan ini. Jangan bagikan di ruang publik.</p>
    {loading?<p role="status">Memuat tautan TV…</p>:legacy?<div className="tv-link-restore"><p>URL lama belum dapat dibaca ulang. Buat URL baru untuk menggantinya. Setelah URL aktif, salin melalui tombol terpisah.</p><button className="secondary" type="button" disabled={busy} onClick={()=>void createNewUrl()}><RotateCcw size={16} aria-hidden="true"/>Buat URL Baru</button></div>:url?<><div className="tv-link-result"><label htmlFor="room-tv-link">Tautan tampilan TV</label><input id="room-tv-link" value={url} readOnly onFocus={e=>e.currentTarget.select()}/><div><button className="secondary" type="button" disabled={busy} onClick={()=>void run(copyUrl)}><Copy size={16} aria-hidden="true"/>Salin URL TV</button><a className="secondary" href={url} target="_blank" rel="noopener noreferrer">Buka tampilan TV</a></div></div><button className="secondary" type="button" disabled={busy} onClick={()=>void createNewUrl()}><RotateCcw size={16} aria-hidden="true"/>Buat URL Baru</button></>:<button className="secondary" type="button" disabled={busy} onClick={()=>void run(async()=>{const result=await api<{url:string}>(path,'POST',{});setUrl(result.url);setMessage('URL TV dibuat. Salin URL setelah memeriksanya.');})}><RotateCcw size={17} aria-hidden="true"/>Buat URL Baru</button>}
    {(url||legacy)&&<button className="text-button danger-text" type="button" disabled={busy||loading} onClick={()=>{if(!window.confirm('Cabut tautan TV untuk ruang ini? Semua TV yang memakai tautan tersebut akan terputus.'))return;void run(async()=>{await api(path,'DELETE');setUrl('');setLegacy(false);setMessage('Tautan TV dicabut.');});}}><ShieldCheck size={16} aria-hidden="true"/>Cabut tautan TV</button>}
    {error&&<p className="danger-text" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  </section>;
}
