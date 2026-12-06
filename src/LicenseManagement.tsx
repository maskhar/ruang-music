import {Fragment,useCallback,useEffect,useState,type FormEvent} from 'react';
import {CalendarDays,Disc3,LoaderCircle,Save,ShieldCheck} from 'lucide-react';
import {api} from './api';
import './license-management.css';

type Status='draft'|'submitted'|'issued';
type Provisioning={status:Status;cafeName:string;cafeAddress:string;licenseReference:string;submittedAt:number|null;issuedAt:number|null;licenseExpiresAt:number|null;subscriptionExpiresAt:number|null;spotifyTrialExpiresAt:number|null;spotifyPremiumExpiresAt:number|null;updatedAt:number|null};
type Room={roomId:string;roomName:string;ownerName:string;spotifyConnected:boolean;document:{fileName:string;updatedAt:number}|null;provisioning:Provisioning};
const blank=():Provisioning=>({status:'draft',cafeName:'',cafeAddress:'',licenseReference:'',submittedAt:null,issuedAt:null,licenseExpiresAt:null,subscriptionExpiresAt:null,spotifyTrialExpiresAt:null,spotifyPremiumExpiresAt:null,updatedAt:null});
const dateValue=(value:number|null)=>value?new Date(value).toISOString().slice(0,10):'';
const dateStamp=(value:string)=>value?Date.parse(`${value}T00:00:00.000Z`):null;
const displayDate=(value:number|null)=>value?new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeZone:'Asia/Jakarta'}).format(value):'Belum diatur';
const label:Record<Status,string>={draft:'Belum diajukan',submitted:'Dalam pengajuan',issued:'Lisensi terbit'};

export function LicenseManagement(){
  const [rooms,setRooms]=useState<Room[]>([]),[drafts,setDrafts]=useState<Record<string,Provisioning>>({}),[expanded,setExpanded]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [mobile,setMobile]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(max-width:700px)').matches);
  useEffect(()=>{const query=window.matchMedia('(max-width:700px)'),sync=()=>setMobile(query.matches);query.addEventListener('change',sync);return()=>query.removeEventListener('change',sync);},[]);
  const refresh=useCallback(async()=>{const data=await api<{rooms:Room[]}>('/api/admin/provisioning');setRooms(data.rooms);setDrafts(Object.fromEntries(data.rooms.map(room=>[room.roomId,{...room.provisioning}])));},[]);
  useEffect(()=>{void refresh().catch(reason=>setError((reason as Error).message)).finally(()=>setLoading(false));},[refresh]);
  function update(roomId:string,key:keyof Provisioning,value:string){setDrafts(current=>{const item=current[roomId]||blank();const dateKeys:Array<keyof Provisioning>=['submittedAt','issuedAt','licenseExpiresAt','subscriptionExpiresAt','spotifyTrialExpiresAt','spotifyPremiumExpiresAt'];return {...current,[roomId]:{...item,[key]:dateKeys.includes(key)?dateStamp(value):value}};});}
  async function save(event:FormEvent,roomId:string){event.preventDefault();setBusy(roomId);setError('');setNotice('');try{const {updatedAt,...payload}=drafts[roomId];void updatedAt;await api(`/api/admin/provisioning/${encodeURIComponent(roomId)}`,'PUT',payload);await refresh();setNotice(`Data lisensi ${rooms.find(room=>room.roomId===roomId)?.roomName||'ruang'} disimpan.`);}catch(reason){setError((reason as Error).message);}finally{setBusy('');}}
  async function uploadDocument(roomId:string,file?:File){if(!file)return;if(file.type!=='application/pdf'||file.size>10*1024*1024){setError('Pilih PDF maksimal 10 MB.');return;}setBusy(roomId);setError('');try{const response=await fetch(`/api/admin/provisioning/${encodeURIComponent(roomId)}/document`,{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/pdf','X-File-Name':encodeURIComponent(file.name)},body:file});const result=await response.json();if(!response.ok)throw new Error(result.error||'Unggah gagal.');await refresh();setNotice('Dokumen izin tersimpan privat dan terenkripsi.');}catch(reason){setError((reason as Error).message);}finally{setBusy('');}}
  async function deleteDocument(roomId:string){setBusy(roomId);setError('');try{await api(`/api/admin/provisioning/${encodeURIComponent(roomId)}/document`,'DELETE');await refresh();setNotice('Dokumen izin dihapus.');}catch(reason){setError((reason as Error).message);}finally{setBusy('');}}
  function editor(room:Room,item:Provisioning){return <form className="license-editor" onSubmit={event=>void save(event,room.roomId)}>
    <div className="license-editor-title"><div><strong>Data {room.roomName}</strong><small>Isikan status dan tanggal sesuai bukti aktual.</small></div><span><CalendarDays size={14}/>1 ruang = 1 lokasi</span></div>
    <div className="license-form-grid">
      <label>Nama kafe / usaha<input required maxLength={100} value={item.cafeName} onChange={e=>update(room.roomId,'cafeName',e.target.value)}/></label>
      <label>Alamat lokasi<input required maxLength={240} value={item.cafeAddress} onChange={e=>update(room.roomId,'cafeAddress',e.target.value)}/></label>
      <label>Status pengajuan<select value={item.status} onChange={e=>update(room.roomId,'status',e.target.value)}><option value="draft">Belum diajukan</option><option value="submitted">Dalam pengajuan</option><option value="issued">Lisensi terbit</option></select></label>
      <label>Nomor referensi lisensi<input maxLength={100} value={item.licenseReference} onChange={e=>update(room.roomId,'licenseReference',e.target.value)} placeholder="Diisi setelah dokumen diterbitkan"/></label>
      <label>Tanggal diajukan<input type="date" value={dateValue(item.submittedAt)} onChange={e=>update(room.roomId,'submittedAt',e.target.value)}/></label>
      <label>Tanggal lisensi terbit<input type="date" value={dateValue(item.issuedAt)} onChange={e=>update(room.roomId,'issuedAt',e.target.value)}/></label>
      <label>Lisensi berlaku sampai<input type="date" value={dateValue(item.licenseExpiresAt)} onChange={e=>update(room.roomId,'licenseExpiresAt',e.target.value)}/></label>
      <label>Langganan berlaku sampai<input type="date" value={dateValue(item.subscriptionExpiresAt)} onChange={e=>update(room.roomId,'subscriptionExpiresAt',e.target.value)}/></label>
      <label>Spotify trial sampai<input type="date" value={dateValue(item.spotifyTrialExpiresAt)} onChange={e=>update(room.roomId,'spotifyTrialExpiresAt',e.target.value)}/></label>
      <label>Spotify Premium sampai<input type="date" value={dateValue(item.spotifyPremiumExpiresAt)} onChange={e=>update(room.roomId,'spotifyPremiumExpiresAt',e.target.value)}/></label>
    </div>
    <section className="license-document"><strong>Dokumen izin resmi</strong><small>PDF privat, maksimal 10 MB. Admin dan pemilik/operator ruang ini dapat mengunduh.</small>{room.document?<div className="license-document-row"><a href={`/api/rooms/${encodeURIComponent(room.roomId)}/license-document`}>{room.document.fileName}</a><button type="button" className="text-button" disabled={busy===room.roomId} onClick={()=>void deleteDocument(room.roomId)}>Hapus</button></div>:<small>Belum ada dokumen.</small>}<label>Unggah / ganti PDF<input type="file" accept="application/pdf,.pdf" disabled={busy===room.roomId} onChange={event=>{void uploadDocument(room.roomId,event.currentTarget.files?.[0]);event.currentTarget.value='';}}/></label></section>
    <div className="license-form-foot"><span>{room.spotifyConnected?'Akun Spotify ruang sudah tersambung.':'Status Spotify terpisah dari lisensi LMKM.'} Password akun tidak disimpan di sini.</span><button className="primary" disabled={busy===room.roomId}>{busy===room.roomId?<LoaderCircle size={16} className="spin"/>:<Save size={16}/>}Simpan</button></div>
  </form>;}
  const issued=rooms.filter(room=>room.provisioning.status==='issued').length,submitted=rooms.filter(room=>room.provisioning.status==='submitted').length;
  const urgent=rooms.filter(room=>[room.provisioning.licenseExpiresAt,room.provisioning.subscriptionExpiresAt,room.provisioning.spotifyPremiumExpiresAt].some(date=>date&&date<Date.now()+30*86400000)).length;
  return <section className="license-management" aria-labelledby="license-management-title">
    <header className="license-heading"><div><p className="eyebrow">PROVISIONING PELANGGAN</p><h2 id="license-management-title"><ShieldCheck size={21}/>Lisensi & langganan</h2><p>Catat pengajuan LMKM, masa langganan, dan kesiapan akun Spotify per kafe.</p></div></header>
    <div className="license-summary" aria-label="Ringkasan lisensi"><div><strong>{rooms.length}</strong><span>Total ruang</span></div><div><strong>{submitted}</strong><span>Dalam pengajuan</span></div><div><strong>{issued}</strong><span>Lisensi terbit</span></div><div><strong>{urgent}</strong><span>Perlu cek masa berlaku</span></div></div>
    <div className="license-note"><strong>Status administratif</strong><span>Pengingat internal berdasar tanggal yang dicatat. Tandai “Lisensi terbit” setelah dokumen resmi diterima. Dokumen resmi tidak diubah atau diberi watermark otomatis.</span></div>
    {error&&<p className="license-error" role="alert">{error}</p>}{notice&&<p className="license-success" role="status">{notice}</p>}
    {loading?<p role="status">Memuat ruang dan status lisensi…</p>:rooms.length?<div className="license-table-scroll"><table className="license-table"><caption className="sr-only">Status provisioning lisensi dan Spotify per ruang</caption><thead><tr><th>Ruang / kafe</th><th>Lisensi LMKM</th><th>Langganan Ruang Musik</th><th>Akun Spotify</th><th>Tindakan</th></tr></thead><tbody>{rooms.map(room=>{const item=drafts[room.roomId]||room.provisioning||blank();return <Fragment key={room.roomId}><tr className="license-data-row">
      <td><strong>{item.cafeName||room.roomName}</strong><small>{room.ownerName} · {room.roomName}</small>{item.cafeAddress&&<small>{item.cafeAddress}</small>}</td>
      <td><span className={`license-status ${item.status}`}><i aria-hidden="true"/>{label[item.status]}</span><small>Berakhir: {displayDate(item.licenseExpiresAt)}</small>{expiryHint(item.licenseExpiresAt)}</td>
      <td><small>Aktif sampai</small><strong>{displayDate(item.subscriptionExpiresAt)}</strong>{expiryHint(item.subscriptionExpiresAt)}</td>
      <td><span className={`spotify-provision ${room.spotifyConnected?'connected':''}`}><Disc3 size={14}/>{room.spotifyConnected?'Terhubung':'Belum terhubung'}</span><small>Premium sampai: {displayDate(item.spotifyPremiumExpiresAt)}</small>{item.spotifyPremiumExpiresAt&&expiryHint(item.spotifyPremiumExpiresAt)}{item.spotifyTrialExpiresAt&&<small>Trial sampai: {displayDate(item.spotifyTrialExpiresAt)}</small>}</td>
      <td><div className="license-mobile-summary"><strong>{item.cafeName||room.roomName}</strong><small>{label[item.status]} · {displayDate(item.licenseExpiresAt)}</small><small>Langganan: {displayDate(item.subscriptionExpiresAt)}</small><small>Spotify: {room.spotifyConnected?'terhubung':'belum terhubung'}</small></div><button className="secondary license-edit" type="button" aria-expanded={expanded===room.roomId} onClick={()=>setExpanded(expanded===room.roomId?'':room.roomId)}>{expanded===room.roomId?'Tutup':'Kelola data'}</button></td>
      </tr>{expanded===room.roomId&&!mobile&&<tr className="license-desktop-editor"><td className="license-editor-cell" colSpan={5}>{editor(room,item)}</td></tr>}
    </Fragment>;})}</tbody></table>{mobile&&expanded&&rooms.some(room=>room.roomId===expanded)&&<div className="license-mobile-editor">{rooms.filter(room=>room.roomId===expanded).map(room=>editor(room,drafts[room.roomId]||room.provisioning||blank()))}</div>}</div>:<div className="license-empty"><strong>Belum ada ruang</strong><span>Buat akun pemilik dan ruang sebelum mencatat lisensi.</span></div>}
  </section>;
}

function expiryHint(timestamp:number|null){if(!timestamp)return <small className="license-expiry">Tanggal berakhir belum diatur</small>;const now=new Date(),today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()),expiry=Date.UTC(new Date(timestamp).getUTCFullYear(),new Date(timestamp).getUTCMonth(),new Date(timestamp).getUTCDate()),days=Math.round((expiry-today)/86400000);return days<=30?<small className={`license-expiry ${days<0?'expired':'soon'}`}>{days<0?`Lewat ${Math.abs(days)} hari`:days===0?'Berakhir hari ini':`Segera berakhir · ${days} hari lagi`}</small>:null;}

export function RoomLicenseStatus({roomId}:{roomId:string}){
  const [data,setData]=useState<{provisioning:Provisioning;spotifyConnected:boolean;document:{fileName:string;updatedAt:number}|null}|null>(null);
  useEffect(()=>{let active=true;void api<{provisioning:Provisioning;spotifyConnected:boolean;document:{fileName:string;updatedAt:number}|null}>(`/api/rooms/${encodeURIComponent(roomId)}/provisioning`,'GET',undefined,roomId).then(value=>{if(active)setData(value);}).catch(()=>{});return()=>{active=false};},[roomId]);
  if(!data)return null;
  const item=data.provisioning;
  return <section className="room-admin-panel room-license-status" aria-labelledby="room-license-heading"><h3 id="room-license-heading">Status layanan ruang</h3><div><span><strong>Lisensi LMKM</strong><small>{label[item.status]}{item.licenseExpiresAt?` · berlaku sampai ${displayDate(item.licenseExpiresAt)}`:''}</small>{expiryHint(item.licenseExpiresAt)}{data.document&&<a href={`/api/rooms/${encodeURIComponent(roomId)}/license-document`}>Unduh dokumen izin · {data.document.fileName}</a>}</span><span><strong>Langganan Ruang Musik</strong><small>{displayDate(item.subscriptionExpiresAt)}</small></span><span><strong>Spotify</strong><small>{data.spotifyConnected?'Akun ruang terhubung':'Belum terhubung'}{item.spotifyPremiumExpiresAt?` · Premium sampai ${displayDate(item.spotifyPremiumExpiresAt)}`:''}</small></span></div></section>;
}
