import {useState} from 'react';
import {Copy,MonitorPlay,RotateCcw,ShieldCheck} from 'lucide-react';
import {api} from './api';

export function TvLinkSettings({roomId}:{roomId:string}){
  const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  async function run(action:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <section className="room-admin-panel tv-link-settings" aria-labelledby="tv-link-title">
    <h3 id="tv-link-title"><MonitorPlay size={19} aria-hidden="true"/>Tampilan TV</h3>
    <p>URL TV hanya menampilkan lagu aktif dan antrean ruang ini. TV tidak memerlukan login dan tidak bisa memutar audio atau mengontrol player. Nama peminta tampil; nomor WhatsApp tidak.</p>
    <p>Siapa pun yang memegang URL dapat melihat tampilan ini. Jangan bagikan di ruang publik.</p>
    <button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const result=await api<{url:string}>(`/api/rooms/${encodeURIComponent(roomId)}/tv`,'POST',{});setUrl(result.url);setMessage('Tautan TV baru siap. Tautan lama otomatis dicabut.');})}><RotateCcw size={17} aria-hidden="true"/>Buat tautan TV</button>
    {url&&<div className="tv-link-result"><label htmlFor="room-tv-link">Tautan tampilan TV</label><input id="room-tv-link" value={url} readOnly onFocus={e=>e.currentTarget.select()}/><div><button className="secondary" disabled={busy} onClick={()=>void run(async()=>{await navigator.clipboard.writeText(url);setMessage('Tautan TV disalin.');})}><Copy size={16} aria-hidden="true"/>Salin tautan</button><a className="secondary" href={url} target="_blank" rel="noopener noreferrer">Buka tampilan TV</a></div></div>}
    <button className="text-button danger-text" disabled={busy} onClick={()=>{if(!window.confirm('Cabut tautan TV untuk ruang ini? Semua TV yang memakai tautan tersebut akan terputus.'))return;void run(async()=>{await api(`/api/rooms/${encodeURIComponent(roomId)}/tv`,'DELETE');setUrl('');setMessage('Tautan TV dicabut.');});}}><ShieldCheck size={16} aria-hidden="true"/>Cabut tautan TV</button>
    {error&&<p className="danger-text" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  </section>;
}
