import {useEffect,useState,type FormEvent} from 'react';
import {ArrowDown,ArrowUp,LoaderCircle,Plus,Search,Trash2} from 'lucide-react';
import {api} from './api';
import type {Track} from '../server/types';
import './autoplay-settings.css';

type Config={enabled:boolean;paused:boolean;shuffle:boolean;tracks:Track[]};
type Draft=Pick<Config,'enabled'|'shuffle'|'tracks'>;
const empty:Config={enabled:false,paused:false,shuffle:false,tracks:[]};
const key=(config:Draft)=>JSON.stringify({enabled:config.enabled,shuffle:config.shuffle,tracks:config.tracks.map(track=>track.uri)});
const trackUri=(input:string)=>{
  const match=input.trim().match(/^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/)([a-zA-Z0-9]{22})(?:[/?#].*)?$/i);
  return match ? `spotify:track:${match[1]}` : null;
};

export function AutoplaySettings({roomId,spotifyConnected}:{roomId:string;spotifyConnected:boolean}){
  const [draft,setDraft]=useState<Draft>(empty),[saved,setSaved]=useState<Draft>(empty),[paused,setPaused]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [query,setQuery]=useState(''),[results,setResults]=useState<Track[]>([]),[searching,setSearching]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const path=`/api/rooms/${encodeURIComponent(roomId)}/autoplay`;
  const dirty=key(draft)!==key(saved);

  useEffect(()=>{
    let active=true;
    setDraft(empty);setSaved(empty);setPaused(false);setLoading(true);setError('');setMessage('');setQuery('');setResults([]);
    void api<Config>(path,'GET',undefined,roomId).then(config=>{
      if(!active)return;
      const next={enabled:config.enabled,shuffle:config.shuffle,tracks:config.tracks||[]};
      setDraft(next);setSaved(next);setPaused(config.paused);
    }).catch(reason=>{if(active)setError((reason as Error).message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false};
  },[path,roomId]);

  useEffect(()=>{
    const q=query.trim();
    if(!spotifyConnected||q.length<2||/^(https?:|spotify:)/i.test(q)){setResults([]);setSearching(false);return;}
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      setSearching(true);
      void fetch(`/api/search?q=${encodeURIComponent(q)}`,{credentials:'same-origin',headers:{'X-Room-Id':roomId},signal:controller.signal})
        .then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error||'Pencarian gagal.');return data as {tracks:Track[]};})
        .then(data=>setResults(data.tracks||[]))
        .catch(reason=>{if(reason.name!=='AbortError')setError((reason as Error).message);})
        .finally(()=>{if(!controller.signal.aborted)setSearching(false);});
    },350);
    return()=>{clearTimeout(timer);controller.abort();};
  },[query,roomId,spotifyConnected]);

  function addTrack(track:Track){
    if(draft.tracks.length>=100){setError('Maksimal 100 lagu per ruang.');return;}
    setDraft(current=>({...current,tracks:[...current.tracks,track]}));setQuery('');setResults([]);setError('');setMessage('Simpan perubahan agar lagu masuk daftar musik otomatis.');
  }
  function addUrl(event:FormEvent){
    event.preventDefault();
    const uri=trackUri(query);
    if(!uri){setError('Gunakan URL atau URI track Spotify yang valid. Album dan playlist tidak didukung.');return;}
    addTrack({uri,title:'Lagu baru',artist:'Detail muncul setelah disimpan',album:'',image:'',durationMs:0,url:`https://open.spotify.com/track/${uri.split(':')[2]}`});
  }
  async function save(){
    if(draft.enabled&&!draft.tracks.length){setError('Tambahkan setidaknya satu lagu sebelum mengaktifkan musik otomatis.');return;}
    setBusy(true);setError('');setMessage('');
    try{
      const config=await api<Config>(path,'PUT',{enabled:draft.enabled,shuffle:draft.shuffle,tracks:draft.tracks.map(track=>track.uri)},roomId);
      const next={enabled:config.enabled,shuffle:config.shuffle,tracks:config.tracks||[]};
      setDraft(next);setSaved(next);setPaused(config.paused);setMessage('Pengaturan musik otomatis tersimpan.');
    }catch(reason){setError((reason as Error).message);}finally{setBusy(false);}
  }
  async function resume(){
    setBusy(true);setError('');setMessage('');
    try{await api(path+'/resume','POST',{},roomId);setPaused(false);setMessage('Musik otomatis dilanjutkan saat antrean request kosong.');}
    catch(reason){setError((reason as Error).message);}finally{setBusy(false);}
  }

  return <section className="room-admin-panel autoplay-settings" aria-labelledby="autoplay-heading">
    <h3 id="autoplay-heading">Musik otomatis</h3>
    <p>Saat tidak ada request, ruang memutar lagu dari daftar ini. Lagu otomatis yang sedang berjalan selesai dulu sebelum request berikutnya.</p>
    {loading?<p role="status">Memuat musik otomatis…</p>:<>
      <div className="autoplay-options">
        <label><input type="checkbox" checked={draft.enabled} onChange={event=>setDraft(current=>({...current,enabled:event.target.checked}))}/><span>Aktifkan musik otomatis</span></label>
        <label><input type="checkbox" checked={draft.shuffle} onChange={event=>setDraft(current=>({...current,shuffle:event.target.checked}))}/><span>Acak urutan lagu</span></label>
      </div>
      {paused&&<div className="autoplay-paused" role="status">Musik otomatis tertahan setelah /stop. <button type="button" className="secondary" onClick={()=>void resume()} disabled={busy||dirty||!draft.enabled}>{busy?<LoaderCircle size={15} className="spin"/>:null}Lanjutkan musik otomatis</button>{dirty&&<small>Simpan perubahan dahulu untuk melanjutkan.</small>}</div>}
      <form className="autoplay-search" onSubmit={addUrl}>
        <label htmlFor="autoplay-track-query">Cari lagu atau tempel URL track Spotify</label>
        <div><Search size={17} aria-hidden="true"/><input id="autoplay-track-query" type="search" value={query} onChange={event=>{setQuery(event.target.value);setError('');}} placeholder="Judul, artis, atau https://open.spotify.com/track/…" disabled={busy||!spotifyConnected} autoComplete="off"/><button className="secondary" type="submit" disabled={busy||!spotifyConnected||!trackUri(query)}><Plus size={15} aria-hidden="true"/>Tambah URL</button></div>
        {!spotifyConnected&&<small>Hubungkan Spotify Premium dahulu untuk mencari dan menyimpan lagu.</small>}
      </form>
      {searching&&<p role="status">Mencari lagu…</p>}
      {!!results.length&&<div className="autoplay-results" role="list" aria-label="Hasil pencarian lagu">{results.map(track=><div role="listitem" key={track.uri}><span><strong>{track.title}</strong><small>{track.artist}</small></span><button className="secondary" type="button" onClick={()=>addTrack(track)} disabled={busy||draft.tracks.length>=100} aria-label={`Tambah ${track.title} ke musik otomatis`}><Plus size={15} aria-hidden="true"/>Tambah</button></div>)}</div>}
      <div className="autoplay-track-heading"><strong>Daftar lagu</strong><span>{draft.tracks.length}/100</span></div>
      {draft.tracks.length?<ol className="autoplay-tracks">{draft.tracks.map((track,index)=><li key={`${track.uri}-${index}`}><span className="autoplay-track-number">{index+1}</span><span className="autoplay-track-name"><strong>{track.title}</strong><small>{track.artist}</small></span><div className="autoplay-track-actions"><button className="icon-button" type="button" aria-label={`Naikkan ${track.title}`} disabled={busy||index===0} onClick={()=>setDraft(current=>{const tracks=[...current.tracks];[tracks[index-1],tracks[index]]=[tracks[index],tracks[index-1]];return {...current,tracks};})}><ArrowUp size={16}/></button><button className="icon-button" type="button" aria-label={`Turunkan ${track.title}`} disabled={busy||index===draft.tracks.length-1} onClick={()=>setDraft(current=>{const tracks=[...current.tracks];[tracks[index],tracks[index+1]]=[tracks[index+1],tracks[index]];return {...current,tracks};})}><ArrowDown size={16}/></button><button className="icon-button" type="button" aria-label={`Hapus ${track.title}`} disabled={busy} onClick={()=>setDraft(current=>({...current,enabled:current.tracks.length===1?false:current.enabled,tracks:current.tracks.filter((_,i)=>i!==index)}))}><Trash2 size={16}/></button></div></li>)}</ol>:<p>Belum ada lagu. Cari track Spotify lalu tambahkan ke daftar.</p>}
      <div className="autoplay-actions"><button className="primary" type="button" onClick={()=>void save()} disabled={busy||!dirty||!spotifyConnected}>{busy?<LoaderCircle size={16} className="spin"/>:null}Simpan perubahan</button>{dirty&&<small>Perubahan belum tersimpan.</small>}</div>
    </>}
    {error&&<p className="danger-text" role="alert">{error}</p>}{message&&<p className="autoplay-feedback" role="status">{message}</p>}
  </section>;
}
