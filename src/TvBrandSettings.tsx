import {useEffect,useState,type FormEvent} from 'react';
import {AudioLines,ImagePlus,Trash2} from 'lucide-react';
import {api} from './api';
import './tv-brand-settings.css';

const maxLogoBytes=320*1024;
const allowedTypes=['image/png','image/jpeg','image/webp'];

export function TvBrandSettings({roomId,roomName}:{roomId:string;roomName:string}){
  const [name,setName]=useState(roomName);
  const [logo,setLogo]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  useEffect(()=>{let active=true;setLoading(true);setError('');setMessage('');void api<{name:string;logo:string|null}>(`/api/rooms/${encodeURIComponent(roomId)}/tv/brand`).then(data=>{if(active){setName(data.name);setLogo(data.logo);}}).catch(e=>{if(active)setError((e as Error).message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[roomId]);
  async function pick(file?:File){
    if(!file)return;
    setError('');setMessage('');
    if(!allowedTypes.includes(file.type)||file.size>maxLogoBytes){setError('Pilih logo PNG, JPG, atau WebP, maksimal 320 KB.');return;}
    try{
      const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Logo tidak dapat dibaca.'));reader.readAsDataURL(file);});
      setLogo(data);
    }catch(e){setError((e as Error).message);}
  }
  async function save(event:FormEvent){event.preventDefault();setBusy(true);setError('');setMessage('');try{await api(`/api/rooms/${encodeURIComponent(roomId)}/tv/brand`,'PUT',{name:name.trim(),logo});setMessage('Identitas TV tersimpan. Layar TV aktif diperbarui otomatis.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <section className="room-admin-panel tv-brand-settings" aria-labelledby="tv-brand-title">
    <h3 id="tv-brand-title">Identitas layar TV</h3>
    <p>Nama dan logo ini hanya tampil di TV. Nama ruang di dashboard tetap sama.</p>
    <div className="tv-brand-preview" aria-label="Pratinjau header TV">
      <span className={`tv-brand-preview-mark ${logo?'has-image':''}`}>{logo?<img src={logo} alt="Pratinjau logo ruang"/>:<AudioLines size={23} aria-hidden="true"/>}</span>
      <span><strong>{name.trim()||roomName}</strong><small>Powered by Ruang Musik</small></span>
      <span className="tv-brand-preview-live">LIVE</span>
    </div>
    <form onSubmit={save}>
      <label htmlFor="tv-brand-name">Nama tampilan TV</label>
      <input id="tv-brand-name" value={name} maxLength={80} disabled={loading||busy} placeholder={roomName} onChange={event=>setName(event.target.value)}/>
      <small>Kosongkan untuk mengikuti nama ruang.</small>
      <label htmlFor="tv-brand-logo">Logo ruang</label>
      <input id="tv-brand-logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={loading||busy} onChange={event=>{void pick(event.target.files?.[0]);event.target.value='';}}/>
      <small>PNG, JPG, atau WebP · maksimal 320 KB. Logo persegi paling jelas.</small>
      {logo&&<button type="button" className="text-button danger-text" disabled={loading||busy} onClick={()=>{setLogo(null);setMessage('');}}><Trash2 size={15}/>Hapus logo</button>}
      {!logo&&<span className="tv-brand-empty"><ImagePlus size={16}/>Ikon bawaan digunakan bila logo kosong.</span>}
      <button className="secondary" disabled={loading||busy||name.trim().length===1} type="submit">{busy?'Menyimpan…':'Simpan tampilan TV'}</button>
    </form>
    {error&&<p className="danger-text" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  </section>;
}
