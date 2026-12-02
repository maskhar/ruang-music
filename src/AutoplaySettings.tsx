import {useEffect,useState,type FormEvent} from 'react';
import {ArrowDown,ArrowUp,LoaderCircle,Plus,Search,Trash2} from 'lucide-react';
import {api} from './api';
import type {Track} from '../server/types';
import './autoplay-settings.css';

type Config={enabled:boolean;paused:boolean;shuffle:boolean;tracks:Track[]};
type Draft=Pick<Config,'enabled'|'shuffle'|'tracks'>;
type PlaylistPreview={name:string;tracks:Track[];total:number;truncated:boolean};
const empty:Config={enabled:false,paused:false,shuffle:false,tracks:[]};
const key=(config:Draft)=>JSON.stringify({enabled:config.enabled,shuffle:config.shuffle,tracks:config.tracks.map(track=>track.uri)});
const trackUri=(input:string)=>{
  const match=input.trim().match(/^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/)([a-zA-Z0-9]{22})(?:[/?#].*)?$/i);
  return match ? `spotify:track:${match[1]}` : null;
};

export function AutoplaySettings({roomId,spotifyConnected}:{roomId:string;spotifyConnected:boolean}){
  const [draft,setDraft]=useState<Draft>(empty),[saved,setSaved]=useState<Draft>(empty),[paused,setPaused]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [query,setQuery]=useState(''),[results,setResults]=useState<Track[]>([]),[searching,setSearching]=useState(false),[playlistUrl,setPlaylistUrl]=useState(''),[playlistPreview,setPlaylistPreview]=useState<PlaylistPreview|null>(null),[playlistLoading,setPlaylistLoading]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const path=`/api/rooms/${encodeURIComponent(roomId)}/autoplay`;
  const dirty=key(draft)!==key(saved);

  useEffect(()=>{
    let active=true;
    setDraft(empty);setSaved(empty);setPaused(false);setLoading(true);setError('');setMessage('');setQuery('');setResults([]);setPlaylistUrl('');setPlaylistPreview(null);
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
    if(!uri){setError('Gunakan URL atau URI track Spotify yang valid. Untuk playlist, gunakan bagian Impor playlist Spotify di bawah.');return;}
    addTrack({uri,title:'Lagu baru',artist:'Detail muncul setelah disimpan',album:'',image:'',durationMs:0,url:`https://open.spotify.com/track/${uri.split(':')[2]}`});
  }
  async function previewPlaylist(event:FormEvent){
    event.preventDefault();setPlaylistLoading(true);setError('');setMessage('');setPlaylistPreview(null);
    try{const preview=await api<PlaylistPreview>(path+'/playlist-preview','POST',{url:playlistUrl},roomId);setPlaylistPreview(preview);if(!preview.tracks.length)setMessage('Playlist terbaca, tetapi tidak ada track yang dapat diimpor.');}
    catch(reason){setError((reason as Error).message);}finally{setPlaylistLoading(false);}
  }
  function importPlaylist(){
    if(!playlistPreview)return;
    const known=new Set(draft.tracks.map(track=>track.uri));
    const unique=playlistPreview.tracks.filter(track=>!known.has(track.uri));
    const available=Math.max(0,100-draft.tracks.length);
    const added=unique.slice(0,available);
    setDraft(current=>({...current,tracks:[...current.tracks,...added]}));
    setMessage(added.length?`${added.length} lagu ditambahkan${unique.length>added.length?`; ${unique.length-added.length} tidak ditambahkan karena batas 100 lagu.`:''} Simpan perubahan untuk menerapkan.`:'Semua lagu playlist sudah ada di daftar.');
    setPlaylistPreview(null);setPlaylistUrl('');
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
    <div className="autoplay-intro">
      <div><span className="autoplay-kicker">MUSIK PENGISI</span><h3 id="autoplay-heading">Musik otomatis</h3></div>
      <p>Putar daftar lagu ini saat tidak ada request. Jika request masuk saat lagu otomatis berjalan, lagu itu diselesaikan dulu; request diputar setelahnya.</p>
    </div>
    {loading?<p role="status">Memuat musik otomatis…</p>:<>
      <div className="autoplay-options">
        <label className="autoplay-enable"><input type="checkbox" checked={draft.enabled} onChange={event=>setDraft(current=>({...current,enabled:event.target.checked}))}/><span><strong>Aktifkan musik otomatis</strong><small>{draft.enabled?'Musik pengisi akan diputar saat request kosong.':'Nonaktif · ruang menunggu request berikutnya.'}</small></span></label>
        <label className="autoplay-shuffle"><input type="checkbox" checked={draft.shuffle} onChange={event=>setDraft(current=>({...current,shuffle:event.target.checked}))}/><span><strong>Acak urutan</strong><small>{draft.shuffle?'Lagu dipilih secara acak.':'Lagu mengikuti urutan daftar.'}</small></span></label>
      </div>
      {paused&&<div className="autoplay-paused" role="status"><span><strong>Musik otomatis dijeda</strong><small>/stop menahan musik otomatis. Simpan perubahan dahulu jika ada perubahan yang belum disimpan.</small></span><button type="button" className="secondary" onClick={()=>void resume()} disabled={busy||dirty||!draft.enabled}>{busy?<LoaderCircle size={15} className="spin"/>:null}Lanjutkan</button></div>}
      <div className="autoplay-section-heading"><div><strong>1. Tambahkan lagu</strong><small>Cari judul atau tempel URL track Spotify; playlist dapat diimpor lewat bagian di bawah.</small></div></div>
      <form className="autoplay-search" onSubmit={addUrl}>
        <label htmlFor="autoplay-track-query">Lagu dan artis atau URL track</label>
        <div><Search size={17} aria-hidden="true"/><input id="autoplay-track-query" type="search" value={query} onChange={event=>{setQuery(event.target.value);setError('');}} placeholder="Contoh: Judul lagu — Nama artis" disabled={busy||!spotifyConnected} autoComplete="off"/><button className="secondary" type="submit" disabled={busy||!spotifyConnected||!trackUri(query)}><Plus size={15} aria-hidden="true"/>Tambah URL</button></div>
        {!spotifyConnected&&<small>Hubungkan Spotify Premium dahulu untuk mencari dan menyimpan lagu.</small>}
      </form>
      {searching&&<p role="status">Mencari lagu…</p>}
      {!!results.length&&<div className="autoplay-results" role="list" aria-label="Hasil pencarian lagu">{results.map(track=><div role="listitem" key={track.uri}><span><strong>{track.title}</strong><small>{track.artist}</small></span><button className="secondary" type="button" onClick={()=>addTrack(track)} disabled={busy||draft.tracks.length>=100} aria-label={`Tambah ${track.title} ke musik otomatis`}><Plus size={15} aria-hidden="true"/>Tambah</button></div>)}</div>}
      <details className="autoplay-playlist-import">
        <summary>Atau impor playlist Spotify</summary>
        <p>Playlist akan dibaca sebagai track, lalu ditambahkan ke draf daftar ini. Request publik tetap menerima satu lagu saja.</p>
        <form onSubmit={previewPlaylist}>
          <label htmlFor="autoplay-playlist-url">URL playlist Spotify</label>
          <div><input id="autoplay-playlist-url" type="url" value={playlistUrl} onChange={event=>{setPlaylistUrl(event.target.value);setPlaylistPreview(null);setError('');}} placeholder="https://open.spotify.com/playlist/…" disabled={busy||playlistLoading||!spotifyConnected}/><button className="secondary" type="submit" disabled={busy||playlistLoading||!spotifyConnected||!playlistUrl.trim()}>{playlistLoading?<LoaderCircle size={15} className="spin"/>:<Search size={15}/>}Pratinjau</button></div>
        </form>
        {!spotifyConnected&&<small>Hubungkan Spotify Premium untuk membaca playlist.</small>}
        {playlistPreview&&<div className="autoplay-playlist-preview" aria-live="polite"><div><strong>{playlistPreview.name}</strong><span>{playlistPreview.total} lagu{playlistPreview.truncated?' · pratinjau dibatasi maksimal 100 track':''}</span></div>{playlistPreview.tracks.length?<ol>{playlistPreview.tracks.slice(0,8).map((track,index)=><li key={`${track.uri}-${index}`}>{track.title} — {track.artist}</li>)}</ol>:<p>Tidak ada track yang dapat diimpor.</p>}<button className="secondary" type="button" onClick={importPlaylist} disabled={busy||!playlistPreview.tracks.length||draft.tracks.length>=100}>Tambah {playlistPreview.tracks.length} lagu ke daftar</button></div>}
      </details>
      <div className="autoplay-track-heading"><div><strong>2. Atur urutan lagu</strong><small>{draft.shuffle?'Mode acak aktif; posisi lagu tidak menentukan urutan putar.':'Mode berurutan; lagu diputar dari atas ke bawah.'}</small></div><span>{draft.tracks.length} dari 100 lagu</span></div>
      {draft.tracks.length?<ol className="autoplay-tracks">{draft.tracks.map((track,index)=><li key={`${track.uri}-${index}`}><span className="autoplay-track-number">{String(index+1).padStart(2,'0')}</span><span className="autoplay-track-name"><strong>{track.title}</strong><small>{track.artist}</small></span><div className="autoplay-track-actions"><button className="icon-button" type="button" aria-label={`Naikkan ${track.title}`} disabled={busy||index===0||draft.shuffle} onClick={()=>setDraft(current=>{const tracks=[...current.tracks];[tracks[index-1],tracks[index]]=[tracks[index],tracks[index-1]];return {...current,tracks};})}><ArrowUp size={16}/></button><button className="icon-button" type="button" aria-label={`Turunkan ${track.title}`} disabled={busy||index===draft.tracks.length-1||draft.shuffle} onClick={()=>setDraft(current=>{const tracks=[...current.tracks];[tracks[index],tracks[index+1]]=[tracks[index+1],tracks[index]];return {...current,tracks};})}><ArrowDown size={16}/></button><button className="icon-button" type="button" aria-label={`Hapus ${track.title}`} disabled={busy} onClick={()=>setDraft(current=>({...current,enabled:current.tracks.length===1?false:current.enabled,tracks:current.tracks.filter((_,i)=>i!==index)}))}><Trash2 size={16}/></button></div></li>)}</ol>:<div className="autoplay-empty"><strong>Daftar masih kosong</strong><span>Tambahkan track Spotify di atas. Musik otomatis belum bisa berjalan tanpa lagu di daftar.</span></div>}
      <div className="autoplay-actions"><span>{dirty?'Perubahan belum disimpan.':'Pengaturan tersimpan.'}</span><button className="primary" type="button" onClick={()=>void save()} disabled={busy||!dirty||!spotifyConnected}>{busy?<LoaderCircle size={16} className="spin"/>:null}Simpan pengaturan</button></div>
    </>}
    {error&&<p className="danger-text" role="alert">{error}</p>}{message&&<p className="autoplay-feedback" role="status">{message}</p>}
  </section>;
}
