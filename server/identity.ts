import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { decrypt, decryptBytes, encrypt, encryptBytes, hash, secret } from './crypto.ts';
import { AppError } from './types.ts';

export type Role = 'owner' | 'operator' | 'member';
export interface User { id: string; email: string; name: string; admin: boolean }
export interface Room { id: string; name: string; role: Role; groupId: string | null; ownerName: string }
export interface RoomProvisioning {
  status:'draft'|'submitted'|'issued';cafeName:string;cafeAddress:string;licenseReference:string;
  submittedAt:number|null;issuedAt:number|null;licenseExpiresAt:number|null;subscriptionExpiresAt:number|null;
  spotifyTrialExpiresAt:number|null;spotifyPremiumExpiresAt:number|null;updatedAt:number|null;
}
const emptyProvisioning:RoomProvisioning={status:'draft',cafeName:'',cafeAddress:'',licenseReference:'',submittedAt:null,issuedAt:null,licenseExpiresAt:null,subscriptionExpiresAt:null,spotifyTrialExpiresAt:null,spotifyPremiumExpiresAt:null,updatedAt:null};

function passwordHash(password: string, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function verifyPassword(password: string, stored: string) {
  const [salt, digest] = stored.split(':');
  if (!salt || !digest || !/^[a-f0-9]{128}$/.test(digest)) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex'));
}
export class Identity {
  db: DatabaseSync;
  constructor(file: string, private bootstrapPassword: string, defaultGroups: string[], session = 'carubra', private encryptionKey = randomBytes(32).toString('hex')) {
    if (file !== ':memory:' && arguments.length < 5) throw new Error('ENCRYPTION_KEY diperlukan untuk penyimpanan kode verifikasi.');
    if (!/^[a-f0-9]{64}$/i.test(this.encryptionKey)) throw new Error('ENCRYPTION_KEY harus 64 karakter hex.');
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS room_members (room_id TEXT NOT NULL REFERENCES rooms(id), user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL CHECK(role IN ('owner','operator','member')), PRIMARY KEY(room_id,user_id));
      CREATE TABLE IF NOT EXISTS room_groups (group_id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), session TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS room_control_aliases (room_id TEXT NOT NULL REFERENCES rooms(id), group_id TEXT NOT NULL, session TEXT NOT NULL, alias TEXT NOT NULL, PRIMARY KEY(room_id,group_id,session,alias));
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS spotify_accounts (spotify_id TEXT PRIMARY KEY, room_id TEXT NOT NULL UNIQUE REFERENCES rooms(id));
      CREATE TABLE IF NOT EXISTS invitations (hash TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), email TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('operator','member')), expires INTEGER NOT NULL, UNIQUE(room_id,email));
      CREATE TABLE IF NOT EXISTS room_verifications (room_id TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, code_hash TEXT NOT NULL UNIQUE, code_ciphertext TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS command_receipts (id TEXT PRIMARY KEY, reply TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tv_views (token_hash TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id), created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS room_provisioning (room_id TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, status TEXT NOT NULL CHECK(status IN ('draft','submitted','issued')), cafe_name TEXT NOT NULL, cafe_address TEXT NOT NULL, license_reference TEXT NOT NULL, submitted_at INTEGER, issued_at INTEGER, license_expires_at INTEGER, subscription_expires_at INTEGER, spotify_trial_expires_at INTEGER, spotify_premium_expires_at INTEGER, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS room_license_documents (room_id TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, file_name TEXT NOT NULL, ciphertext TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS room_members_user ON room_members(user_id);
      CREATE INDEX IF NOT EXISTS room_groups_room ON room_groups(room_id);`);
    const roomColumns = this.db.prepare('PRAGMA table_info(rooms)').all() as {name:string}[];
    if (!roomColumns.some(column => column.name === 'deleted_at')) this.db.exec('ALTER TABLE rooms ADD COLUMN deleted_at INTEGER');
    if (!roomColumns.some(column => column.name === 'tv_name')) this.db.exec('ALTER TABLE rooms ADD COLUMN tv_name TEXT');
    if (!roomColumns.some(column => column.name === 'tv_logo')) this.db.exec('ALTER TABLE rooms ADD COLUMN tv_logo TEXT');
    const tvColumns = this.db.prepare('PRAGMA table_info(tv_views)').all() as {name:string}[];
    if (!tvColumns.some(column => column.name === 'token_ciphertext')) this.db.exec('ALTER TABLE tv_views ADD COLUMN token_ciphertext TEXT');
    const userColumns = this.db.prepare('PRAGMA table_info(users)').all() as {name:string}[];
    if (!userColumns.some(column => column.name === 'disabled_at')) this.db.exec('ALTER TABLE users ADD COLUMN disabled_at INTEGER');
    if (!(this.db.prepare('SELECT 1 FROM users LIMIT 1').get())) {
      const adminId = randomUUID();
      this.transaction(() => {
        this.db.prepare('INSERT INTO users(id,email,name,password_hash,admin,created_at) VALUES(?,?,?,?,?,?)').run(adminId, 'owner@local', 'Pemilik', passwordHash(secret()), 1, Date.now());
        this.db.prepare('INSERT INTO rooms(id,name,owner_id,created_at) VALUES(?,?,?,?)').run('default', 'Ruang utama', adminId, Date.now());
        this.db.prepare('INSERT INTO room_members VALUES(?,?,?)').run('default', adminId, 'owner');
        for (const group of defaultGroups.filter(group => group !== '0@g.us')) this.db.prepare('INSERT INTO room_groups VALUES(?,?,?)').run(group, 'default', session);
      });
    }
  }
  login(email: string, password: string) {
    const row = this.db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase()) as any;
    const valid = row?.admin ? verifyPassword(password, passwordHash(this.bootstrapPassword, 'ruang-musik-admin')) :
      verifyPassword(password, row?.password_hash || 'unknown:' + '0'.repeat(128));
    if (!row || !valid || row.disabled_at) throw new AppError('Email atau password salah.', 401);
    const token = secret();
    this.db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
    this.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token), row.id, Date.now() + 7 * 86400000);
    return { token, user: this.publicUser(row) };
  }
  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  publicUser(row: any): User { return { id: row.id, email: row.email, name: row.name, admin: !!row.admin }; }
  session(token: string): User | null {
    if (!token) return null;
    const row = this.db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>? AND u.disabled_at IS NULL').get(hash(token), Date.now());
    return row ? this.publicUser(row) : null;
  }
  logout(token: string) { this.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(token)); }
  existingTvView(actor:User,roomId:string){
    this.require(actor,roomId,['owner']);
    const row=this.db.prepare('SELECT token_ciphertext cipher FROM tv_views WHERE room_id=?').get(roomId) as {cipher:string|null}|undefined;
    if(!row)return {token:null,legacy:false};
    if(!row.cipher)return {token:null,legacy:true};
    const token=decrypt<string>(row.cipher,this.encryptionKey);
    if(this.db.prepare('SELECT 1 FROM tv_views WHERE room_id=? AND token_hash=?').get(roomId,hash(token)))return {token,legacy:false};
    throw new AppError('Tautan TV tidak valid. Buat ulang tautan secara manual.',409);
  }
  createTvView(actor:User,roomId:string):string|null{
    const existing=this.existingTvView(actor,roomId);
    if(existing.token)return existing.token;
    if(existing.legacy)return null;
    return this.rotateTvView(actor,roomId);
  }
  rotateTvView(actor:User,roomId:string){this.require(actor,roomId,['owner']);const token=secret();this.transaction(()=>{this.db.prepare('DELETE FROM tv_views WHERE room_id=?').run(roomId);this.db.prepare('INSERT INTO tv_views(token_hash,room_id,created_at,token_ciphertext) VALUES(?,?,?,?)').run(hash(token),roomId,Date.now(),encrypt(token,this.encryptionKey));});return token;}
  restoreTvView(actor:User,roomId:string,token:string){
    this.require(actor,roomId,['owner']);
    const row=this.db.prepare('SELECT token_ciphertext cipher FROM tv_views WHERE room_id=? AND token_hash=?').get(roomId,hash(token)) as {cipher:string|null}|undefined;
    if(!row)throw new AppError('Tautan TV tidak cocok dengan ruang ini atau sudah dicabut.',400);
    if(row.cipher){
      if(decrypt<string>(row.cipher,this.encryptionKey)!==token)throw new AppError('Tautan TV tidak cocok dengan ruang ini.',400);
      return;
    }
    this.db.prepare('UPDATE tv_views SET token_ciphertext=? WHERE room_id=? AND token_hash=? AND token_ciphertext IS NULL').run(encrypt(token,this.encryptionKey),roomId,hash(token));
  }
  revokeTvView(actor:User,roomId:string){this.require(actor,roomId,['owner']);this.db.prepare('DELETE FROM tv_views WHERE room_id=?').run(roomId);}
  tvBrand(roomId:string){return this.db.prepare('SELECT COALESCE(tv_name,name) name,tv_logo logo FROM rooms WHERE id=? AND deleted_at IS NULL').get(roomId) as {name:string;logo:string|null}|undefined;}
  updateTvBrand(actor:User,roomId:string,name:string|null,logo:string|null){this.require(actor,roomId,['owner']);this.db.prepare('UPDATE rooms SET tv_name=?,tv_logo=? WHERE id=?').run(name,logo,roomId);}
  tvRoom(token:string){if(!token||token.length>100)return null;const row=this.db.prepare('SELECT v.room_id roomId,r.name roomName FROM tv_views v JOIN rooms r ON r.id=v.room_id WHERE v.token_hash=? AND r.deleted_at IS NULL').get(hash(token)) as {roomId:string;roomName:string}|undefined;return row||null;}
  private requireAdmin(actor: User) { if (!actor.admin) throw new AppError('Hanya admin sistem yang dapat mengelola pengguna.',403); }
  provisioning(actor:User,roomId:string):RoomProvisioning {
    this.require(actor,roomId,['owner','operator']);
    const row=this.db.prepare('SELECT status,cafe_name cafeName,cafe_address cafeAddress,license_reference licenseReference,submitted_at submittedAt,issued_at issuedAt,license_expires_at licenseExpiresAt,subscription_expires_at subscriptionExpiresAt,spotify_trial_expires_at spotifyTrialExpiresAt,spotify_premium_expires_at spotifyPremiumExpiresAt,updated_at updatedAt FROM room_provisioning WHERE room_id=?').get(roomId) as unknown as RoomProvisioning|undefined;
    return row || {...emptyProvisioning};
  }
  provisioningRooms(actor:User){
    this.requireAdmin(actor);
    return (this.db.prepare('SELECT r.id roomId,r.name roomName,u.name ownerName FROM rooms r JOIN users u ON u.id=r.owner_id WHERE r.deleted_at IS NULL ORDER BY r.created_at,r.id').all() as {roomId:string;roomName:string;ownerName:string}[]).map(room=>({...room,provisioning:this.provisioning(actor,room.roomId)}));
  }
  updateProvisioning(actor:User,roomId:string,value:Omit<RoomProvisioning,'updatedAt'>):RoomProvisioning {
    this.requireAdmin(actor);
    if(!this.isActiveRoom(roomId))throw new AppError('Ruang tidak ditemukan.',404);
    this.db.prepare(`INSERT INTO room_provisioning(room_id,status,cafe_name,cafe_address,license_reference,submitted_at,issued_at,license_expires_at,subscription_expires_at,spotify_trial_expires_at,spotify_premium_expires_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET status=excluded.status,cafe_name=excluded.cafe_name,cafe_address=excluded.cafe_address,license_reference=excluded.license_reference,submitted_at=excluded.submitted_at,issued_at=excluded.issued_at,license_expires_at=excluded.license_expires_at,subscription_expires_at=excluded.subscription_expires_at,spotify_trial_expires_at=excluded.spotify_trial_expires_at,spotify_premium_expires_at=excluded.spotify_premium_expires_at,updated_at=excluded.updated_at`).run(roomId,value.status,value.cafeName,value.cafeAddress,value.licenseReference,value.submittedAt,value.issuedAt,value.licenseExpiresAt,value.subscriptionExpiresAt,value.spotifyTrialExpiresAt,value.spotifyPremiumExpiresAt,Date.now());
    return this.provisioning(actor,roomId);
  }
  saveLicenseDocument(actor:User,roomId:string,fileName:string,pdf:Buffer){
    this.requireAdmin(actor);if(!this.isActiveRoom(roomId))throw new AppError('Ruang tidak ditemukan.',404);
    this.db.prepare(`INSERT INTO room_license_documents(room_id,file_name,ciphertext,updated_at) VALUES(?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET file_name=excluded.file_name,ciphertext=excluded.ciphertext,updated_at=excluded.updated_at`).run(roomId,fileName,encryptBytes(pdf,this.encryptionKey),Date.now());
    return this.licenseDocumentMetadata(roomId);
  }
  licenseDocumentMetadata(roomId:string){return this.db.prepare('SELECT file_name fileName,updated_at updatedAt FROM room_license_documents WHERE room_id=?').get(roomId) as {fileName:string;updatedAt:number}|undefined;}
  licenseDocument(actor:User,roomId:string){this.require(actor,roomId,['owner','operator']);const row=this.db.prepare('SELECT file_name fileName,ciphertext FROM room_license_documents WHERE room_id=?').get(roomId) as {fileName:string;ciphertext:string}|undefined;return row?{fileName:row.fileName,pdf:decryptBytes(row.ciphertext,this.encryptionKey)}:null;}
  deleteLicenseDocument(actor:User,roomId:string){this.requireAdmin(actor);if(!this.isActiveRoom(roomId))throw new AppError('Ruang tidak ditemukan.',404);this.db.prepare('DELETE FROM room_license_documents WHERE room_id=?').run(roomId);}
  users(actor: User) {
    this.requireAdmin(actor);
    const rows = this.db.prepare('SELECT id,email,name,admin,disabled_at FROM users ORDER BY admin DESC,name COLLATE NOCASE').all() as {id:string;email:string;name:string;admin:number;disabled_at:number|null}[];
    const memberships = this.db.prepare(`SELECT m.user_id userId,m.room_id roomId,r.name roomName,m.role FROM room_members m JOIN rooms r ON r.id=m.room_id WHERE r.deleted_at IS NULL ORDER BY r.name`).all() as {userId:string;roomId:string;roomName:string;role:Role}[];
    return rows.map(row => ({id:row.id,email:row.email,name:row.name,admin:!!row.admin,disabled:!!row.disabled_at,rooms:memberships.filter(member=>member.userId===row.id).map(({roomId,roomName,role})=>({roomId,roomName,role}))}));
  }
  createUser(actor: User, email: string, name: string, password: string, roomId: string, role: Exclude<Role,'owner'>): string;
  createUser(actor: User, email: string, name: string, password: string, roomId: null, role: 'owner', roomName: string): string;
  createUser(actor: User, email: string, name: string, password: string, roomId: string|null, role: Role, roomName?: string) {
    this.requireAdmin(actor);
    return this.transaction(() => {
      if (role==='owner' ? roomId!==null || !roomName || roomName.trim().length<2 || roomName.length>80 : !roomId || !this.isActiveRoom(roomId)) throw new AppError('Ruang tidak valid.',400);
      if (this.db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new AppError('Email sudah terdaftar.',409);
      const id=randomUUID();
      this.db.prepare('INSERT INTO users(id,email,name,password_hash,admin,created_at) VALUES(?,?,?,?,0,?)').run(id,email,name,passwordHash(password),Date.now());
      const targetRoom=role==='owner'?randomUUID():roomId!;
      if (role==='owner') {
        this.db.prepare('INSERT INTO rooms(id,name,owner_id,created_at) VALUES(?,?,?,?)').run(targetRoom,roomName!.trim(),id,Date.now());
        this.issueVerification(targetRoom);
      }
      this.db.prepare('INSERT INTO room_members VALUES(?,?,?)').run(targetRoom,id,role);
      return id;
    });
  }
  updateUser(actor: User, id: string, input: {name?:string;email?:string;password?:string;disabled?:boolean}) {
    this.requireAdmin(actor);
    const target=this.db.prepare('SELECT * FROM users WHERE id=?').get(id) as any;
    if (!target) throw new AppError('Pengguna tidak ditemukan.',404);
    if (target.admin && (input.password !== undefined || input.disabled !== undefined)) throw new AppError('Password dan status admin utama dikelola melalui konfigurasi server.',409);
    if (id===actor.id && input.disabled) throw new AppError('Tidak dapat menonaktifkan akun sendiri.',409);
    try {
      this.transaction(() => {
        this.db.prepare('UPDATE users SET name=?,email=?,password_hash=?,disabled_at=? WHERE id=?').run(input.name??target.name,input.email??target.email,input.password===undefined?target.password_hash:passwordHash(input.password),input.disabled===undefined?target.disabled_at:input.disabled?Date.now():null,id);
        if (input.password!==undefined || input.disabled===true) this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      });
    } catch (error) { if (String(error).includes('UNIQUE constraint')) throw new AppError('Email sudah terdaftar.',409); throw error; }
  }
  setUserRoom(actor: User, id:string, roomId:string, role:Exclude<Role,'owner'>|null) {
    this.requireAdmin(actor);
    if (!this.db.prepare('SELECT 1 FROM users WHERE id=? AND admin=0').get(id)) throw new AppError('Akses admin utama tidak dapat diubah.',409);
    if (!this.isActiveRoom(roomId)) throw new AppError('Ruang tidak ditemukan.',404);
    if (role) this.addMember(actor,roomId,id,role);
    else this.removeMember(actor,roomId,id);
    this.db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  }
  rooms(user: User): Room[] {
    return this.db.prepare(`SELECT r.id,r.name,u.name ownerName,CASE WHEN ?=1 THEN 'owner' ELSE m.role END role,
      (SELECT group_id FROM room_groups WHERE room_id=r.id ORDER BY group_id LIMIT 1) groupId
      FROM rooms r JOIN users u ON u.id=r.owner_id LEFT JOIN room_members m ON m.room_id=r.id AND m.user_id=?
      WHERE r.deleted_at IS NULL AND (?=1 OR m.role IS NOT NULL) ORDER BY r.created_at,r.id <> 'default',r.id`).all(+user.admin,user.id,+user.admin) as unknown as Room[];
  }
  listActiveRoomIds(): string[] {
    return this.db.prepare('SELECT id FROM rooms WHERE deleted_at IS NULL ORDER BY created_at,id').all().map(row => String(row.id));
  }
  isActiveRoom(roomId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM rooms WHERE id=? AND deleted_at IS NULL').get(roomId);
  }
  role(user: User, roomId: string): Role | null {
    if (user.admin && this.db.prepare('SELECT 1 FROM rooms WHERE id=? AND deleted_at IS NULL').get(roomId)) return 'owner';
    const row = this.db.prepare('SELECT m.role FROM room_members m JOIN rooms r ON r.id=m.room_id WHERE m.user_id=? AND m.room_id=? AND r.deleted_at IS NULL').get(user.id, roomId) as {role:Role}|undefined;
    return row?.role || null;
  }
  require(user: User, roomId: string, roles: Role[] = ['owner','operator','member']) {
    const role = this.role(user, roomId);
    if (!role || !roles.includes(role)) throw new AppError('Akses ruang ditolak.', 403);
    return role;
  }
  roomForGroup(group: string, session: string): string | null {
    const row = this.db.prepare('SELECT g.room_id roomId FROM room_groups g JOIN rooms r ON r.id=g.room_id WHERE g.group_id=? AND g.session=? AND r.deleted_at IS NULL').get(group, session) as {roomId:string}|undefined;
    return row?.roomId || null;
  }
  groupsForRoom(roomId: string, session: string) {
    return this.db.prepare('SELECT g.group_id FROM room_groups g JOIN rooms r ON r.id=g.room_id WHERE g.room_id=? AND g.session=? AND r.deleted_at IS NULL')
      .all(roomId,session).map(row => String(row.group_id));
  }
  controlAliases(roomId: string, groupId: string, session: string): string[] {
    return this.db.prepare(`SELECT a.alias FROM room_control_aliases a
      JOIN room_groups g ON g.room_id=a.room_id AND g.group_id=a.group_id AND g.session=a.session
      JOIN rooms r ON r.id=g.room_id
      WHERE a.room_id=? AND a.group_id=? AND a.session=? AND r.deleted_at IS NULL
      ORDER BY a.alias`).all(roomId,groupId,session).map(row => String(row.alias));
  }
  replaceControlAliases(actor: User, roomId: string, groupId: string, session: string, aliases: string[]): void {
    this.transaction(() => {
      this.require(actor,roomId,['owner']);
      const bound = this.db.prepare(`SELECT 1 FROM room_groups g JOIN rooms r ON r.id=g.room_id
        WHERE g.room_id=? AND g.group_id=? AND g.session=? AND r.deleted_at IS NULL`).get(roomId,groupId,session);
      if (!bound) throw new AppError('Grup tidak terhubung ke ruang ini.',409);
      const normalized = [...new Set(aliases.map(alias => alias.trim().toLowerCase()))];
      if (normalized.length !== aliases.length || normalized.some(alias => !/^[0-9]{1,24}@(c\.us|lid)$/.test(alias))) {
        throw new AppError('ID WhatsApp tidak valid atau duplikat.',400);
      }
      this.db.prepare('DELETE FROM room_control_aliases WHERE room_id=? AND group_id=? AND session=?').run(roomId,groupId,session);
      const insert = this.db.prepare('INSERT INTO room_control_aliases(room_id,group_id,session,alias) VALUES(?,?,?,?)');
      for (const alias of normalized) insert.run(roomId,groupId,session,alias);
    });
  }
  createRoom(owner: User, name: string) {
    const id = randomUUID();
    this.transaction(() => {
      this.db.prepare('INSERT INTO rooms(id,name,owner_id,created_at) VALUES(?,?,?,?)').run(id,name,owner.id,Date.now());
      this.db.prepare('INSERT INTO room_members VALUES(?,?,?)').run(id,owner.id,'owner');
      this.issueVerification(id);
    });
    return id;
  }
  private issueVerification(roomId: string) {
    const code = randomBytes(9).toString('hex');
    const expires = Date.now() + 10 * 60_000;
    this.db.prepare(`INSERT INTO room_verifications VALUES(?,?,?,?)
      ON CONFLICT(room_id) DO UPDATE SET code_hash=excluded.code_hash,code_ciphertext=excluded.code_ciphertext,expires=excluded.expires`)
      .run(roomId,hash(code),encrypt(code,this.encryptionKey),expires);
    return {code,expires};
  }
  verificationCode(actor: User, roomId: string) {
    this.require(actor,roomId,['owner','operator']);
    if (this.db.prepare('SELECT 1 FROM room_groups WHERE room_id=?').get(roomId)) return null;
    const row = this.db.prepare('SELECT code_ciphertext ciphertext,expires FROM room_verifications WHERE room_id=?').get(roomId) as {ciphertext:string;expires:number}|undefined;
    if (!row) return this.issueVerification(roomId);
    if (row.expires <= Date.now()) return null;
    return {code:decrypt<string>(row.ciphertext,this.encryptionKey),expires:row.expires};
  }
  regenerateVerificationCode(actor: User, roomId: string) {
    this.require(actor,roomId,['owner','operator']);
    if (this.db.prepare('SELECT 1 FROM room_groups WHERE room_id=?').get(roomId)) throw new AppError('Ruang ini sudah terhubung ke grup.',409);
    return this.issueVerification(roomId);
  }
  consumeVerification(groupId: string, session: string, code: string, allowRoom?: (roomId: string) => boolean) {
    return this.transaction(() => {
      const pairing = this.db.prepare(`SELECT v.room_id roomId,r.name roomName FROM room_verifications v
        JOIN rooms r ON r.id=v.room_id WHERE v.code_hash=? AND v.expires>? AND r.deleted_at IS NULL`).get(hash(code),Date.now()) as {roomId:string;roomName:string}|undefined;
      if (!pairing) throw new AppError('Kode verifikasi tidak valid atau kedaluwarsa.',409);
      if (allowRoom && !allowRoom(pairing.roomId)) throw new AppError('Ruang sedang dinonaktifkan.',409);
      if (this.db.prepare('SELECT 1 FROM room_groups WHERE room_id=?').get(pairing.roomId)) throw new AppError('Ruang ini sudah terhubung ke grup.',409);
      if (this.db.prepare('SELECT 1 FROM room_groups WHERE group_id=?').get(groupId)) throw new AppError('Grup sudah terhubung ke ruang lain.',409);
      this.db.prepare('INSERT INTO room_groups VALUES(?,?,?)').run(groupId,pairing.roomId,session);
      this.db.prepare('DELETE FROM room_verifications WHERE room_id=?').run(pairing.roomId);
      return {...pairing,groupId};
    });
  }
  invite(actor: User, roomId: string, email: string, name: string, role: Exclude<Role,'owner'>) {
    this.require(actor,roomId,['owner']);
    const existing = this.db.prepare('SELECT id FROM users WHERE email=?').get(email) as {id:string}|undefined;
    if (existing) { this.addMember(actor,roomId,existing.id,role); return null; }
    const token = secret();
    this.db.prepare(`INSERT INTO invitations VALUES(?,?,?,?,?,?) ON CONFLICT(room_id,email)
      DO UPDATE SET hash=excluded.hash,name=excluded.name,role=excluded.role,expires=excluded.expires`)
      .run(hash(token),roomId,email,name,role,Date.now() + 86400000);
    return token;
  }
  accept(token: string, password: string) {
    return this.transaction(() => {
      const invite = this.db.prepare('SELECT i.* FROM invitations i JOIN rooms r ON r.id=i.room_id WHERE i.hash=? AND i.expires>? AND r.deleted_at IS NULL')
        .get(hash(token),Date.now()) as {room_id:string; email:string; name:string; role:Exclude<Role,'owner'>}|undefined;
      if (!invite) throw new AppError('Undangan tidak valid atau kedaluwarsa.',410);
      if (this.db.prepare('SELECT 1 FROM users WHERE email=?').get(invite.email)) {
        throw new AppError('Email sudah punya akun. Minta pemilik menambahkan akun yang sudah ada.',409);
      }
      const id = randomUUID();
      this.db.prepare('INSERT INTO users(id,email,name,password_hash,admin,created_at) VALUES(?,?,?,?,?,?)').run(id,invite.email,invite.name,passwordHash(password),0,Date.now());
      this.db.prepare('INSERT INTO room_members VALUES(?,?,?)').run(invite.room_id,id,invite.role);
      this.db.prepare('DELETE FROM invitations WHERE hash=?').run(hash(token));
      return invite.email;
    });
  }
  addMember(actor: User, roomId: string, userId: string, role: Exclude<Role,'owner'>) {
    this.require(actor, roomId, ['owner']);
    const result = this.db.prepare(`INSERT INTO room_members(room_id,user_id,role) VALUES(?,?,?) ON CONFLICT(room_id,user_id) DO UPDATE SET role=excluded.role WHERE room_members.role!='owner'`).run(roomId,userId,role);
    if (!result.changes) throw new AppError('Pemilik ruang tidak dapat diganti.', 409);
  }
  members(actor: User, roomId: string) {
    this.require(actor,roomId,['owner']);
    return this.db.prepare(`SELECT u.id,u.name,u.email,m.role FROM room_members m
      JOIN users u ON u.id=m.user_id WHERE m.room_id=? ORDER BY m.role='owner' DESC,u.name`).all(roomId);
  }
  removeMember(actor: User, roomId: string, userId: string) {
    this.require(actor,roomId,['owner']);
    const result = this.db.prepare("DELETE FROM room_members WHERE room_id=? AND user_id=? AND role<>'owner'").run(roomId,userId);
    if (!result.changes) throw new AppError('Anggota tidak ditemukan atau merupakan pemilik ruang.',409);
  }
  unbindGroup(actor: User, roomId: string, groupId: string) {
    this.require(actor,roomId,['owner']);
    this.transaction(() => {
      const result = this.db.prepare('DELETE FROM room_groups WHERE room_id=? AND group_id=?').run(roomId,groupId);
      if (!result.changes) throw new AppError('Grup tidak terhubung ke ruang ini.',409);
      this.db.prepare('DELETE FROM room_control_aliases WHERE room_id=? AND group_id=?').run(roomId,groupId);
      if (!this.db.prepare('SELECT 1 FROM room_groups WHERE room_id=?').get(roomId)) this.issueVerification(roomId);
    });
  }
  deleteRoom(actor: User, roomId: string): void {
    this.require(actor,roomId,['owner']);
    this.transaction(() => {
      const result = this.db.prepare('UPDATE rooms SET deleted_at=? WHERE id=? AND deleted_at IS NULL').run(Date.now(),roomId);
      if (!result.changes) throw new AppError('Ruang tidak ditemukan atau sudah dihapus.',404);
      this.db.prepare('DELETE FROM invitations WHERE room_id=?').run(roomId);
      this.db.prepare('DELETE FROM room_verifications WHERE room_id=?').run(roomId);
      if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='group_pairings'").get()) {
        this.db.prepare('DELETE FROM group_pairings WHERE room_id=?').run(roomId);
      }
      this.db.prepare('DELETE FROM room_groups WHERE room_id=?').run(roomId);
      this.db.prepare('DELETE FROM room_control_aliases WHERE room_id=?').run(roomId);
      this.db.prepare('DELETE FROM spotify_accounts WHERE room_id=?').run(roomId);
      this.db.prepare('DELETE FROM room_members WHERE room_id=?').run(roomId);
    });
  }
  beginCommand(id: string) {
    const inserted = this.db.prepare('INSERT OR IGNORE INTO command_receipts VALUES(?,?)')
      .run(id,'Command sudah diterima. Periksa /queue sebelum mencoba lagi.');
    if (inserted.changes) return null;
    return (this.db.prepare('SELECT reply FROM command_receipts WHERE id=?').get(id) as {reply:string}).reply;
  }
  saveReply(id: string, reply: string) {
    this.db.prepare('UPDATE command_receipts SET reply=? WHERE id=?').run(reply,id);
  }
  bindSpotify(roomId: string, spotifyId: string) {
    this.transaction(() => {
      if (!this.db.prepare('SELECT 1 FROM rooms WHERE id=? AND deleted_at IS NULL').get(roomId)) throw new AppError('Ruang tidak tersedia.',404);
      const current = this.db.prepare('SELECT room_id FROM spotify_accounts WHERE spotify_id=?').get(spotifyId) as {room_id:string}|undefined;
      if (current && current.room_id !== roomId) throw new AppError('Akun Spotify sudah terhubung ke ruang lain.',409);
      this.db.prepare('DELETE FROM spotify_accounts WHERE room_id=?').run(roomId);
      this.db.prepare('INSERT INTO spotify_accounts VALUES(?,?)').run(spotifyId,roomId);
    });
  }
  spotifyId(roomId: string) {
    return (this.db.prepare('SELECT spotify_id FROM spotify_accounts WHERE room_id=?').get(roomId) as {spotify_id:string}|undefined)?.spotify_id;
  }
  close() { this.db.close(); }
}
